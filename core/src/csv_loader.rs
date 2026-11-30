use crate::models::Transaction;
use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::fmt;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::str::FromStr;

/// One row that failed to parse, keyed by its 1-based line number in the
/// source file (counting the header row as line 1) so it's easy to find in
/// the original CSV.
#[derive(Debug, Clone, PartialEq)]
pub struct RowError {
    pub row_number: usize,
    pub message: String,
    /// The row's cells, shortened, so the person can find it in their file. Only a CSV row has
    /// one; an OFX/QIF record is not echoed back. Shown on the review screen, never logged.
    pub preview: Option<String>,
}

/// How many characters of a row the review screen shows (the last one being "…" when it is cut).
const ROW_PREVIEW_CHARS: usize = 60;

pub(crate) fn row_preview(record: &csv::StringRecord) -> String {
    let joined = record.iter().collect::<Vec<_>>().join(", ");
    if joined.chars().count() <= ROW_PREVIEW_CHARS {
        return joined;
    }
    let mut cut: String = joined.chars().take(ROW_PREVIEW_CHARS - 1).collect();
    cut.push('…');
    cut
}

impl fmt::Display for RowError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "row {}: {}", self.row_number, self.message)
    }
}

/// Malformed rows are collected in `errors` rather than aborting the whole
/// import — a handful of bad rows shouldn't cost the user every good one.
///
/// `account_names`, `tags` and `notes` are parallel to `transactions` (same
/// index, same length) — populated only when the source has its own
/// "Account" / "Tags" / "Notes" column, which a real bank export never does
/// but this app's own Transactions CSV export does (see `toCsv`'s headers in
/// `src/app/App.tsx`), so a round-tripped export can restore all three instead
/// of losing them. `None` / empty for every row otherwise.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct LoadResult {
    pub transactions: Vec<Transaction>,
    pub errors: Vec<RowError>,
    pub account_names: Vec<Option<String>>,
    pub tags: Vec<Vec<String>>,
    pub notes: Vec<Option<String>>,
    /// The file's header row (trimmed) when it has one, so a caller can name a column choice from the very
    /// read that loaded the rows. Empty for a headerless file and for the other file types.
    pub headers: Vec<String>,
    /// Whether the bank marked each row as still pending, parallel to `transactions` for a CSV or
    /// workbook (from a "pending" column; all false without one). Empty for the other file types.
    pub source_pending: Vec<bool>,
}

/// Loads transactions from a CSV file at `path`. A header row is required;
/// `date`, `description` and `amount` columns are found by name (matched
/// case-insensitively, trimmed) so extra columns (balance, check number,
/// ...) and a different column order — as real bank exports commonly have —
/// don't matter. Dates accept `YYYY-MM-DD` or `M/D/YYYY`; amounts accept a
/// plain decimal or accounting style (`$1,234.56`, `($1,234.56)` for
/// negative). An optional "Category" column is used as each row's starting
/// category (skipping the auto-categorizer for that row entirely — see
/// `categorize_uncategorized`'s own `category.is_some()` check); optional
/// "Account" and "Tags" columns are likewise picked up when present — see
/// `LoadResult`'s own doc comment.
///
/// This crate's convention is negative = money out, positive = money in.
/// Some exports (credit-card statements in particular) use the opposite —
/// a charge shown as positive, a payment as negative — with no structural
/// way to tell that apart from a normal export (same column names). Set
/// `invert_amounts` to flip every parsed amount for exports like that; the
/// caller (ultimately the user, at import time) has to know which this is.
pub fn load_csv(path: impl AsRef<Path>, invert_amounts: bool) -> std::io::Result<LoadResult> {
    load_csv_with(path, invert_amounts, None)
}

/// A file the csv reader rejects, in words a person can act on (the library's own text names bytes and records).
fn plain_read_error(e: csv::Error) -> std::io::Error {
    match e.kind() {
        csv::ErrorKind::Utf8 { .. } => std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "This file isn't saved as plain UTF-8 text, so it can't be read. In your spreadsheet app choose Save As, pick CSV UTF-8, and import it again.",
        ),
        csv::ErrorKind::UnequalLengths { .. } => std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "Some rows in this file have a different number of columns from the others, so it can't be read. Open it in a spreadsheet app, make every row the same width, save it as CSV UTF-8 and import it again.",
        ),
        _ => e.into(),
    }
}

/// Like `load_csv`, but when `map` is given the columns are read by position
/// instead of being found by name.
pub fn load_csv_with(path: impl AsRef<Path>, invert_amounts: bool, map: Option<&ColumnMap>) -> std::io::Result<LoadResult> {
    load_from_reader_with(File::open(path)?, invert_amounts, map)
}

/// `load_csv_with` for a file already read into memory (a watched-folder import's saved copy).
pub fn load_csv_bytes(bytes: &[u8], invert_amounts: bool, map: Option<&ColumnMap>) -> std::io::Result<LoadResult> {
    load_from_reader_with(bytes, invert_amounts, map)
}

/// `inspect_csv` for a file already read into memory.
pub fn inspect_csv_bytes(bytes: &[u8]) -> std::io::Result<CsvInspection> {
    inspect_reader(bytes)
}

/// Where the amount comes from: one signed column, or separate money-out and
/// money-in columns.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AmountColumns {
    Single { column: usize },
    DebitCredit { debit: usize, credit: usize },
}

/// Which column (by 0-based position) holds what, as picked by the person.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ColumnMap {
    pub date: usize,
    pub description: usize,
    pub amount: AmountColumns,
    #[serde(default)]
    pub category: Option<usize>,
}

impl ColumnMap {
    /// True when every mapped column exists in a row `width` cells wide.
    fn fits_within(&self, width: usize) -> bool {
        let amount_ok = match self.amount {
            AmountColumns::Single { column } => column < width,
            AmountColumns::DebitCredit { debit, credit } => debit < width && credit < width,
        };
        amount_ok && self.date < width && self.description < width && self.category.is_none_or(|c| c < width)
    }

    /// True when the same column is used for two different questions.
    fn repeats_a_column(&self) -> bool {
        let mut used = vec![self.date, self.description];
        match self.amount {
            AmountColumns::Single { column } => used.push(column),
            AmountColumns::DebitCredit { debit, credit } => used.extend([debit, credit]),
        }
        used.extend(self.category);
        let count = used.len();
        used.sort_unstable();
        used.dedup();
        used.len() != count
    }

    /// The header names this map points at, so the choice can be remembered by name and found again when a
    /// later file has the same headers in another order. `None` when any index is outside `headers`.
    pub fn names(&self, headers: &[String]) -> Option<ColumnNames> {
        let name = |i: usize| headers.get(i).filter(|h| !h.trim().is_empty()).cloned();
        Some(ColumnNames {
            date: name(self.date)?,
            description: name(self.description)?,
            amount: match self.amount {
                AmountColumns::Single { column } => AmountNames::Single { column: name(column)? },
                AmountColumns::DebitCredit { debit, credit } => AmountNames::DebitCredit {
                    debit: name(debit)?,
                    credit: name(credit)?,
                },
            },
            category: match self.category {
                Some(c) => Some(name(c)?),
                None => None,
            },
        })
    }
}

