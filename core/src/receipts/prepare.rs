//! Turns a file a person picked into what is stored: the type is read from the content, photos are re-saved
//! upright without their camera and location details, and anything too big or unreadable is refused.

use super::{MAX_PHOTO_PIXELS, ReceiptError, pdf_page_count};
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, Rgb, RgbImage, codecs::jpeg::JpegEncoder, imageops::FilterType};
use std::io::Cursor;

/// The largest file kept in a profile.
pub const MAX_STORED_BYTES: usize = 10 * 1024 * 1024;
/// The most all of a profile's receipts may take together.
pub const PROFILE_LIMIT_BYTES: u64 = 250 * 1024 * 1024;
/// The largest photo that is read at all; it may still shrink under `MAX_STORED_BYTES`.
pub const MAX_SOURCE_PHOTO_BYTES: usize = 40 * 1024 * 1024;
/// The longest side of a stored photo, unless that would leave a long receipt too narrow to read.
pub const MAX_EDGE_PX: u32 = 2000;
const MIN_SHORT_EDGE_PX: u32 = 1000;
const MAX_LONG_EDGE_PX: u32 = 8000;
const JPEG_QUALITY: u8 = 85;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReceiptKind {
    Jpeg,
    Png,
    Pdf,
}

impl ReceiptKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ReceiptKind::Jpeg => "jpeg",
            ReceiptKind::Png => "png",
            ReceiptKind::Pdf => "pdf",
        }
    }

    /// File name endings that suit this type, the usual one first.
    pub fn extensions(self) -> &'static [&'static str] {
        match self {
            ReceiptKind::Jpeg => &["jpg", "jpeg"],
            ReceiptKind::Png => &["png"],
            ReceiptKind::Pdf => &["pdf"],
        }
    }

    pub fn of(bytes: &[u8]) -> Option<Self> {
        if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
            Some(ReceiptKind::Jpeg)
        } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            Some(ReceiptKind::Png)
        } else if bytes.starts_with(b"%PDF-") {
            Some(ReceiptKind::Pdf)
        } else {
            None
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreparedReceipt {
    pub kind: ReceiptKind,
    pub bytes: Vec<u8>,
}

pub fn prepare_receipt(source: Vec<u8>) -> Result<PreparedReceipt, ReceiptError> {
    let kind = ReceiptKind::of(&source).ok_or(ReceiptError::UnsupportedType)?;
    let source_limit = if kind == ReceiptKind::Pdf {
        MAX_STORED_BYTES
    } else {
        MAX_SOURCE_PHOTO_BYTES
    };
    if source.len() > source_limit {
        return Err(if kind == ReceiptKind::Pdf { ReceiptError::TooBig } else { ReceiptError::PhotoTooBig });
    }
    let file = match kind {
        ReceiptKind::Pdf => {
            pdf_page_count(&source)?;
            // The library repairs a cut-off file well enough to open it, and would draw blank pages.
            if !pdf_is_whole(&source) {
                return Err(ReceiptError::Damaged);
            }
            PreparedReceipt { kind, bytes: source }
        }
        ReceiptKind::Jpeg if !jpeg_is_whole(&source) => return Err(ReceiptError::Damaged),
        ReceiptKind::Jpeg => clean_photo(&source, ImageFormat::Jpeg)?,
        ReceiptKind::Png => clean_photo(&source, ImageFormat::Png)?,
    };
    if file.bytes.len() > MAX_STORED_BYTES {
        return Err(ReceiptError::TooBig);
    }
    Ok(file)
}

/// Whether the file reaches its own end: an end marker, with no further objects started after the last one.
fn pdf_is_whole(source: &[u8]) -> bool {
    const END: &[u8] = b"%%EOF";
    source.windows(END.len()).rposition(|w| w == END).is_some_and(|at| {
        !source[at + END.len()..]
            .windows(4)
            .any(|w| w[0].is_ascii_whitespace() && &w[1..] == b"obj")
    })
}

/// The JPEG reader quietly fills in a cut-off photo, so this looks for the end of the picture itself. The
/// header blocks are stepped over first, because a thumbnail inside one has an end marker of its own.
fn jpeg_is_whole(source: &[u8]) -> bool {
    const START_OF_SCAN: u8 = 0xDA;
    let mut at = 2;
    while let Some(&[0xFF, marker, high, low]) = source.get(at..at + 4) {
        at += 2 + usize::from(u16::from_be_bytes([high, low]));
        if marker == START_OF_SCAN {
            return source.get(at..).is_some_and(|data| data.windows(2).any(|w| w == [0xFF, 0xD9]));
        }
    }
    false
}

/// Unpacks the picture and writes it again, which leaves every details block behind.
fn clean_photo(source: &[u8], format: ImageFormat) -> Result<PreparedReceipt, ReceiptError> {
    let damaged = |_| ReceiptError::Damaged;
    let mut decoder = ImageReader::with_format(Cursor::new(source), format).into_decoder().map_err(damaged)?;
    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > MAX_PHOTO_PIXELS {
        return Err(ReceiptError::PhotoTooBig);
    }
    let orientation = decoder.orientation().map_err(damaged)?;
    let mut picture = DynamicImage::from_decoder(decoder).map_err(damaged)?;
    picture.apply_orientation(orientation);

    let large = picture.width().max(picture.height()) > MAX_EDGE_PX;
    let scale = stored_scale(picture.width(), picture.height());
    if scale < 1.0 {
        let scaled = |side: u32| (f64::from(side) * scale).round() as u32;
        picture = picture.resize(scaled(picture.width()), scaled(picture.height()), FilterType::Lanczos3);
    }
    let mut bytes = Vec::new();
    let kind = if large || format == ImageFormat::Jpeg {
        JpegEncoder::new_with_quality(&mut bytes, JPEG_QUALITY)
            .encode_image(&on_white(&picture))
            .map_err(damaged)?;
        ReceiptKind::Jpeg
    } else {
        picture.write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png).map_err(damaged)?;
        ReceiptKind::Png
    };
    Ok(PreparedReceipt { kind, bytes })
}

