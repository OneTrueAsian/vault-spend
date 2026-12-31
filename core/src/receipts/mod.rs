//! Receipt files attached to transactions (VS-47): checking, cleaning and drawing them.

mod pdf;
mod prepare;

pub use pdf::{pdf_page_count, render_pdf_page};
pub use prepare::{
    MAX_EDGE_PX, MAX_SOURCE_PHOTO_BYTES, MAX_STORED_BYTES, PROFILE_LIMIT_BYTES, PreparedReceipt, ReceiptKind, prepare_receipt, safe_display_name,
};

/// The most pixels a picture may declare, whether it is a photo or sits inside a PDF.
pub const MAX_PHOTO_PIXELS: u64 = 50_000_000;

/// Why a receipt file was refused. `Display` is the sentence a person sees.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReceiptError {
    TooBig,
    PhotoTooBig,
    ProfileFull,
    UnsupportedType,
    Damaged,
    PasswordProtected,
    NoSuchTransaction,
    NotAllowed,
    NoSuchReceipt,
    Database(String),
}

impl std::fmt::Display for ReceiptError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ReceiptError::TooBig => f.write_str("That file is over 10 MB."),
            ReceiptError::PhotoTooBig => f.write_str("That photo is too large. Photos can be up to 40 MB and 50 megapixels."),
            ReceiptError::ProfileFull => f.write_str("This profile's 250 MB of receipts is full. Remove some to add more."),
            ReceiptError::UnsupportedType => f.write_str("That file isn't a JPG, PNG or PDF, so it can't be added."),
            ReceiptError::Damaged => f.write_str("That file is damaged and can't be opened."),
            ReceiptError::PasswordProtected => f.write_str("Password-protected PDFs can't be added."),
            ReceiptError::NoSuchTransaction => f.write_str("That transaction no longer exists."),
            ReceiptError::NotAllowed => f.write_str("Receipts can't be added to that entry."),
            ReceiptError::NoSuchReceipt => f.write_str("That receipt no longer exists."),
            ReceiptError::Database(detail) => write!(f, "The receipt couldn't be saved. {detail}"),
        }
    }
}

impl std::error::Error for ReceiptError {}
