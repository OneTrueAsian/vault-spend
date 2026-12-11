use super::*;
use chrono::{Datelike, NaiveDate};
use rust_decimal::Decimal;

pub(super) fn money(raw: &str) -> Result<Decimal, SyncError> {
    if raw.is_empty() || raw.len() > 96 {
        return Err(SyncError::InvalidInput("invalid amount"));
    }
    raw.parse().map_err(|_| SyncError::InvalidInput("invalid amount"))
}
/// A budget line from a phone names a group and month the app's own screens could have produced.
pub(super) fn budget_line(group: &str, period: &str) -> Result<(), SyncError> {
    let month = NaiveDate::parse_from_str(&format!("{period}-01"), "%Y-%m-%d").is_ok_and(|d| d.format("%Y-%m").to_string() == period);
    if !crate::setup_import::KNOWN_BUDGET_GROUPS.contains(&group) || !month {
        return Err(SyncError::InvalidInput("unknown budget group or month"));
    }
    Ok(())
}
pub(super) fn date(raw: &str) -> Result<NaiveDate, SyncError> {
    let d = NaiveDate::parse_from_str(raw, "%Y-%m-%d").map_err(|_| SyncError::InvalidInput("invalid date"))?;
    if !(1900..=2100).contains(&d.year()) || d.to_string() != raw {
        return Err(SyncError::InvalidInput("date is outside the supported range"));
    }
    Ok(d)
}
fn text(value: &str, max: usize, empty: bool) -> Result<String, SyncError> {
    let v = value.trim();
    if (!empty && v.is_empty()) || v.chars().count() > max {
        return Err(SyncError::InvalidInput("invalid text"));
    }
    Ok(v.into())
}
fn optional(value: &mut Option<String>, max: usize) -> Result<(), SyncError> {
    if let Some(v) = value {
        let normalized = text(v, max, true)?;
        *value = if normalized.is_empty() { None } else { Some(normalized) };
    }
    Ok(())
}
fn normalize_splits(splits: &mut [SyncSplit]) -> Result<(), SyncError> {
    if splits.len() > model::MAX_SPLITS {
        return Err(SyncError::LimitExceeded);
    }
    for s in splits {
        optional(&mut s.category, 256)?;
        if s.category.is_none() {
            return Err(SyncError::InvalidInput("split category required"));
        }
        optional(&mut s.note, super::super::NOTES_MAX_CHARS)?;
        s.amount = money(&s.amount)?.normalize().to_string();
    }
    Ok(())
}
fn normalize_tags(tags: &mut Vec<String>) -> Result<(), SyncError> {
    if tags.len() > model::MAX_TAGS {
        return Err(SyncError::LimitExceeded);
    }
    for tag in tags.iter_mut() {
        *tag = text(tag, 80, false)?;
    }
    tags.sort_by_key(|s| s.to_ascii_lowercase());
    tags.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
    Ok(())
}
pub(super) fn normalize_action<R>(action: &mut TransactionAction<R>) -> Result<(), SyncError> {
    match action {
        TransactionAction::Create { draft, .. } => {
            date(&draft.date)?;
            draft.amount = money(&draft.amount)?.normalize().to_string();
            draft.description = text(&draft.description, 2048, false)?;
            optional(&mut draft.category, 256)?;
            optional(&mut draft.notes, super::super::NOTES_MAX_CHARS)?;
            normalize_splits(&mut draft.splits)?;
            normalize_tags(&mut draft.tags)?;
        }
        TransactionAction::Edit { patch, .. } => {
            if patch.is_empty() {
                return Err(SyncError::InvalidInput("empty edit"));
            }
            if let Some(v) = &patch.date {
                date(v)?;
            }
            if let Some(v) = &mut patch.amount {
                *v = money(v)?.normalize().to_string();
            }
            if let Some(v) = &mut patch.description {
                *v = text(v, 2048, false)?;
            }
            if let FieldChange::Set(Some(raw)) = &mut patch.principal {
                *raw = money(raw)?.normalize().to_string();
            }
            if let FieldChange::Set(v) = &mut patch.category {
                optional(v, 256)?;
            }
            if let FieldChange::Set(v) = &mut patch.notes {
                optional(v, super::super::NOTES_MAX_CHARS)?;
            }
            if let Some(v) = &mut patch.splits {
                normalize_splits(v)?;
            }
            if let Some(v) = &mut patch.tags {
                normalize_tags(v)?;
            }
        }
        TransactionAction::Plan { plan } => {
            if plan.refs.len() > 1000 || plan.values.len() > 24 {
                return Err(SyncError::LimitExceeded);
            }
            for (key, value) in &plan.values {
                // A saved comparison setup is one document, with its own limit.
                let setup = plan.op == super::PlanOp::ComparisonSave && key == "payload";
                if setup && value.len() <= crate::comparisons::setup::MAX_PAYLOAD_BYTES {
                    continue;
                }
                if plan.op.is_import() && key == "batch" {
                    if value.len() > import::MAX_IMPORT_ENTRY_BYTES {
                        return Err(SyncError::LimitExceeded);
                    }
                    continue;
                }
                if value.chars().count() > super::super::NOTES_MAX_CHARS {
                    return Err(SyncError::LimitExceeded);
                }
            }
        }
        _ => {}
    }
    Ok(())
}
pub(super) fn output_shape<R>(action: &TransactionAction<R>) -> Vec<(SyncEntity, u32)> {
    let mut shape = Vec::new();
    let splits = match action {
        TransactionAction::Create { draft, .. } => {
            shape.push((SyncEntity::Transaction, 0));
            Some(&draft.splits)
        }
        TransactionAction::Edit { patch, .. } => patch.splits.as_ref(),
        TransactionAction::Plan { plan } => {
            shape.extend(plan.creates().map(|entity| (entity, 0)));
            if plan.op == super::PlanOp::SetupImport {
                shape.extend(setup::shape(plan));
            } else if plan.op.is_import() {
                shape.extend((0..import::row_count(plan)).map(|slot| (import::entity(plan.op), slot as u32)));
            }
            None
        }
        _ => None,
    };
    if let Some(splits) = splits {
        for slot in 0..splits.len() {
            shape.push((SyncEntity::TransactionSplit, slot as u32));
        }
    }
    shape
}
pub(super) fn target<R>(action: &TransactionAction<R>) -> Option<&R> {
    match action {
        TransactionAction::Create { .. } | TransactionAction::Plan { .. } => None,
        TransactionAction::Edit { transaction, .. } | TransactionAction::Delete { transaction } | TransactionAction::Restore { transaction } => {
            Some(transaction)
        }
    }
}
