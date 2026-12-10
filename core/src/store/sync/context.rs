use super::*;

struct StrictContext<'a> {
    store: &'a Store,
    previous: bool,
    previous_review: Option<SavedBalanceReview>,
}
impl Drop for StrictContext<'_> {
    fn drop(&mut self) {
        self.store.strict_saved_balance_effects.set(self.previous);
        *self.store.saved_balance_review.borrow_mut() = self.previous_review.take();
        *self.store.anomaly_cache.borrow_mut() = None;
    }
}
impl Store {
    pub(super) fn sync_unit<T>(&self, work: impl FnOnce() -> Result<T, SyncError>) -> Result<T, SyncError> {
        if self.failed_write_cleanup.get() {
            return Err(SyncError::UnusableConnection);
        }
        if !self.conn.is_autocommit() {
            return Err(SyncError::NestedExecution);
        }
        let readonly: bool = self.conn.query_row("PRAGMA query_only", [], |r| r.get(0))?;
        if readonly || self.view_only_since()?.is_some() {
            return Err(SyncError::InvalidInput("view-only copy"));
        }
        let _context = StrictContext {
            store: self,
            previous: self.strict_saved_balance_effects.replace(true),
            previous_review: self.saved_balance_review.replace(None),
        };
        let scope = self.write_scope()?;
        let mut result = work();
        if let Some(review) = self.saved_balance_review.borrow_mut().take() {
            result = Err(SyncError::Held(SyncHold::BalanceReview { review }));
        }
        if self.failed_write_cleanup.get() {
            result = Err(SyncError::UnusableConnection)
        }
        match result {
            Ok(value) => {
                scope.commit()?;
                if self.failed_write_cleanup.get() {
                    return Err(SyncError::UnusableConnection);
                }
                Ok(value)
            }
            Err(error) => {
                if scope.rollback().is_err() {
                    self.failed_write_cleanup.set(true);
                    return Err(SyncError::UnusableConnection);
                }
                Err(error)
            }
        }
    }
}