/// Where the amount comes from, by header name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AmountNames {
    Single { column: String },
    DebitCredit { debit: String, credit: String },
}

/// A column choice by header name rather than position: what an account remembers between imports.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ColumnNames {
    pub date: String,
    pub description: String,
    pub amount: AmountNames,
    #[serde(default)]
    pub category: Option<String>,
}

fn find_remembered_column(headers: &[String], name: &str) -> Option<usize> {
    let name = name.trim();
    if name.is_empty() {
        return None;
    }
    headers.iter().position(|h| h.trim().eq_ignore_ascii_case(name))
}

impl ColumnNames {
    /// Whichever of these names are still among `headers`, as a guess for pre-filling the picker when a
    /// later file renamed some of them. A field whose name is gone is `None`.
    pub fn partial_guess(&self, headers: &[String]) -> ColumnGuess {
        let find = |name: &str| find_remembered_column(headers, name);
        let (amount, debit, credit) = match &self.amount {
            AmountNames::Single { column } => (find(column), None, None),
            AmountNames::DebitCredit { debit, credit } => (None, find(debit), find(credit)),
        };
        ColumnGuess {
            date: find(&self.date),
            description: find(&self.description),
            amount,
            debit,
            credit,
        }
    }

    /// Finds each name among `headers` (ignoring case and surrounding spaces; the first match wins).
    /// `None` unless every name is found.
    pub fn resolve(&self, headers: &[String]) -> Option<ColumnMap> {
        let find = |name: &str| find_remembered_column(headers, name);
        Some(ColumnMap {
            date: find(&self.date)?,
            description: find(&self.description)?,
            amount: match &self.amount {
                AmountNames::Single { column } => AmountColumns::Single { column: find(column)? },
                AmountNames::DebitCredit { debit, credit } => AmountColumns::DebitCredit {
                    debit: find(debit)?,
                    credit: find(credit)?,
                },
            },
            category: match &self.category {
                Some(c) => Some(find(c)?),
                None => None,
            },
        })
    }
}

/// Best guesses at which header is which, for pre-filling the picker.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ColumnGuess {
    pub date: Option<usize>,
    pub description: Option<usize>,
    pub amount: Option<usize>,
    pub debit: Option<usize>,
    pub credit: Option<usize>,
}

/// A quick look at a CSV: its headers, the first few rows, and which of the
/// required columns couldn't be found by name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CsvInspection {
    pub headers: Vec<String>,
    pub sample_rows: Vec<Vec<String>>,
    pub missing: Vec<String>,
    pub guess: ColumnGuess,
}

/// Opens the CSV at `path` and returns its headers, first few rows, which
/// required columns couldn't be found by name, and best-guess positions for
/// them. A headerless file reports no headers and nothing missing.
pub fn inspect_csv(path: impl AsRef<Path>) -> std::io::Result<CsvInspection> {
    inspect_reader(File::open(path)?)
}

fn inspect_reader<R: Read>(reader: R) -> std::io::Result<CsvInspection> {
    let mut csv_reader = csv::ReaderBuilder::new().has_headers(false).from_reader(reader);
    // The header and five sample rows are all that is shown; a bad row further down is the real loader's to report.
    let mut rows = Vec::new();
    for record in csv_reader.records().take(6) {
        rows.push(record.map_err(plain_read_error)?);
    }
    inspect_records(rows)
}

/// Inspects rows already split into cells (a CSV's, or a workbook sheet's); only the first six are looked at.
pub(crate) fn inspect_records(mut rows: Vec<csv::StringRecord>) -> std::io::Result<CsvInspection> {
    rows.truncate(6);

    let nothing_guessed = ColumnGuess {
        date: None,
        description: None,
        amount: None,
        debit: None,
        credit: None,
    };
    let empty = |guess| CsvInspection {
        headers: Vec::new(),
        sample_rows: Vec::new(),
        missing: Vec::new(),
        guess,
    };
    let Some(first_row) = rows.first() else {
        return Ok(empty(nothing_guessed));
    };
    if first_row_is_plain_data(first_row) {
        return Ok(empty(nothing_guessed));
    }

    let guess = ColumnGuess {
        date: find_date_column(first_row).ok(),
        description: find_column_exact(first_row, "description"),
        amount: find_column_exact(first_row, "amount"),
        debit: find_column_exact(first_row, "debit"),
        credit: find_column_exact(first_row, "credit"),
    };
    let mut missing = Vec::new();
    if guess.date.is_none() {
        missing.push("date".to_string());
    }
    if guess.description.is_none() {
        missing.push("description".to_string());
    }
    if guess.amount.is_none() && !(guess.debit.is_some() && guess.credit.is_some()) {
        missing.push("amount".to_string());
    }

    Ok(CsvInspection {
        headers: first_row.iter().map(|h| h.trim().to_string()).collect(),
        sample_rows: rows[1..]
            .iter()
            .take(5)
            .map(|r| r.iter().map(|c| c.trim().to_string()).collect())
            .collect(),
        missing,
        guess,
    })
}

/// The optional columns (found by name, same as `date`/`description`) that
/// only this app's own CSV export carries — a real bank export has none of
/// these, so every field here is routinely `None`.
#[derive(Debug, Default, Clone, Copy)]
struct ExtraColumns {
    account: Option<usize>,
    category: Option<usize>,
    tags: Option<usize>,
    notes: Option<usize>,
    /// The bank's own "still pending" marker.
    pending: Option<usize>,
    /// A currency code column; a row in anything but US dollars is refused.
    currency: Option<usize>,
}

/// Whether a currency cell means US dollars: the code, the sign, or the name as banks write them.
fn is_us_dollars(cell: &str) -> bool {
    let cell = cell.trim().to_ascii_lowercase();
    [
        "usd",
        "$",
        "us$",
        "us dollar",
        "us dollars",
        "u.s. dollar",
        "u.s. dollars",
        "united states dollar",
        "united states dollars",
    ]
    .contains(&cell.as_str())
}

/// The currency column's header, when the file has one.
fn find_currency_column(headers: &csv::StringRecord) -> Option<usize> {
    ["currency", "iso_currency_code", "currency code"]
        .iter()
        .find_map(|name| find_column_exact(headers, name))
}

#[cfg(test)]
fn load_from_reader<R: Read>(reader: R, invert_amounts: bool) -> std::io::Result<LoadResult> {
    load_from_reader_with(reader, invert_amounts, None)
}

fn load_from_reader_with<R: Read>(reader: R, invert_amounts: bool, map: Option<&ColumnMap>) -> std::io::Result<LoadResult> {
    // Read without letting the csv crate consume row 1 as a header — some
    // real exports have no header at all, and we can only tell by looking.
    let mut csv_reader = csv::ReaderBuilder::new().has_headers(false).from_reader(reader);
    let mut rows = Vec::new();
    for record in csv_reader.records() {
        rows.push(record.map_err(plain_read_error)?);
    }
    load_records(rows, None, invert_amounts, map, false)
}

