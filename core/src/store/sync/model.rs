use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::fmt;

pub const SYNC_CONTRACT_VERSION: u32 = 1;
pub const MAX_SYNC_ENTRY_BYTES: usize = 256 * 1024;
pub const MAX_PENDING_SYNC_ENTRIES: usize = 10_000;
pub const MAX_SYNC_BATCH: usize = 1_000;
pub(super) const MAX_SPLITS: usize = 128;
pub(super) const MAX_TAGS: usize = 64;

/// IDs cross JSON as decimal strings, never as imprecise JavaScript numbers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct SyncRowId(i64);
impl SyncRowId {
    pub fn new(id: i64) -> Result<Self, SyncError> {
        if id <= 0 {
            return Err(SyncError::InvalidInput("row ID must be positive"));
        }
        Ok(Self(id))
    }
    pub fn get(self) -> i64 {
        self.0
    }
}
impl Serialize for SyncRowId {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.0.to_string())
    }
}
impl<'de> Deserialize<'de> for SyncRowId {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        let id = raw.parse::<i64>().map_err(serde::de::Error::custom)?;
        if id <= 0 || id.to_string() != raw {
            return Err(serde::de::Error::custom("expected a canonical positive row ID"));
        }
        Ok(Self(id))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SyncCopyIdentity {
    pub profile_id: String,
    pub incarnation: String,
    pub device_id: String,
    pub copy_id: String,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SyncScope {
    pub identity: SyncCopyIdentity,
    pub contract_version: u32,
    pub schema_fingerprint: String,
}
/// Supplied by the trusted desktop runtime, not by an incoming entry. Durable restore wiring is stage 2.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyncAuthority {
    pub profile_id: String,
    pub incarnation: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SyncEntity {
    Account,
    Member,
    Transaction,
    TransactionSplit,
    Goal,
    Bill,
    Asset,
    Holding,
}
impl SyncEntity {
    pub(super) fn table(self) -> &'static str {
        match self {
            Self::Account => "accounts",
            Self::Member => "family_members",
            Self::Transaction => "transactions",
            Self::TransactionSplit => "transaction_splits",
            Self::Goal => "buckets",
            Self::Bill => "recurring",
            Self::Asset => "assets",
            Self::Holding => "holdings",
        }
    }
    pub(super) fn name(self) -> &'static str {
        match self {
            Self::Account => "account",
            Self::Member => "member",
            Self::Transaction => "transaction",
            Self::TransactionSplit => "transaction_split",
            Self::Goal => "goal",
            Self::Bill => "bill",
            Self::Asset => "asset",
            Self::Holding => "holding",
        }
    }
    pub(super) const ALL: [Self; 8] = [
        Self::Account,
        Self::Member,
        Self::Transaction,
        Self::TransactionSplit,
        Self::Goal,
        Self::Bill,
        Self::Asset,
        Self::Holding,
    ];
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SyncReference {
    pub id: SyncRowId,
    /// None means an issued base row; Some requires that producer's committed mapping.
    pub created_by: Option<String>,
}
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "change", content = "value", rename_all = "snake_case", deny_unknown_fields)]
pub enum FieldChange<T> {
    #[default]
    Keep,
    Set(T),
}
impl<T> FieldChange<T> {
    pub(super) fn changed(&self) -> bool {
        matches!(self, Self::Set(_))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SyncSplit {
    pub category: Option<String>,
    pub amount: String,
    pub note: Option<String>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TransactionDraft<R> {
    pub date: String,
    pub description: String,
    pub amount: String,
    pub category: Option<String>,
    /// Explicit desired member; None clears any account default on both devices.
    pub member: Option<R>,
    pub notes: Option<String>,
    pub splits: Vec<SyncSplit>,
    pub tags: Vec<String>,
}
impl<R> TransactionDraft<R> {
    pub fn new(date: impl Into<String>, description: impl Into<String>, amount: impl Into<String>) -> Self {
        Self {
            date: date.into(),
            description: description.into(),
            amount: amount.into(),
            category: None,
            member: None,
            notes: None,
            splits: vec![],
            tags: vec![],
        }
    }
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TransactionPatch<R> {
    pub account: Option<R>,
    pub date: Option<String>,
    pub description: Option<String>,
    pub amount: Option<String>,
    pub principal: FieldChange<Option<String>>,
    pub category: FieldChange<Option<String>>,
    pub member: FieldChange<Option<R>>,
    pub notes: FieldChange<Option<String>>,
    pub splits: Option<Vec<SyncSplit>>,
    pub tags: Option<Vec<String>>,
    pub excluded_from_budget: Option<bool>,
    pub cleared: Option<bool>,
}
impl<R> Default for TransactionPatch<R> {
    fn default() -> Self {
        Self {
            account: None,
            date: None,
            description: None,
            amount: None,
            principal: FieldChange::Keep,
            category: FieldChange::Keep,
            member: FieldChange::Keep,
            notes: FieldChange::Keep,
            splits: None,
            tags: None,
            excluded_from_budget: None,
            cleared: None,
        }
    }
}
impl<R> TransactionPatch<R> {
    pub(super) fn is_empty(&self) -> bool {
        self.account.is_none()
            && self.date.is_none()
            && self.description.is_none()
            && self.amount.is_none()
            && !self.principal.changed()
            && !self.category.changed()
            && !self.member.changed()
            && !self.notes.changed()
            && self.splits.is_none()
            && self.tags.is_none()
            && self.excluded_from_budget.is_none()
            && self.cleared.is_none()
    }
}
/// This closed enum is stage 1's allow-list. File, password, profile and device actions are unrepresentable.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum TransactionAction<R> {
    Create {
        account: R,
        draft: TransactionDraft<R>,
    },
    Edit {
        transaction: R,
        patch: TransactionPatch<R>,
    },
    Delete {
        transaction: R,
    },
    Restore {
        transaction: R,
    },
    /// Everything that isn't a transaction edit.
    Plan {
        plan: super::PlanAction<R>,
    },
}
pub type LocalTransactionAction = TransactionAction<i64>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TransactionSnapshot<R> {
    pub account: R,
    pub date: String,
    pub description: String,
    pub amount: String,
    pub principal: Option<String>,
    pub category: Option<String>,
    pub member: Option<R>,
    pub notes: Option<String>,
    pub splits: Vec<SyncSplit>,
    pub tags: Vec<String>,
    pub excluded_from_budget: bool,
    pub cleared: bool,
    pub deleted: bool,
    pub settled: bool,
    pub linked: bool,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SyncOutput {
    pub entity: SyncEntity,
    pub id: SyncRowId,
    pub slot: u32,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SyncEntry {
    pub scope: SyncScope,
    pub operation_id: String,
    pub sequence: u64,
    pub recorded_at: String,
    pub action: TransactionAction<SyncReference>,
    pub before: Option<TransactionSnapshot<SyncReference>>,
    /// What a planning change overwrote, in words.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<std::collections::BTreeMap<String, String>>,
    pub outputs: Vec<SyncOutput>,
    pub dependencies: Vec<String>,
}
impl SyncEntry {
    pub fn from_json(json: &str) -> Result<Self, SyncError> {
        if json.len() > super::import::MAX_IMPORT_ENTRY_BYTES {
            return Err(SyncError::LimitExceeded);
        }
        let entry: Self = serde_json::from_str(json).map_err(|_| {
            if json.len() > MAX_SYNC_ENTRY_BYTES {
                SyncError::LimitExceeded
            } else {
                SyncError::InvalidInput("invalid transaction change")
            }
        })?;
        entry.within_limit(json.len())?;
        Ok(entry)
    }
    /// A file import is the one change allowed to be large.
    fn within_limit(&self, bytes: usize) -> Result<(), SyncError> {
        let import = matches!(&self.action, TransactionAction::Plan { plan } if plan.op.is_import());
        let limit = if import {
            super::import::MAX_IMPORT_ENTRY_BYTES
        } else {
            MAX_SYNC_ENTRY_BYTES
        };
        if bytes > limit {
            return Err(SyncError::LimitExceeded);
        }
        Ok(())
    }
    pub fn to_json(&self) -> Result<String, SyncError> {
        let json = serde_json::to_string(self)?;
        self.within_limit(json.len())?;
        Ok(json)
    }
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SyncMappedOutput {
    pub entity: SyncEntity,
    pub phone_id: SyncRowId,
    pub mac_id: SyncRowId,
    pub slot: u32,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SyncReceipt {
    pub scope: SyncScope,
    pub operation_id: String,
    pub sequence: u64,
    pub entry_digest: String,
    pub outputs: Vec<SyncMappedOutput>,
    /// "Keep computer's": answered for good without applying anything.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub discarded: bool,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SyncKeep {
    Phone,
    Computer,
}
/// What the person decided about one held change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SyncChoice {
    pub operation_id: String,
    pub keep: SyncKeep,
    /// The conflicts the person was shown and chose the phone's version over.
    #[serde(default)]
    pub seen: Vec<String>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SyncConflictRow {
    pub label: String,
    pub phone: String,
    pub computer: String,
    pub money: bool,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SyncConflict {
    pub title: String,
    pub hold: SyncHold,
    pub rows: Vec<SyncConflictRow>,
    pub can_keep_phone: bool,
    /// Changes when what the person would be deciding about changes.
    pub token: String,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", content = "result", rename_all = "snake_case", deny_unknown_fields)]
pub enum SyncItemOutcome {
    Applied(SyncReceipt),
    Held(SyncConflict),
    /// Touches the same item as a held change, so it waits for that decision.
    Waiting {
        on: String,
    },
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SyncBatchItem {
    pub operation_id: String,
    pub sequence: u64,
    pub outcome: SyncItemOutcome,
}
/// A change still on the phone, in words.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SyncUnsent {
    pub title: String,
    pub rows: Vec<SyncConflictRow>,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedSyncChange {
    pub entry: SyncEntry,
    pub outputs: Vec<SyncOutput>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SavedBalanceReview {
    pub account_id: SyncRowId,
    pub integrity: bool,
    pub reasons: Vec<String>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "reason", rename_all = "snake_case", deny_unknown_fields)]
pub enum SyncHold {
    FieldsChanged {
        fields: Vec<String>,
    },
    MissingReference {
        entity: SyncEntity,
        id: SyncRowId,
    },
    DependencyPending {
        operation_id: String,
    },
    OutOfOrder {
        expected_sequence: u64,
    },
    BalanceReview {
        review: SavedBalanceReview,
    },
    LinkedTransaction,
    MoveNeedsReview,
    /// Rows an import would add are on the computer already.
    AlreadyThere {
        count: u32,
    },
    /// The phone's values no longer add up against what the computer has.
    NoLongerFits,
    /// Something else on the computer already has this name.
    NameTaken {
        name: String,
    },
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", content = "result", rename_all = "snake_case", deny_unknown_fields)]
pub enum SyncApplyOutcome {
    Applied(SyncReceipt),
    Held(SyncHold),
}
#[derive(Debug)]
pub enum SyncError {
    Storage(rusqlite::Error),
    InvalidInput(&'static str),
    LimitExceeded,
    UnknownCopy,
    WrongProfile,
    WrongIncarnation,
    IncompatibleVersion,
    OperationReuse,
    PendingChanges,
    NestedExecution,
    UnusableConnection,
    BackupFailed,
    /// The change was refused for a reason worth telling the person, in its own words.
    Refused(String),
    /// Used internally to try a change and undo it.
    DryRun,
    Held(SyncHold),
}
impl fmt::Display for SyncError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if let Self::Refused(message) = self {
            return f.write_str(message);
        }
        f.write_str(match self {
            Self::Storage(_) => "The change could not be saved. Nothing was applied.",
            Self::InvalidInput(_) => "That transaction change is invalid.",
            Self::LimitExceeded => "There are too many changes or this change is too large.",
            Self::UnknownCopy => "This copy is not registered for changes.",
            Self::WrongProfile => "These changes belong to a different profile.",
            Self::WrongIncarnation => "This copy needs review because the computer's profile was restored or replaced.",
            Self::IncompatibleVersion => "Update Vault Spend on both devices before syncing.",
            Self::OperationReuse => "That change identity was already used for different inputs.",
            Self::PendingChanges => "This copy still has changes waiting for the computer.",
            Self::NestedExecution => "A sync entry must own its outer transaction.",
            Self::UnusableConnection => "Close and reopen the profile before trying again.",
            Self::DryRun => "The change was only tried.",
            Self::Refused(_) => "",
            Self::BackupFailed => "A backup couldn't be made first, so nothing was changed.",
            Self::Held(_) => "This change needs review before it can be applied.",
        })
    }
}
impl std::error::Error for SyncError {}
impl From<rusqlite::Error> for SyncError {
    fn from(e: rusqlite::Error) -> Self {
        Self::Storage(e)
    }
}
impl From<serde_json::Error> for SyncError {
    fn from(_: serde_json::Error) -> Self {
        Self::InvalidInput("invalid saved sync data")
    }
}