/// How much to shrink a photo by; 1 leaves it as it is.
fn stored_scale(width: u32, height: u32) -> f64 {
    let (short, long) = (f64::from(width.min(height)), f64::from(width.max(height)));
    (f64::from(MAX_EDGE_PX) / long)
        .max(f64::from(MIN_SHORT_EDGE_PX) / short)
        .min(f64::from(MAX_LONG_EDGE_PX) / long)
        .min(1.0)
}

/// JPEG has no transparency, so see-through areas become white paper rather than black.
fn on_white(picture: &DynamicImage) -> RgbImage {
    let source = picture.to_rgba8();
    RgbImage::from_fn(source.width(), source.height(), |x, y| {
        let [r, g, b, a] = source.get_pixel(x, y).0;
        let over = |c: u8| ((u16::from(c) * u16::from(a) + 255 * u16::from(255 - a)) / 255) as u8;
        Rgb([over(r), over(g), over(b)])
    })
}

/// The name shown for a receipt and offered when saving it: no folders, no hidden or direction-changing
/// characters, and the ending of what the file really is.
pub fn safe_display_name(name: &str, kind: ReceiptKind) -> String {
    const LIMIT: usize = 120;
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let cleaned: String = last
        .chars()
        .filter(|c| !c.is_control() && !matches!(*c, '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}'))
        .filter(|c| !matches!(*c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
        .collect();
    let (stem, ending) = cleaned.rsplit_once('.').unwrap_or((cleaned.as_str(), ""));
    let ending = ending.to_ascii_lowercase();
    let ending = if kind.extensions().contains(&ending.as_str()) {
        ending.as_str()
    } else {
        kind.extensions()[0]
    };
    let stem: String = stem
        .trim_matches(|c: char| c == '.' || c.is_whitespace())
        .chars()
        .take(LIMIT - ending.len() - 1)
        .collect();
    let stem = if stem.is_empty() { "receipt" } else { &stem };
    format!("{stem}.{ending}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::receipts::pdf::test_pdfs;
    use image::{DynamicImage, ImageFormat, Rgb, RgbImage, Rgba, RgbaImage};
    use std::io::Cursor;

    fn encoded(picture: DynamicImage, format: ImageFormat) -> Vec<u8> {
        let mut out = Vec::new();
        picture.write_to(&mut Cursor::new(&mut out), format).unwrap();
        out
    }

    fn plain(width: u32, height: u32, format: ImageFormat) -> Vec<u8> {
        encoded(DynamicImage::ImageRgb8(RgbImage::from_pixel(width, height, Rgb([180, 40, 40]))), format)
    }

    /// Puts a camera's details block after the start of a JPEG: an orientation, then a stand-in for location data.
    fn with_exif(jpeg: Vec<u8>, orientation: u16) -> Vec<u8> {
        let mut tiff = vec![b'I', b'I', 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0];
        tiff.extend_from_slice(&orientation.to_le_bytes());
        tiff.extend_from_slice(&[0, 0, 0, 0, 0, 0]);
        tiff.extend_from_slice(b"GPSLATITUDE");
        let mut block = b"Exif\0\0".to_vec();
        block.extend(tiff);
        let mut out = jpeg[..2].to_vec();
        out.extend_from_slice(&[0xFF, 0xE1]);
        out.extend_from_slice(&((block.len() + 2) as u16).to_be_bytes());
        out.extend(block);
        out.extend_from_slice(&jpeg[2..]);
        out
    }

    fn holds(bytes: &[u8], needle: &[u8]) -> bool {
        bytes.windows(needle.len()).any(|w| w == needle)
    }

    fn size_of(bytes: &[u8]) -> (u32, u32) {
        let picture = image::load_from_memory(bytes).unwrap();
        (picture.width(), picture.height())
    }

    #[test]
    fn large_photo_shrinks() {
        let file = prepare_receipt(plain(4000, 3000, ImageFormat::Jpeg)).unwrap();
        assert_eq!(file.kind, ReceiptKind::Jpeg);
        assert_eq!(size_of(&file.bytes), (2000, 1500));
    }

    #[test]
    fn a_tall_photo_keeps_enough_width_to_read() {
        let file = prepare_receipt(plain(1500, 6000, ImageFormat::Jpeg)).unwrap();
        assert_eq!(size_of(&file.bytes), (1000, 4000));
    }

    #[test]
    fn a_very_long_photo_is_held_to_8000_tall() {
        let file = prepare_receipt(plain(1200, 12_000, ImageFormat::Jpeg)).unwrap();
        assert_eq!(size_of(&file.bytes), (800, 8000));
    }

    #[test]
    fn a_narrow_photo_is_not_shrunk_or_enlarged() {
        let file = prepare_receipt(plain(600, 3000, ImageFormat::Jpeg)).unwrap();
        assert_eq!(size_of(&file.bytes), (600, 3000));
    }

    #[test]
    fn a_long_detailed_png_is_saved_as_jpeg_at_its_own_size() {
        // Noise doesn't compress, so as a PNG this would be over 10 MB.
        let mut state = 0x2545_F491u32;
        let noise = RgbImage::from_fn(900, 4500, |_, _| {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            Rgb([state as u8, (state >> 8) as u8, (state >> 16) as u8])
        });
        let file = prepare_receipt(encoded(DynamicImage::ImageRgb8(noise), ImageFormat::Png)).unwrap();
        assert_eq!(file.kind, ReceiptKind::Jpeg);
        assert_eq!(size_of(&file.bytes), (900, 4500));
    }

    #[test]
    fn metadata_is_removed_from_small_images() {
        let source = with_exif(plain(800, 600, ImageFormat::Jpeg), 1);
        assert!(holds(&source, b"GPSLATITUDE"), "the source carries the details");
        let file = prepare_receipt(source).unwrap();
        assert!(!holds(&file.bytes, b"Exif") && !holds(&file.bytes, b"GPSLATITUDE"));
        assert_eq!(size_of(&file.bytes), (800, 600));
    }

    #[test]
    fn sideways_photo_is_turned_upright() {
        let file = prepare_receipt(with_exif(plain(400, 200, ImageFormat::Jpeg), 6)).unwrap();
        assert_eq!(size_of(&file.bytes), (200, 400));
    }

    #[test]
    fn small_png_stays_png() {
        let file = prepare_receipt(plain(300, 200, ImageFormat::Png)).unwrap();
        assert_eq!(file.kind, ReceiptKind::Png);
        assert_eq!(size_of(&file.bytes), (300, 200));
    }

    #[test]
    fn large_transparent_png_becomes_jpeg_on_white() {
        let clear = DynamicImage::ImageRgba8(RgbaImage::from_pixel(2400, 2000, Rgba([0, 0, 0, 0])));
        let file = prepare_receipt(encoded(clear, ImageFormat::Png)).unwrap();
        assert_eq!(file.kind, ReceiptKind::Jpeg);
        let first = image::load_from_memory(&file.bytes).unwrap().to_rgb8().get_pixel(0, 0).0;
        assert!(first.iter().all(|channel| *channel > 250), "{first:?}");
    }

    #[test]
    fn pdf_is_unchanged() {
        let source = test_pdfs::text(612, 792);
        let file = prepare_receipt(source.clone()).unwrap();
        assert_eq!(file.kind, ReceiptKind::Pdf);
        assert_eq!(file.bytes, source);
    }

    #[test]
    fn pdf_over_10mb_is_too_big() {
        let mut source = test_pdfs::text(612, 792);
        source.resize(MAX_STORED_BYTES + 1, b' ');
        assert_eq!(prepare_receipt(source).err(), Some(ReceiptError::TooBig));
    }

    #[test]
    fn a_cut_off_pdf_is_refused_on_add() {
        let stripes = vec![0u8; 600 * 800];
        for whole in [test_pdfs::text(612, 792), test_pdfs::picture(600, 800, "", &stripes)] {
            for percent in [30, 60, 90, 99] {
                let cut = whole[..whole.len() * percent / 100].to_vec();
                assert_eq!(prepare_receipt(cut).err(), Some(ReceiptError::Damaged), "cut to {percent}%");
            }
        }
    }

    #[test]
    fn a_pdf_cut_off_after_an_earlier_end_marker_is_refused_on_add() {
        // Linearized and re-saved PDFs have an end marker part way through.
        let mut source = test_pdfs::text(612, 792);
        source.extend_from_slice(b"\n9 0 obj\n<< /Type /Annot");
        assert_eq!(prepare_receipt(source).err(), Some(ReceiptError::Damaged));
    }

    #[test]
    fn a_pdf_with_padding_after_its_end_is_accepted() {
        let mut source = test_pdfs::text(612, 792);
        source.extend_from_slice(&[0u8; 512]);
        assert!(prepare_receipt(source).is_ok());
    }

    #[test]
    fn damaged_pdf_is_refused_on_add() {
        assert_eq!(prepare_receipt(b"%PDF-1.7\nnot a document".to_vec()).err(), Some(ReceiptError::Damaged));
    }

    #[test]
    fn pdf_needing_a_password_is_refused_on_add() {
        assert_eq!(
            prepare_receipt(test_pdfs::password_protected("secret")).err(),
            Some(ReceiptError::PasswordProtected)
        );
    }

    #[test]
    fn pdf_that_opens_with_an_empty_password_is_accepted() {
        assert!(prepare_receipt(test_pdfs::password_protected("")).is_ok());
    }

    #[test]
    fn renamed_text_file_is_unsupported() {
        assert_eq!(prepare_receipt(b"just some words".to_vec()).err(), Some(ReceiptError::UnsupportedType));
        assert_eq!(prepare_receipt(Vec::new()).err(), Some(ReceiptError::UnsupportedType));
        // The file may well be named .pdf, so the sentence is about what it is, not what may be picked.
        assert_eq!(ReceiptError::UnsupportedType.to_string(), "That file isn't a JPG, PNG or PDF, so it can't be added.");
    }

    #[test]
    fn truncated_jpeg_is_damaged() {
        let mut source = plain(800, 600, ImageFormat::Jpeg);
        source.truncate(source.len() / 2);
        assert_eq!(prepare_receipt(source).err(), Some(ReceiptError::Damaged));
    }

    #[test]
    fn a_jpeg_with_data_after_its_end_is_accepted() {
        // Some phones append extra data (motion photos) after the picture.
        let mut source = plain(80, 60, ImageFormat::Jpeg);
        source.extend_from_slice(&[7u8; 64]);
        assert!(prepare_receipt(source).is_ok());
    }

    #[test]
    fn truncated_png_is_damaged() {
        let mut source = plain(800, 600, ImageFormat::Png);
        source.truncate(source.len() / 2);
        assert_eq!(prepare_receipt(source).err(), Some(ReceiptError::Damaged));
    }

    #[test]
    fn over_40mb_source_is_too_big() {
        let mut source = plain(80, 60, ImageFormat::Jpeg);
        source.resize(MAX_SOURCE_PHOTO_BYTES + 1, 0);
        assert_eq!(prepare_receipt(source).err(), Some(ReceiptError::PhotoTooBig));
        // "Over 10 MB" would be wrong beside a 15 MB photo that is accepted and made smaller.
        assert_eq!(ReceiptError::PhotoTooBig.to_string(), "That photo is too large. Photos can be up to 40 MB and 50 megapixels.");
    }

    #[test]
    fn over_50_megapixels_is_too_big() {
        // Only the header claims the size: it has to be refused before anything is unpacked.
        let mut source = plain(8, 8, ImageFormat::Png);
        source[16..20].copy_from_slice(&10_000u32.to_be_bytes());
        source[20..24].copy_from_slice(&6_000u32.to_be_bytes());
        let crc = png_crc(&source[12..29]);
        source[29..33].copy_from_slice(&crc.to_be_bytes());
        assert_eq!(prepare_receipt(source).err(), Some(ReceiptError::PhotoTooBig));
    }

    fn png_crc(bytes: &[u8]) -> u32 {
        !bytes.iter().fold(!0u32, |mut crc, byte| {
            crc ^= u32::from(*byte);
            for _ in 0..8 {
                crc = (crc >> 1) ^ (0xEDB8_8320 & (0u32.wrapping_sub(crc & 1)));
            }
            crc
        })
    }

    #[test]
    fn result_over_10mb_is_too_big() {
        // Noise doesn't compress, so this PNG is still over 10 MB once re-saved.
        let mut state = 0x2545_F491u32;
        let noise = RgbImage::from_fn(2000, 2000, |_, _| {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            Rgb([state as u8, (state >> 8) as u8, (state >> 16) as u8])
        });
        let source = encoded(DynamicImage::ImageRgb8(noise), ImageFormat::Png);
        assert_eq!(prepare_receipt(source).err(), Some(ReceiptError::TooBig));
    }

    #[test]
    fn display_name_drops_paths_and_controls() {
        assert_eq!(safe_display_name("..\\..\\a/b\u{202E}.exe", ReceiptKind::Jpeg), "b.jpg");
        assert_eq!(safe_display_name("MAISON LUMIÈRE.PDF", ReceiptKind::Pdf), "MAISON LUMIÈRE.pdf");
        assert_eq!(safe_display_name("scan.jpeg", ReceiptKind::Jpeg), "scan.jpeg");
        assert_eq!(safe_display_name("..", ReceiptKind::Png), "receipt.png");
        assert_eq!(safe_display_name(&"x".repeat(500), ReceiptKind::Pdf).chars().count(), 120);
    }
}
