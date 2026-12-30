//! Opening PDF receipts and drawing their pages as pictures, so the window never loads a PDF.

use super::ReceiptError;

/// The longest side of a drawn page.
const PAGE_EDGE_PX: u32 = 2000;

/// The library reads files people hand us, so a panic inside it is a damaged file, not a crash.
fn guarded<T>(work: impl FnOnce() -> Result<T, ReceiptError>) -> Result<T, ReceiptError> {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(work)).unwrap_or(Err(ReceiptError::Damaged))
}

/// The document and its page count. A PDF that only restricts printing opens with an empty password.
fn open(bytes: &[u8]) -> Result<(pdf_oxide::PdfDocument, usize), ReceiptError> {
    let document = pdf_oxide::PdfDocument::from_bytes(bytes.to_vec()).map_err(|_| ReceiptError::Damaged)?;
    if document.is_encrypted() && !document.authenticate(b"").unwrap_or(false) {
        return Err(ReceiptError::PasswordProtected);
    }
    if holds_an_oversized_picture(&document) {
        return Err(ReceiptError::Damaged);
    }
    match document.page_count() {
        Ok(pages) if pages > 0 => Ok((document, pages)),
        _ => Err(ReceiptError::Damaged),
    }
}

/// Whether any picture in the file declares more pixels than a photo may have. Capping the drawn page
/// doesn't bound unpacking the pictures on it, and running out of memory can't be caught.
fn holds_an_oversized_picture(document: &pdf_oxide::PdfDocument) -> bool {
    document.all_object_ids().into_iter().any(|id| {
        let Ok(object) = document.load_object(pdf_oxide::object::ObjectRef::new(id, 0)) else {
            return false;
        };
        let Some(dictionary) = object.as_dict() else {
            return false;
        };
        if dictionary.get("Subtype").and_then(|s| s.as_name()) != Some("Image") {
            return false;
        }
        let side = |key: &str| {
            dictionary
                .get(key)
                .and_then(|value| document.resolve_object(value).ok())
                .and_then(|value| value.as_integer())
                .map_or(0, |n| n.max(0) as u64)
        };
        side("Width").saturating_mul(side("Height")) > super::MAX_PHOTO_PIXELS
    })
}

pub fn pdf_page_count(bytes: &[u8]) -> Result<usize, ReceiptError> {
    guarded(|| open(bytes).map(|(_, pages)| pages))
}

/// One page as a PNG whose longest side is `PAGE_EDGE_PX`.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn render_pdf_page(bytes: &[u8], page: usize) -> Result<Vec<u8>, ReceiptError> {
    use pdf_oxide::rendering::{RenderOptions, render_page_fit};
    guarded(|| {
        let (document, pages) = open(bytes)?;
        if page >= pages {
            return Err(ReceiptError::Damaged);
        }
        render_page_fit(&document, page, PAGE_EDGE_PX, PAGE_EDGE_PX, &RenderOptions::default())
            .map(|drawn| drawn.data)
            .map_err(|_| ReceiptError::Damaged)
    })
}

/// Phones never receive receipts, so they carry no drawing code.
#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn render_pdf_page(_bytes: &[u8], _page: usize) -> Result<Vec<u8>, ReceiptError> {
    Err(ReceiptError::UnsupportedType)
}

