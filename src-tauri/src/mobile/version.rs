//! A short marker that changes when a profile's data does, so a phone only downloads a copy when there
//! is something new to get.
use crate::mobile::devices::{hash, random};
use budget_core::store::Store;
use std::sync::atomic::{AtomicU64, Ordering};

pub struct Versions {
    /// Different for each run of the app: the counters below start again when it does.
    run: String,
    /// Writes made to keep track of phone copies. They aren't changes to the data.
    ignored: AtomicU64,
}

/// The marker a phone is given. Being allowed to make changes is part of it: the copy the phone has
/// then has to be replaced by one it can edit, though the data is the same.
pub fn for_phone(data: &str, may_write: bool) -> String {
    hash(&format!("{data}:{may_write}"))
}

impl Versions {
    pub fn new() -> Self {
        Self {
            run: random().unwrap_or_default(),
            ignored: AtomicU64::new(0),
        }
    }

    /// `generation` and `revision` change when another profile or file is opened.
    pub fn mark(&self, store: &Store, generation: u64, revision: u64) -> Option<String> {
        let (own, other) = store.read_revision().ok()?;
        let own = own.wrapping_sub(self.ignored.load(Ordering::SeqCst));
        Some(hash(&format!("{}:{generation}:{revision}:{own}:{other}", self.run)))
    }

    /// Where the store's count of writes stands, to hand to `ignore_since`.
    pub fn count(&self, store: &Store) -> u64 {
        store.read_revision().map_or(0, |(own, _)| own)
    }

    /// Leaves everything written since `before` out of the marker.
    pub fn ignore_since(&self, store: &Store, before: u64) {
        self.ignored.fetch_add(self.count(store).wrapping_sub(before), Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mobile::sync::{self, tests::Pair};

    /// Issues a copy the way the computer does when a phone asks for one.
    fn issue(versions: &Versions, pair: &Pair) {
        let before = versions.count(&pair.mac);
        let identity = sync::issue(&pair.mac, &pair.admission, &pair.sender(), None).unwrap();
        crate::mobile::copy::build(&pair.mac, "Home", &pair.db, Some(identity)).unwrap();
        versions.ignore_since(&pair.mac, before);
    }

    #[test]
    fn handing_a_phone_a_copy_does_not_change_the_marker_but_a_new_transaction_does() {
        let pair = Pair::new("version-copy");
        let versions = Versions::new();
        let first = versions.mark(&pair.mac, 1, 1).unwrap();
        issue(&versions, &pair);
        issue(&versions, &pair);
        assert_eq!(versions.mark(&pair.mac, 1, 1).unwrap(), first, "or every phone would download for ever");

        let account = pair.mac.find_account_by_name("Practice Checking").unwrap().unwrap();
        let tx = budget_core::models::Transaction {
            date: "2026-12-09".parse().unwrap(),
            description: "Bakery".into(),
            amount: "-3.00".parse().unwrap(),
            category: None,
        };
        pair.mac.create_transaction(account, &tx, None).unwrap();
        assert_ne!(versions.mark(&pair.mac, 1, 1).unwrap(), first);
    }

    #[test]
    fn allowing_changes_from_a_phone_gives_it_another_marker() {
        assert_ne!(for_phone("data", true), for_phone("data", false));
    }

    #[test]
    fn another_profile_session_or_run_of_the_app_has_another_marker() {
        let pair = Pair::new("version-session");
        let versions = Versions::new();
        let first = versions.mark(&pair.mac, 1, 1).unwrap();
        assert_ne!(versions.mark(&pair.mac, 2, 1).unwrap(), first);
        assert_ne!(versions.mark(&pair.mac, 1, 2).unwrap(), first);
        assert_ne!(Versions::new().mark(&pair.mac, 1, 1).unwrap(), first);
    }
}