/// Loads rows already split into cells. `row_numbers` gives each row's own number in its source
/// (a workbook skips empty rows); without it, rows count from 1 like a CSV's lines. With
/// `strict_money`, an amount with more than two decimal places is refused instead of kept.
pub(crate) fn load_records(
    rows: Vec<csv::StringRecord>,
    row_numbers: Option<Vec<usize>>,
    invert_amounts: bool,
    map: Option<&ColumnMap>,
    strict_money: bool,
) -> std::io::Result<LoadResult> {
    let Some(first_row) = rows.first() else {
        return Ok(LoadResult::default());
    };

    // A real header ("Date", "Amount", ...) never parses as a valid date +
    // amount pair; a headerless export's first row always does. A
    // headerless file has no named columns at all, so it can never carry
    // Account/Category/Tags either — those stay None.
    let (date_col, description_col, amount_source, extra, data_rows, first_row_number, has_header) = if let Some(map) = map {
        // The person chose the columns from a header list, so row 1 is
        // always the header and the three questions are not looked up by
        // name (Category, Tags and Notes still are; Account never is).
        if !map.fits_within(first_row.len()) {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "The columns you picked aren't all in this file. Start the import again and pick them.",
            ));
        }
        if map.repeats_a_column() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "Pick a different column for each question.",
            ));
        }
        let amount_source = match map.amount {
            AmountColumns::Single { column } => AmountSource::Single(column),
            AmountColumns::DebitCredit { debit, credit } => AmountSource::DebitCredit { debit, credit },
        };
        // The file's own Category column still counts, unless the person pointed another question at it.
        let mut taken = vec![map.date, map.description];
        match map.amount {
            AmountColumns::Single { column } => taken.push(column),
            AmountColumns::DebitCredit { debit, credit } => taken.extend([debit, credit]),
        }
        taken.extend(map.category);
        let free = |name: &str| find_column_exact(first_row, name).filter(|c| !taken.contains(c));
        let category = map.category.or_else(|| free("category"));
        // No Account column is read: every row goes to the account the person is importing into.
        let extra = ExtraColumns {
            account: None,
            category,
            tags: free("tags"),
            notes: free("notes"),
            pending: free("pending"),
            currency: find_currency_column(first_row).filter(|c| !taken.contains(c)),
        };
        (map.date, map.description, amount_source, extra, &rows[1..], 2, true)
    } else if first_row_is_plain_data(first_row) {
        (0, 1, AmountSource::Single(2), ExtraColumns::default(), &rows[..], 1, false)
    } else {
        let date_col = find_date_column(first_row)?;
        let description_col = find_column_exact(first_row, "description").ok_or_else(|| missing_column("description"))?;
        let amount_source = find_amount_source(first_row)?;
        let extra = ExtraColumns {
            account: find_column_exact(first_row, "account"),
            category: find_column_exact(first_row, "category"),
            tags: find_column_exact(first_row, "tags"),
            notes: find_column_exact(first_row, "notes"),
            pending: find_column_exact(first_row, "pending"),
            currency: find_currency_column(first_row),
        };
        (date_col, description_col, amount_source, extra, &rows[1..], 2, true)
    };

    let mut result = LoadResult::default();
    if has_header {
        result.headers = first_row.iter().map(|h| h.trim().to_string()).collect();
    }
    let skipped = rows.len() - data_rows.len();
    for (idx, record) in data_rows.iter().enumerate() {
        let row_number = match &row_numbers {
            Some(numbers) => numbers[idx + skipped],
            None => first_row_number + idx,
        };
        match parse_row(record, date_col, description_col, &amount_source, &extra, invert_amounts, strict_money) {
            Ok((tx, account_name, tags, notes)) => {
                let pending = optional_cell(record, extra.pending)
                    .is_some_and(|v| matches!(v.to_ascii_lowercase().as_str(), "true" | "yes" | "y" | "1" | "pending"));
                result.transactions.push(tx);
                result.account_names.push(account_name);
                result.tags.push(tags);
                result.notes.push(notes);
                result.source_pending.push(pending);
            }
            Err(message) => result.errors.push(RowError {
                row_number,
                message,
                preview: Some(row_preview(record)),
            }),
        }
    }

    Ok(result)
}

/// A non-empty, trimmed cell at `col` (if any) — the shared "blank means
/// absent" rule for the optional Account/Category columns.
fn optional_cell(record: &csv::StringRecord, col: Option<usize>) -> Option<String> {
    col.and_then(|c| record.get(c))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Splits the Tags column the same way `toCsv` joins it (`"; "` — see
/// `src/app/App.tsx`'s transactions export), tolerating a lone `;` or extra spaces
/// from a hand-edited file.
fn parse_tags(record: &csv::StringRecord, col: Option<usize>) -> Vec<String> {
    let Some(raw) = col.and_then(|c| record.get(c)) else {
        return Vec::new();
    };
    raw.split(';').map(str::trim).filter(|s| !s.is_empty()).map(str::to_string).collect()
}

/// True when the row parses cleanly as (date, _, amount) at the fixed
/// positions a headerless three-column export uses — the signal that this
/// is real data, not a header row.
fn first_row_is_plain_data(record: &csv::StringRecord) -> bool {
    let date_ok = record.get(0).is_some_and(|s| parse_date(s.trim()).is_ok());
    let amount_ok = record.get(2).is_some_and(|s| parse_amount(s.trim()).is_ok());
    date_ok && amount_ok
}

fn missing_column(name: &str) -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::InvalidData, format!("missing required column: {name}"))
}

fn find_column_exact(headers: &csv::StringRecord, name: &str) -> Option<usize> {
    headers.iter().position(|h| h.trim().eq_ignore_ascii_case(name))
}

/// Prefers a column literally named "date", then "transaction date" (the
/// date of purchase, more useful than "posted date" for categorization),
/// then falls back to the first header containing "date" at all.
fn find_date_column(headers: &csv::StringRecord) -> std::io::Result<usize> {
    find_column_exact(headers, "date")
        .or_else(|| find_column_exact(headers, "transaction date"))
        .or_else(|| headers.iter().position(|h| h.to_lowercase().contains("date")))
        .ok_or_else(|| missing_column("date"))
}

enum AmountSource {
    Single(usize),
    DebitCredit { debit: usize, credit: usize },
}

/// Prefers a single signed "amount" column; falls back to separate
/// "debit"/"credit" columns (as credit-card exports commonly use) — a
/// filled debit becomes a negative amount, a filled credit stays positive.
fn find_amount_source(headers: &csv::StringRecord) -> std::io::Result<AmountSource> {
    if let Some(col) = find_column_exact(headers, "amount") {
        return Ok(AmountSource::Single(col));
    }
    match (find_column_exact(headers, "debit"), find_column_exact(headers, "credit")) {
        (Some(debit), Some(credit)) => Ok(AmountSource::DebitCredit { debit, credit }),
        _ => Err(missing_column("amount (or debit/credit)")),
    }
}