#[cfg(test)]
pub(super) mod test_pdfs {
    /// A PDF from object bodies. Object 1 must be the catalog.
    pub fn build(objects: &[Vec<u8>]) -> Vec<u8> {
        let mut out = b"%PDF-1.4\n".to_vec();
        let mut offsets = Vec::new();
        for (i, body) in objects.iter().enumerate() {
            offsets.push(out.len());
            out.extend_from_slice(format!("{} 0 obj\n", i + 1).as_bytes());
            out.extend_from_slice(body);
            out.extend_from_slice(b"\nendobj\n");
        }
        let xref = out.len();
        out.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1).as_bytes());
        for offset in offsets {
            out.extend_from_slice(format!("{offset:010} 00000 n \n").as_bytes());
        }
        out.extend_from_slice(format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", objects.len() + 1).as_bytes());
        out
    }

    fn stream(dictionary: &str, data: &[u8]) -> Vec<u8> {
        let mut out = format!("<< {dictionary} /Length {} >>\nstream\n", data.len()).into_bytes();
        out.extend_from_slice(data);
        out.extend_from_slice(b"\nendstream");
        out
    }

    fn one_page(width: u32, height: u32, resources: &str, content: &[u8], extra: Option<Vec<u8>>) -> Vec<u8> {
        let mut objects = vec![
            b"<< /Type /Catalog /Pages 2 0 R >>".to_vec(),
            b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_vec(),
            format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width} {height}] /Resources << {resources} >> /Contents 4 0 R >>").into_bytes(),
            stream("", content),
        ];
        objects.extend(extra);
        build(&objects)
    }

    pub fn text(width: u32, height: u32) -> Vec<u8> {
        one_page(
            width,
            height,
            "/Font << /F1 5 0 R >>",
            b"BT /F1 24 Tf 40 700 Td (Corner Hardware  Total 42.17) Tj ET",
            Some(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>".to_vec()),
        )
    }

    /// A page that is one grey picture, as a scanner writes it. `data` is the picture's stored bytes.
    pub fn picture(width: u32, height: u32, filter: &str, data: &[u8]) -> Vec<u8> {
        let dictionary =
            format!("/Type /XObject /Subtype /Image /Width {width} /Height {height} /ColorSpace /DeviceGray /BitsPerComponent 8 {filter}");
        one_page(
            612,
            792,
            "/XObject << /Im1 5 0 R >>",
            b"q 612 0 0 792 0 0 cm /Im1 Do Q",
            Some(stream(&dictionary, data)),
        )
    }

    /// A picture whose size is written as separate objects, which PDF allows.
    pub fn picture_with_indirect_size(width: u32, height: u32) -> Vec<u8> {
        let dictionary = "/Type /XObject /Subtype /Image /Width 6 0 R /Height 7 0 R /ColorSpace /DeviceGray /BitsPerComponent 8";
        build(&[
            b"<< /Type /Catalog /Pages 2 0 R >>".to_vec(),
            b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_vec(),
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im1 5 0 R >> >> /Contents 4 0 R >>".to_vec(),
            stream("", b"q 612 0 0 792 0 0 cm /Im1 Do Q"),
            stream(dictionary, &[0u8; 16]),
            width.to_string().into_bytes(),
            height.to_string().into_bytes(),
        ])
    }

    pub fn password_protected(password: &str) -> Vec<u8> {
        let mut builder = pdf_oxide::writer::DocumentBuilder::new();
        builder.a4_page().at(72.0, 700.0).text("Statement").done();
        builder
            .to_bytes_encrypted(password, "owner-secret")
            .expect("the test PDF can be encrypted")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn drawn(bytes: &[u8]) -> image::GrayImage {
        let png = render_pdf_page(bytes, 0).expect("the page draws");
        image::load_from_memory(&png).expect("a picture comes back").to_luma8()
    }

    fn has_ink(picture: &image::GrayImage) -> bool {
        picture.pixels().any(|p| p.0[0] < 200)
    }

    #[test]
    fn renders_text_page() {
        let bytes = test_pdfs::text(612, 792);
        assert_eq!(pdf_page_count(&bytes), Ok(1));
        assert!(has_ink(&drawn(&bytes)));
    }

    #[test]
    fn renders_scanned_page() {
        let stripes: Vec<u8> = (0..600 * 800).map(|i| if (i / 600) % 40 < 20 { 0 } else { 255 }).collect();
        assert!(has_ink(&drawn(&test_pdfs::picture(600, 800, "", &stripes))));
    }

    #[test]
    fn huge_page_is_capped() {
        let picture = drawn(&test_pdfs::text(10_000, 10_000));
        assert!(picture.width() <= PAGE_EDGE_PX && picture.height() <= PAGE_EDGE_PX);
    }

    #[test]
    fn huge_embedded_image_is_refused_or_bounded() {
        use std::io::Write;
        let mut zlib = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::fast());
        let row = vec![0u8; 30_000];
        for _ in 0..30_000 {
            zlib.write_all(&row).unwrap();
        }
        let bytes = test_pdfs::picture(30_000, 30_000, "/Filter /FlateDecode", &zlib.finish().unwrap());
        assert_eq!(render_pdf_page(&bytes, 0).err(), Some(ReceiptError::Damaged));
    }

    #[test]
    fn a_huge_picture_with_an_indirect_size_is_refused() {
        let bytes = test_pdfs::picture_with_indirect_size(30_000, 30_000);
        assert_eq!(pdf_page_count(&bytes), Err(ReceiptError::Damaged));
    }

    #[test]
    fn garbage_is_damaged() {
        let bytes = b"%PDF-1.7\nthis is not a document".to_vec();
        assert_eq!(pdf_page_count(&bytes), Err(ReceiptError::Damaged));
        assert_eq!(render_pdf_page(&bytes, 0).err(), Some(ReceiptError::Damaged));
    }

    #[test]
    fn a_page_past_the_end_is_damaged() {
        assert_eq!(render_pdf_page(&test_pdfs::text(612, 792), 3).err(), Some(ReceiptError::Damaged));
    }

    #[test]
    fn password_pdf_is_refused() {
        let bytes = test_pdfs::password_protected("secret");
        assert_eq!(pdf_page_count(&bytes), Err(ReceiptError::PasswordProtected));
        assert_eq!(render_pdf_page(&bytes, 0).err(), Some(ReceiptError::PasswordProtected));
    }

    #[test]
    fn a_pdf_that_opens_with_an_empty_password_is_accepted() {
        assert_eq!(pdf_page_count(&test_pdfs::password_protected("")), Ok(1));
    }
}