/// One parsed row: the transaction itself, plus its optional Account/Tags/
/// Notes columns (see `LoadResult`'s own doc comment).
type ParsedRow = (Transaction, Option<String>, Vec<String>, Option<String>);

fn parse_row(
    record: &csv::StringRecord,
    date_col: usize,
    description_col: usize,
    amount_source: &AmountSource,
    extra: &ExtraColumns,
    invert_amounts: bool,
    strict_money: bool,
) -> Result<ParsedRow, String> {
    let date_str = record.get(date_col).ok_or("missing date column")?;
    let raw_description = record.get(description_col).ok_or("missing description column")?;

    let date = parse_date(date_str.trim()).map_err(|_| format!("invalid date '{}'", date_str.trim()))?;

    let description = clean_description(raw_description);
    if description.is_empty() {
        return Err("empty description".to_string());
    }

    if let Some(code) = optional_cell(record, extra.currency).filter(|c| !is_us_dollars(c)) {
        return Err(format!("unsupported currency '{code}'"));
    }
    let mut amount = extract_amount(record, amount_source)?;
    if strict_money && amount.normalize().scale() > 2 {
        return Err(format!("too precise amount '{amount}'"));
    }
    if invert_amounts {
        amount = -amount;
    }

    let category = optional_cell(record, extra.category);
    let account_name = optional_cell(record, extra.account);
    let tags = parse_tags(record, extra.tags);
    let notes = optional_cell(record, extra.notes);

    Ok((
        Transaction {
            date,
            description,
            amount,
            category,
        },
        account_name,
        tags,
        notes,
    ))
}

fn extract_amount(record: &csv::StringRecord, source: &AmountSource) -> Result<Decimal, String> {
    match *source {
        AmountSource::Single(col) => {
            let raw = record.get(col).ok_or("missing amount column")?.trim();
            parse_amount(raw).map_err(|_| format!("invalid amount '{raw}'"))
        }
        AmountSource::DebitCredit { debit, credit } => {
            let debit_str = record.get(debit).unwrap_or("").trim();
            let credit_str = record.get(credit).unwrap_or("").trim();
            if !debit_str.is_empty() {
                parse_amount(debit_str)
                    .map(|v| -v.abs())
                    .map_err(|_| format!("invalid debit amount '{debit_str}'"))
            } else if !credit_str.is_empty() {
                parse_amount(credit_str)
                    .map(|v| v.abs())
                    .map_err(|_| format!("invalid credit amount '{credit_str}'"))
            } else {
                Err("row has neither a debit nor a credit amount".to_string())
            }
        }
    }
}

fn parse_date(s: &str) -> Result<NaiveDate, ()> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d")
        .or_else(|_| NaiveDate::parse_from_str(s, "%m/%d/%Y"))
        .map_err(|_| ())
}

/// Accepts a plain decimal ("-1850.00") or accounting style ("$1,234.56",
/// "($1,234.56)" for negative — the convention this crate's real bank
/// exports use).
fn parse_amount(s: &str) -> Result<Decimal, ()> {
    let s = s.trim();
    let negative = s.starts_with('(') && s.ends_with(')');
    let inner = if negative { &s[1..s.len() - 1] } else { s };
    let cleaned: String = inner.chars().filter(|c| *c != '$' && *c != ',').collect();

    let value = Decimal::from_str(cleaned.trim()).map_err(|_| ())?;
    Ok(if negative { -value } else { value })
}

/// Real exports pack a multi-line memo into one field with literal
/// "<br />" separators — only the first line is the merchant name that
/// matters for categorization; the rest is transaction-id/trace noise.
fn clean_description(raw: &str) -> String {
    raw.split("<br />")
        .next()
        .unwrap_or(raw)
        .replace("&amp;", "&")
        .replace("&gt;", ">")
        .replace("&lt;", "<")
        .trim()
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn load_str(csv_text: &str) -> LoadResult {
        load_from_reader(Cursor::new(csv_text), false).expect("reader itself should not fail")
    }

    #[test]
    fn a_map_replaces_the_by_name_lookup() {
        let csv = "Posted,Memo,Amt\n2026-08-05,Coffee,-4.50\n2026-08-06,Pay,100.00\n";
        let map = ColumnMap {
            date: 0,
            description: 1,
            amount: AmountColumns::Single { column: 2 },
            category: None,
        };
        let result = load_from_reader_with(csv.as_bytes(), false, Some(&map)).unwrap();
        assert_eq!(result.transactions.len(), 2);
        assert_eq!(result.transactions[0].description, "Coffee");
        assert_eq!(result.transactions[1].amount, Decimal::from_str("100.00").unwrap());
    }

    #[test]
    fn a_map_can_use_separate_debit_and_credit_columns() {
        let csv = "When,What,Out,In\n2026-08-05,Coffee,4.50,\n2026-08-06,Pay,,100.00\n";
        let map = ColumnMap {
            date: 0,
            description: 1,
            amount: AmountColumns::DebitCredit { debit: 2, credit: 3 },
            category: None,
        };
        let result = load_from_reader_with(csv.as_bytes(), false, Some(&map)).unwrap();
        assert_eq!(result.transactions[0].amount, Decimal::from_str("-4.50").unwrap());
        assert_eq!(result.transactions[1].amount, Decimal::from_str("100.00").unwrap());
    }

    #[test]
    fn a_map_pointing_past_the_end_of_the_file_is_refused_plainly() {
        let csv = "Posted,Memo\n2026-08-05,Coffee\n";
        let map = ColumnMap {
            date: 0,
            description: 1,
            amount: AmountColumns::Single { column: 5 },
            category: None,
        };
        let err = load_from_reader_with(csv.as_bytes(), false, Some(&map)).unwrap_err();
        assert!(err.to_string().contains("column"), "{err}");
    }

    #[test]
    fn a_bad_cell_in_a_mapped_column_is_a_row_error_and_the_rest_import() {
        let csv = "Posted,Memo,Amt\n2026-08-05,Coffee,-4.50\n2026-08-06,Pay,oops\n";
        let map = ColumnMap {
            date: 0,
            description: 1,
            amount: AmountColumns::Single { column: 2 },
            category: None,
        };
        let result = load_from_reader_with(csv.as_bytes(), false, Some(&map)).unwrap();
        assert_eq!(result.transactions.len(), 1);
        assert_eq!(result.errors[0].row_number, 3);
    }

    #[test]
    fn inspecting_a_file_with_unknown_headers_lists_what_is_missing() {
        let csv = "Posted,Memo,Amt\n2026-08-05,Coffee,-4.50\n";
        let found = inspect_reader(csv.as_bytes()).unwrap();
        assert_eq!(found.headers, vec!["Posted", "Memo", "Amt"]);
        assert_eq!(found.missing, vec!["date", "description", "amount"]);
        assert_eq!(found.guess.date, None, "'Posted' has no 'date' in it, so nothing is guessed for the date");
    }

    #[test]
    fn inspecting_duplicate_and_blank_headers_does_not_panic_and_picks_the_first_match() {
        let csv = "Date,Date,,Amount\n2026-08-05,2026-08-06,x,-4.50\n";
        let found = inspect_reader(csv.as_bytes()).unwrap();
        assert_eq!(found.headers.len(), 4);
        // A duplicated name resolves to the first matching column.
        assert_eq!(found.guess.date, Some(0));
        assert_eq!(found.guess.amount, Some(3));
    }

    #[test]
    fn inspecting_recognises_separate_debit_and_credit_columns() {
        let csv = "Date,Description,Debit,Credit\n2026-08-05,Coffee,4.50,\n";
        let found = inspect_reader(csv.as_bytes()).unwrap();
        assert!(found.missing.is_empty(), "{:?}", found.missing);
        assert_eq!(found.guess.debit, Some(2));
        assert_eq!(found.guess.credit, Some(3));

        let csv = "Date,Description,Debit\n2026-08-05,Coffee,4.50\n";
        let found = inspect_reader(csv.as_bytes()).unwrap();
        assert_eq!(found.missing, vec!["amount"]);
    }

    #[test]
    fn inspecting_a_recognised_file_reports_nothing_missing() {
        let csv = "Date,Description,Amount\n2026-08-05,Coffee,-4.50\n";
        assert!(inspect_reader(csv.as_bytes()).unwrap().missing.is_empty());
    }

    #[test]
    fn inspecting_a_headerless_file_reports_nothing_missing() {
        let csv = "2026-08-05,Coffee,-4.50\n";
        let found = inspect_reader(csv.as_bytes()).unwrap();
        assert!(found.missing.is_empty() && found.headers.is_empty());
    }

    #[test]
    fn inspecting_keeps_only_the_first_five_sample_rows() {
        let mut csv = String::from("Posted,Memo,Amt\n");
        for d in 1..=9 {
            csv.push_str(&format!("2026-08-0{d},Row {d},-1.00\n"));
        }
        assert_eq!(inspect_reader(csv.as_bytes()).unwrap().sample_rows.len(), 5);
    }

    #[test]
    fn parses_valid_rows() {
        let result = load_str(
            "date,description,amount\n\
             2026-08-20,Union Realty,-1850.00\n\
             2026-08-26,Payroll Deposit,3120.00\n",
        );

        assert!(result.errors.is_empty());
        assert_eq!(result.transactions.len(), 2);

        let rent = &result.transactions[0];
        assert_eq!(rent.date, chrono::NaiveDate::from_ymd_opt(2026, 8, 20).unwrap());
        assert_eq!(rent.description, "Union Realty");
        assert_eq!(rent.amount, "-1850.00".parse().unwrap());
        assert_eq!(rent.category, None);

        let payroll = &result.transactions[1];
        assert_eq!(payroll.amount, "3120.00".parse().unwrap());
    }

    #[test]
    fn trims_whitespace_in_description() {
        let result = load_str("date,description,amount\n2026-08-20,  Union Realty  ,-1850.00\n");
        assert_eq!(result.transactions[0].description, "Union Realty");
    }

    #[test]
    fn reports_malformed_row_without_dropping_good_ones() {
        let result = load_str(
            "date,description,amount\n\
             2026-08-20,Union Realty,-1850.00\n\
             not-a-date,Broken Row,-10.00\n\
             2026-08-26,Payroll Deposit,3120.00\n",
        );

        // the two good rows still come through
        assert_eq!(result.transactions.len(), 2);

        // the bad row is reported against its real CSV line number, not dropped silently
        assert_eq!(result.errors.len(), 1);
        assert_eq!(result.errors[0].row_number, 3);
        assert!(result.errors[0].message.contains("not-a-date"));
    }

    #[test]
    fn rejects_empty_description() {
        let result = load_str("date,description,amount\n2026-08-20,,-1850.00\n");
        assert_eq!(result.transactions.len(), 0);
        assert_eq!(result.errors.len(), 1);
        assert!(result.errors[0].message.contains("description"));
    }

    #[test]
    fn rejects_invalid_amount() {
        let result = load_str("date,description,amount\n2026-08-20,Union Realty,not-a-number\n");
        assert_eq!(result.transactions.len(), 0);
        assert_eq!(result.errors.len(), 1);
        assert!(result.errors[0].message.contains("not-a-number"));
    }

    // The tests below capture quirks of a real bank export: columns in a
    // different order with extra columns in between, US-style dates,
    // accounting-style amounts ($, commas, parens for negative), and
    // multi-line descriptions joined with literal "<br />" tags.

    #[test]
    fn columns_are_matched_by_header_name_not_position() {
        let result = load_str(
            "Date,Description,Comments,Check Number, Amount, Balance\n\
             \"8/3/2026\",\"WITHDRAWAL LMCU MORTGAGE\",\"\",\"\",\"($2,405.94)\",\"$26,817.37\"\n",
        );

        assert!(result.errors.is_empty());
        let tx = &result.transactions[0];
        assert_eq!(tx.date, chrono::NaiveDate::from_ymd_opt(2026, 8, 3).unwrap());
        assert_eq!(tx.description, "WITHDRAWAL LMCU MORTGAGE");
        assert_eq!(tx.amount, "-2405.94".parse().unwrap());
    }

    #[test]
    fn parses_a_positive_amount_with_dollar_sign_and_thousands_comma() {
        let result = load_str(
            "Date,Description,Comments,Check Number, Amount, Balance\n\
             \"4/1/2026\",\"DEPOSIT RBC MINISTRIES\",\"\",\"\",\"$1,753.26\",\"$9,327.12\"\n",
        );

        assert!(result.errors.is_empty());
        assert_eq!(result.transactions[0].amount, "1753.26".parse().unwrap());
    }

    #[test]
    fn strips_html_br_tags_keeping_only_the_merchant_line() {
        let result = load_str(
            "Date,Description,Comments,Check Number, Amount, Balance\n\
             \"8/4/2026\",\"WITHDRAWAL CONSUMERS ENERGY<br />TYPE: ENERGYBILL  ID: *2310<br />CO: CONSUMERS ENERGY\",\"\",\"\",\"($126.00)\",\"$26,691.37\"\n",
        );

        assert!(result.errors.is_empty());
        assert_eq!(result.transactions[0].description, "WITHDRAWAL CONSUMERS ENERGY");
    }

    #[test]
    fn missing_a_required_column_is_reported_as_an_error_up_front() {
        let outcome = load_from_reader(Cursor::new("Date,Description,Comments\n2026-08-20,Union Realty,\n"), false);
        assert!(outcome.is_err(), "expected an error when the amount column is missing entirely");
    }

    // A third real-world shape: a credit card export with no single Amount
    // column at all (separate Debit/Credit columns instead) and two date
    // columns (Transaction Date vs Posted Date — not literally "Date").

    #[test]
    fn derives_amount_from_separate_debit_and_credit_columns() {
        let result = load_str(
            "Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit\n\
             2026-08-25,2026-08-26,2392,SAMS CLUB #6359,Merchandise,167.99,\n\
             2026-08-10,2026-08-10,2392,CAPITAL ONE ONLINE PYMT,Payment/Credit,,5800.00\n",
        );

        assert!(result.errors.is_empty());
        assert_eq!(result.transactions.len(), 2);

        let purchase = &result.transactions[0];
        assert_eq!(purchase.description, "SAMS CLUB #6359");
        assert_eq!(purchase.amount, "-167.99".parse().unwrap());

        let payment = &result.transactions[1];
        assert_eq!(payment.amount, "5800.00".parse().unwrap());
    }

    #[test]
    fn prefers_transaction_date_over_posted_date_when_there_is_no_plain_date_column() {
        let result = load_str(
            "Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit\n\
             2026-08-25,2026-08-26,2392,SAMS CLUB #6359,Merchandise,167.99,\n",
        );

        assert_eq!(result.transactions[0].date, chrono::NaiveDate::from_ymd_opt(2026, 8, 25).unwrap());
    }

    #[test]
    fn a_row_with_neither_debit_nor_credit_populated_is_a_row_error_not_a_zero_amount() {
        let result = load_str(
            "Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit\n\
             2026-08-25,2026-08-26,2392,SAMS CLUB #6359,Merchandise,167.99,\n\
             2026-08-26,2026-08-27,2392,MYSTERY ROW,Other,,\n",
        );

        assert_eq!(result.transactions.len(), 1);
        assert_eq!(result.errors.len(), 1);
        assert!(result.errors[0].message.contains("debit") || result.errors[0].message.contains("credit"));
    }

    #[test]
    fn missing_amount_debit_and_credit_columns_is_an_error_up_front() {
        let outcome = load_from_reader(
            Cursor::new("Transaction Date,Posted Date,Card No.,Description,Category\n2026-08-20,2026-08-21,1,Union Realty\n"),
            false,
        );
        assert!(outcome.is_err());
    }

    // A fourth real-world shape: a credit-card *statement* export using the
    // opposite sign convention from everything else — a charge is positive
    // (it increases what you owe), a payment is negative (it decreases what
    // you owe) — versus this crate's negative-means-money-out convention.

    #[test]
    fn invert_amounts_option_controls_whether_signs_flip() {
        // invert_amounts=true: a charge (positive in the file) becomes a
        // negative expense, a payment (negative in the file) becomes a
        // positive credit.
        let inverted = load_from_reader(
            Cursor::new(
                "Date,Description,Amount\n\
                 08/27/2026,APPLE.COM/BILL,2.99\n\
                 08/05/2026,AUTOPAY PAYMENT - THANK YOU,-43.08\n",
            ),
            true,
        )
        .unwrap();
        assert!(inverted.errors.is_empty());
        assert_eq!(inverted.transactions[0].amount, "-2.99".parse().unwrap());
        assert_eq!(inverted.transactions[1].amount, "43.08".parse().unwrap());

        // invert_amounts=false: signs are left exactly as in the file.
        let not_inverted = load_from_reader(Cursor::new("Date,Description,Amount\n08/27/2026,APPLE.COM/BILL,2.99\n"), false).unwrap();
        assert_eq!(not_inverted.transactions[0].amount, "2.99".parse().unwrap());
    }

    // A fifth real-world shape: no header row at all — every line, including
    // the first, is a plain (date, description, amount) data row.

    #[test]
    fn a_file_with_no_header_row_is_detected_and_every_row_is_parsed() {
        let result = load_str(
            "2026-08-05,\"Internet transfer to LAKE MICHIGAN CREDIT UNION\",-5800.0\n\
             2026-08-05,\"Internet transfer from LAKE MICHIGAN CREDIT UNION\",19000.0\n\
             2026-08-02,\"Interest Payment\",117.07\n",
        );

        assert!(result.errors.is_empty());
        assert_eq!(result.transactions.len(), 3, "the first row must not be mistaken for a header");
        assert_eq!(result.transactions[0].description, "Internet transfer to LAKE MICHIGAN CREDIT UNION");
        assert_eq!(result.transactions[0].amount, "-5800.0".parse().unwrap());
        assert_eq!(result.transactions[2].amount, "117.07".parse().unwrap());
    }

    #[test]
    fn a_leading_utf8_bom_does_not_break_header_column_matching() {
        // Excel's "CSV UTF-8" save option prepends a byte-order-mark —
        // left un-stripped, it silently attaches to the first header cell
        // ("date" becomes "\u{FEFF}date"), breaking find_column_exact's
        // match and turning a perfectly valid export into a "missing
        // required column: date" error.
        let mut bytes = vec![0xEFu8, 0xBB, 0xBF];
        bytes.extend_from_slice(b"date,description,amount\n2026-08-20,Union Realty,-1850.00\n");
        let result = load_from_reader(Cursor::new(bytes), false).unwrap();

        assert!(result.errors.is_empty());
        assert_eq!(result.transactions.len(), 1);
        assert_eq!(result.transactions[0].description, "Union Realty");
    }

    #[test]
    fn a_headerless_files_malformed_row_still_reports_its_real_line_number() {
        let result = load_str(
            "2026-08-05,Good Row,-5800.0\n\
             not-a-date,Broken Row,-10.00\n",
        );

        assert_eq!(result.transactions.len(), 1);
        assert_eq!(result.errors.len(), 1);
        assert_eq!(result.errors[0].row_number, 2);
    }

    // A sixth shape: this app's own Transactions CSV export (Date, Description,
    // Amount, Account, Category, Tags — see `toCsv`'s headers in
    // `src/app/App.tsx`), re-imported. The round trip only works if these
    // extra columns are actually read back, not just tolerated as noise
    // like a bank export's balance/check-number columns are.

    #[test]
    fn reads_back_this_apps_own_exported_account_category_and_tags_columns() {
        let result = load_str(
            "Date,Description,Amount,Account,Category,Tags\n\
             2026-08-20,Union Realty,-1850.00,Checking,Rent,\n\
             2026-08-26,Farmers Market,-42.50,Checking,Groceries,weekend; cash\n",
        );

        assert!(result.errors.is_empty());
        assert_eq!(result.transactions.len(), 2);
        assert_eq!(result.account_names, vec![Some("Checking".to_string()), Some("Checking".to_string())]);
        assert_eq!(result.transactions[0].category.as_deref(), Some("Rent"));
        assert_eq!(result.tags[0], Vec::<String>::new());
        assert_eq!(result.transactions[1].category.as_deref(), Some("Groceries"));
        assert_eq!(result.tags[1], vec!["weekend".to_string(), "cash".to_string()]);
    }

    #[test]
    fn a_blank_category_or_account_cell_is_none_not_an_empty_string() {
        let result = load_str("Date,Description,Amount,Account,Category,Tags\n2026-08-20,Union Realty,-1850.00,,,\n");

        assert_eq!(result.account_names, vec![None]);
        assert_eq!(result.transactions[0].category, None);
        assert_eq!(result.tags[0], Vec::<String>::new());
    }

    #[test]
    fn a_real_bank_export_without_those_columns_leaves_account_and_tags_empty() {
        // Confirms the new optional columns don't change behavior for the
        // overwhelmingly common case — a real bank CSV never has them.
        let result = load_str("date,description,amount\n2026-08-20,Union Realty,-1850.00\n");

        assert_eq!(result.account_names, vec![None]);
        assert_eq!(result.transactions[0].category, None);
        assert_eq!(result.tags[0], Vec::<String>::new());
    }

    #[test]
    fn reads_back_an_optional_notes_column_case_insensitively_preserving_internal_newlines() {
        let result = load_str(
            "Date,Description,Amount,NOTES\n\
             2026-08-20,Union Realty,-1850.00,\"Receipt checked\nReimbursed by Sam\"\n\
             2026-08-26,Farmers Market,-42.50,\n",
        );

        assert!(result.errors.is_empty());
        assert_eq!(result.notes, vec![Some("Receipt checked\nReimbursed by Sam".to_string()), None]);
    }

    #[test]
    fn a_real_bank_export_without_a_notes_column_leaves_notes_empty() {
        let result = load_str("date,description,amount\n2026-08-20,Union Realty,-1850.00\n");

        assert_eq!(result.notes, vec![None]);
    }

    fn single_map(date: usize, description: usize, amount: usize) -> ColumnMap {
        ColumnMap {
            date,
            description,
            amount: AmountColumns::Single { column: amount },
            category: None,
        }
    }

    #[test]
    fn a_mapped_file_keeps_its_own_category_column() {
        let csv = "Posted,Memo,Amt,Category
2026-08-05,Coffee,-4.50,Dining
";
        let result = load_from_reader_with(csv.as_bytes(), false, Some(&single_map(0, 1, 2))).unwrap();
        assert_eq!(result.transactions[0].category.as_deref(), Some("Dining"));
    }

    #[test]
    fn a_category_header_the_person_used_for_something_else_is_not_the_category() {
        let csv = "Posted,Category,Amt
2026-08-05,Coffee,-4.50
";
        let result = load_from_reader_with(csv.as_bytes(), false, Some(&single_map(0, 1, 2))).unwrap();
        assert_eq!(result.transactions[0].description, "Coffee");
        assert_eq!(result.transactions[0].category, None);
    }

    #[test]
    fn a_column_picked_as_the_description_is_not_also_read_as_notes_or_tags() {
        let csv = "Posted,Notes,Amt\n2026-08-05,Coffee,-4.50\n";
        let result = load_from_reader_with(csv.as_bytes(), false, Some(&single_map(0, 1, 2))).unwrap();
        assert_eq!(result.transactions[0].description, "Coffee");
        assert_eq!(result.notes, vec![None]);
        let csv = "Posted,Tags,Amt\n2026-08-05,Coffee,-4.50\n";
        let result = load_from_reader_with(csv.as_bytes(), false, Some(&single_map(0, 1, 2))).unwrap();
        assert_eq!(result.tags, vec![Vec::<String>::new()]);
        // Still read when they are separate columns.
        let csv = "Posted,Memo,Amt,Notes,Tags\n2026-08-05,Coffee,-4.50,hi,a; b\n";
        let result = load_from_reader_with(csv.as_bytes(), false, Some(&single_map(0, 1, 2))).unwrap();
        assert_eq!(result.notes, vec![Some("hi".to_string())]);
        assert_eq!(result.tags, vec![vec!["a".to_string(), "b".to_string()]]);
    }

    #[test]
    fn a_mapped_file_never_reads_an_account_column() {
        let csv = "Posted,Memo,Amt,Account
2026-08-05,Coffee,-4.50,XXXX1234
";
        let result = load_from_reader_with(csv.as_bytes(), false, Some(&single_map(0, 1, 2))).unwrap();
        assert_eq!(result.account_names, vec![None]);
    }

    #[test]
    fn a_map_that_uses_one_column_twice_is_refused() {
        let csv = "Posted,Memo,Amt
2026-08-05,Coffee,-4.50
";
        let err = load_from_reader_with(csv.as_bytes(), false, Some(&single_map(0, 0, 2))).unwrap_err();
        assert_eq!(err.to_string(), "Pick a different column for each question.");
        let split = ColumnMap {
            date: 0,
            description: 1,
            amount: AmountColumns::DebitCredit { debit: 2, credit: 2 },
            category: None,
        };
        assert!(load_from_reader_with(csv.as_bytes(), false, Some(&split)).is_err());
        let category = ColumnMap {
            category: Some(1),
            ..single_map(0, 1, 2)
        };
        assert!(load_from_reader_with(csv.as_bytes(), false, Some(&category)).is_err());
    }

    #[test]
    fn a_column_outside_the_file_says_to_start_again() {
        let csv = "Posted,Memo,Amt
2026-08-05,Coffee,-4.50
";
        let err = load_from_reader_with(csv.as_bytes(), false, Some(&single_map(0, 1, 9))).unwrap_err();
        assert!(err.to_string().ends_with("Start the import again and pick them."), "{err}");
    }

    #[test]
    fn the_loaded_result_carries_the_header_row() {
        let result = load_str(
            "Date, Description ,Amount
2026-08-05,Coffee,-4.50
",
        );
        assert_eq!(result.headers, vec!["Date", "Description", "Amount"]);
        assert!(
            load_str(
                "2026-08-05,Coffee,-4.50
"
            )
            .headers
            .is_empty()
        );
    }

    #[test]
    fn inspecting_reads_only_the_first_rows() {
        let mut csv = String::from(
            "Posted,Memo,Amt
",
        );
        for i in 0..5 {
            csv.push_str(&format!(
                "2026-08-0{},Row {i},-1.00
",
                i + 1
            ));
        }
        csv.push_str(
            "2026-08-09,Fine,-1.00
",
        );
        csv.push_str(
            "\"unterminated,quote
",
        );
        csv.push_str(
            "a,b
c,d,e,f
",
        );
        let inspection = inspect_reader(csv.as_bytes()).unwrap();
        assert_eq!(inspection.headers, vec!["Posted", "Memo", "Amt"]);
        assert_eq!(inspection.sample_rows.len(), 5);
    }

    fn headers(names: &[&str]) -> Vec<String> {
        names.iter().map(|n| n.to_string()).collect()
    }

    fn single_names(date: &str, description: &str, amount: &str) -> ColumnNames {
        ColumnNames {
            date: date.to_string(),
            description: description.to_string(),
            amount: AmountNames::Single { column: amount.to_string() },
            category: None,
        }
    }

    #[test]
    fn partial_guess_finds_the_single_amount_names_that_are_still_there() {
        let guess = single_names("Posted", "Memo", "Amt").partial_guess(&headers(&["Posted", "Details", "Amt"]));
        assert_eq!(guess.date, Some(0));
        assert_eq!(guess.description, None);
        assert_eq!(guess.amount, Some(2));
        assert_eq!((guess.debit, guess.credit), (None, None));
    }

    #[test]
    fn partial_guess_finds_debit_and_credit_names() {
        let names = ColumnNames {
            date: "Posted".to_string(),
            description: "Memo".to_string(),
            amount: AmountNames::DebitCredit {
                debit: "Out".to_string(),
                credit: "In".to_string(),
            },
            category: None,
        };
        let guess = names.partial_guess(&headers(&["Posted", "Memo", "Out", "Total"]));
        assert_eq!((guess.date, guess.description), (Some(0), Some(1)));
        assert_eq!((guess.debit, guess.credit), (Some(2), None));
        assert_eq!(guess.amount, None);
    }

    #[test]
    fn partial_guess_ignores_blank_names_and_ignores_case_and_spaces() {
        let guess = single_names("  posted ", "", "AMT").partial_guess(&headers(&["", "Posted", " amt "]));
        assert_eq!(guess.date, Some(1));
        assert_eq!(guess.description, None, "a blank name never matches a blank header");
        assert_eq!(guess.amount, Some(2));
    }

    #[test]
    fn partial_guess_takes_the_first_of_two_matching_headers() {
        let guess = single_names("Date", "Memo", "Amt").partial_guess(&headers(&["Date", "Memo", "Amt", "Date", "Amt"]));
        assert_eq!((guess.date, guess.amount), (Some(0), Some(2)));
    }

    #[test]
    fn a_file_that_is_not_utf8_gets_a_plain_message_to_save_it_again() {
        // A spreadsheet's plain "CSV" save on Windows writes one byte for an accented letter.
        let bytes = b"date,description,amount\n2026-08-20,Caf\xe9,-4.00\n".to_vec();
        for message in [
            load_from_reader(Cursor::new(bytes.clone()), false).unwrap_err().to_string(),
            inspect_reader(bytes.as_slice()).unwrap_err().to_string(),
        ] {
            assert!(message.contains("CSV UTF-8"), "tells the person how to save the file again: {message}");
            for technical in ["byte", "record", "field", "invalid utf-8", "CSV parse error"] {
                assert!(!message.contains(technical), "no technical wording ({technical}): {message}");
            }
        }
    }

    #[test]
    fn a_ragged_file_gets_a_plain_message_about_row_width() {
        let bytes = b"date,description,amount\n2026-08-20,Cafe\n".to_vec();
        for message in [
            load_from_reader(Cursor::new(bytes.clone()), false).unwrap_err().to_string(),
            inspect_reader(bytes.as_slice()).unwrap_err().to_string(),
        ] {
            assert!(message.contains("different number of columns"), "{message}");
            for technical in ["record", "field", "CSV parse error", "previous"] {
                assert!(!message.contains(technical), "no technical wording ({technical}): {message}");
            }
        }
    }

    #[test]
    fn an_unreadable_row_keeps_a_preview_of_its_cells() {
        let csv = "Date,Description,Amount\n2026-08-01,Rent,-900.00\n2026-08-02,Gas,-30.00\n2026-08-03,Coffee,abc\n";
        let result = load_from_reader_with(csv.as_bytes(), false, None).unwrap();

        assert_eq!(result.errors.len(), 1);
        assert_eq!(result.errors[0].row_number, 4);
        assert_eq!(result.errors[0].preview.as_deref(), Some("2026-08-03, Coffee, abc"));
        assert_eq!(
            crate::row_problem::plain_row_reason(&result.errors[0].message),
            "The amount isn't a number."
        );
    }

    #[test]
    fn a_long_row_preview_is_cut_to_sixty_characters_with_an_ellipsis() {
        let csv = format!("Date,Description,Amount\n2026-08-03,{},abc\n", "x".repeat(200));
        let result = load_from_reader_with(csv.as_bytes(), false, None).unwrap();

        let preview = result.errors[0].preview.clone().unwrap();
        assert_eq!(preview.chars().count(), 60);
        assert!(preview.starts_with("2026-08-03, xxx"));
        assert!(preview.ends_with('…'));
    }

    #[test]
    fn bytes_load_like_a_file_with_bom_crlf_quotes_and_lowercase_reordered_bank_metadata() {
        let csv = "\u{feff}bank,transaction_id,date,account,description,amount,currency,pending\r\n\
Practice Bank,t1,2026-11-17,Max Checking,\"Corner Cafe, Main St\",12.50,USD,false\r\n\
Practice Bank,t2,2026-11-18,Max Checking,Payroll,-1500.00,usd,true\r\n";
        let result = load_csv_bytes(csv.as_bytes(), true, None).unwrap();
        assert!(result.errors.is_empty(), "{:?}", result.errors);
        assert_eq!(result.transactions.len(), 2);
        assert_eq!(result.transactions[0].description, "Corner Cafe, Main St");
        assert_eq!(
            result.transactions[0].amount,
            Decimal::from_str("-12.50").unwrap(),
            "flipped: a positive charge is money out"
        );
        assert_eq!(result.transactions[1].amount, Decimal::from_str("1500.00").unwrap());
        assert_eq!(result.source_pending, vec![false, true], "the bank's own pending marker is kept per row");
    }

    #[test]
    fn a_row_in_another_currency_is_refused_rather_than_counted_as_dollars() {
        let csv = "Date,Description,Amount,Currency\n2026-11-17,Cafe,-4.00,USD\n2026-11-17,Hotel,-90.00,EUR\n2026-11-17,Shop,-3.00,\n";
        let result = load_csv_bytes(csv.as_bytes(), false, None).unwrap();
        assert_eq!(result.transactions.len(), 2);
        assert_eq!(result.errors.len(), 1);
        assert_eq!(result.errors[0].row_number, 3);
        assert!(result.errors[0].message.contains("EUR"), "{}", result.errors[0].message);
        assert_eq!(result.source_pending, vec![false, false]);
    }

    #[test]
    fn common_ways_of_writing_us_dollars_are_all_dollars() {
        let csv = "Date,Description,Amount,Currency
2026-11-17,A,-1.00,$
2026-11-17,B,-1.00,US Dollar
2026-11-17,C,-1.00,us$
2026-11-17,D,-1.00, USD 
2026-11-17,E,-1.00,US Dollars
2026-11-17,F,-1.00,CAD$
";
        let result = load_csv_bytes(csv.as_bytes(), false, None).unwrap();
        assert_eq!(result.transactions.len(), 5, "{:?}", result.errors);
        assert_eq!(result.errors.iter().map(|e| e.row_number).collect::<Vec<_>>(), vec![7]);
    }

    #[test]
    fn inspecting_bytes_reports_headers_and_missing_columns() {
        let inspection = inspect_csv_bytes(b"Posted,Memo,Amt\n2026-08-05,Coffee,-4.50\n").unwrap();
        assert_eq!(inspection.headers, vec!["Posted", "Memo", "Amt"]);
        assert_eq!(inspection.missing, vec!["date", "description", "amount"]);
    }
}
