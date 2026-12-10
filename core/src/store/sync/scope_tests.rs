//! Permanent coverage for every transaction owner found during stage 0.
use super::super::*;
fn today() -> NaiveDate {
    "2026-12-09".parse().unwrap()
}
fn now() -> chrono::NaiveDateTime {
    today().and_hms_opt(12, 0, 0).unwrap()
}
fn fixture() -> Store {
    let s = super::tests::fixture();
    s.get_or_create_account("Car Loan", crate::models::AccountType::Loan).unwrap();
    s.get_or_create_account("Brokerage", crate::models::AccountType::Investment).unwrap();
    s
}
fn account(s: &Store, name: &str) -> i64 {
    s.find_account_by_name(name).unwrap().unwrap()
}
fn row(_s: &Store) -> crate::models::Transaction {
    crate::models::Transaction {
        date: today(),
        description: "Practice purchase".into(),
        amount: Decimal::from(-50),
        category: Some("Groceries".into()),
    }
}
use super::tests::dump;
#[test]
fn nested_create_and_receipt_roll_back_together() {
    let s = fixture();
    let before = dump(&s);
    let a = account(&s, "Practice Checking");
    let t = row(&s);
    s.conn.execute_batch("BEGIN IMMEDIATE").unwrap();
    s.create_transaction(a, &t, Some("Practice only"))
        .expect("real core create must join the outer transaction");
    s.conn
        .execute_batch("CREATE TABLE proof_receipt(id TEXT PRIMARY KEY); INSERT INTO proof_receipt VALUES ('one'); ROLLBACK")
        .unwrap();
    assert_eq!(dump(&s), before);
}
fn fresh_tx(s: &Store, amount: i64) -> i64 {
    let mut t = row(s);
    t.amount = Decimal::from(amount);
    s.create_transaction(account(s, "Practice Checking"), &t, None).unwrap()
}
fn outer_rollback(s: &Store, f: impl FnOnce()) {
    let before = dump(s);
    s.conn.execute_batch("BEGIN IMMEDIATE").unwrap();
    f();
    assert!(!s.conn.is_autocommit(), "inner success committed the parent");
    assert_ne!(dump(s), before, "operation did not exercise a write");
    s.conn.execute_batch("ROLLBACK").unwrap();
    assert_eq!(dump(s), before);
}
#[test]
fn nested_amount_with_splits() {
    let s = fixture();
    let id = fresh_tx(&s, -50);
    s.set_transaction_splits(id, &[("Groceries".into(), Decimal::from(-50), None)]).unwrap();
    outer_rollback(&s, || {
        s.update_transaction_amount(id, Decimal::from(-60)).unwrap();
    });
}
#[test]
fn nested_debt_payment() {
    let s = fixture();
    let id = fresh_tx(&s, -50);
    let debt = account(&s, "Car Loan");
    outer_rollback(&s, || s.apply_debt_payment(id, debt, Decimal::from(25), today()).unwrap());
}
fn pair(s: &Store) -> (i64, i64) {
    let out = fresh_tx(s, -50);
    let mut t = row(s);
    t.amount = Decimal::from(50);
    let into = s.create_transaction(account(s, "Emergency Savings"), &t, None).unwrap();
    (out, into)
}
#[test]
fn nested_dismiss_transfers() {
    let s = fixture();
    let p = pair(&s);
    outer_rollback(&s, || {
        assert_eq!(s.dismiss_transfer_candidates(&[p]).unwrap().len(), 1);
    });
}
#[test]
fn nested_restore_transfers() {
    let s = fixture();
    let p = pair(&s);
    s.dismiss_transfer_candidates(&[p]).unwrap();
    outer_rollback(&s, || s.restore_transfer_candidates(&[p]).unwrap());
}
#[test]
fn nested_flip_signs() {
    let s = fixture();
    let id = fresh_tx(&s, -50);
    outer_rollback(&s, || {
        s.flip_transaction_signs(&[id]).unwrap();
    });
}
#[test]
fn nested_finish_reconciliation() {
    let s = fixture();
    let id = fresh_tx(&s, -50);
    let a = account(&s, "Practice Checking");
    s.set_transactions_cleared(&[id], true).unwrap();
    let status = s.reconcile_status(a, today(), Some(Decimal::ZERO), Decimal::ZERO).unwrap();
    let req = FinishReconciliation {
        account_id: a,
        period_start: None,
        statement_date: today(),
        statement_start: Some(Decimal::ZERO),
        statement_end: status.starting_point.unwrap() + status.ticked_change,
        source: ReconcileSource::Manual,
    };
    outer_rollback(&s, || {
        assert!(s.finish_reconciliation(&req, now()).unwrap().is_some());
    });
}
#[test]
fn nested_finish_statement() {
    let s = fixture();
    let a = account(&s, "Practice Checking");
    let id = fresh_tx(&s, -50);
    let f = StatementFinish {
        account_id: a,
        period: crate::statement::Period {
            start: today(),
            end: today(),
        },
        statement_start: Some(Decimal::from(100)),
        statement_end: Some(Decimal::from(50)),
        ending_value: None,
        source: ReconcileSource::StatementPdf,
        matched: vec![id],
        add: vec![],
        add_principal: vec![],
        matched_principal: vec![],
        holdings: vec![],
        statement_shares: None,
        layout: None,
    };
    outer_rollback(&s, || {
        s.finish_statement_reconciliation(&f, now()).unwrap();
    });
}
#[test]
fn nested_import_holdings() {
    let s = fixture();
    let a = account(&s, "Brokerage");
    let symbol = "PRACTICE".to_string();
    let input = crate::holding_import::HoldingInput {
        symbol,
        name: "Practice fund".into(),
        shares: "1".into(),
        price: "10".into(),
        cost_basis: "10".into(),
        asset_class: None,
    };
    outer_rollback(&s, || {
        s.import_holdings(a, &[input], today()).unwrap();
    });
}
#[test]
fn nested_investment_plan() {
    let s = fixture();
    let a = account(&s, "Brokerage");
    outer_rollback(&s, || {
        s.set_investment_plan_with_inflation(a, &InvestmentPlan::default(), Some(Decimal::from(4)), today())
            .unwrap()
    });
}
#[test]
fn nested_comparison_setup() {
    let s = fixture();
    let version = s.get_comparison_setup().unwrap().revision;
    outer_rollback(&s, || {
        s.save_comparison_setup(version, &crate::comparisons::setup::ComparisonSetup::empty(), today())
            .unwrap();
    });
}
fn batch(s: &Store) -> ImportBatch {
    let mut t = row(s);
    t.amount = Decimal::from(-50);
    ImportBatch {
        rows: vec![ImportBatchRow {
            account: ImportAccount::Existing(account(s, "Practice Checking")),
            transaction: t,
            tags: vec!["practice".into()],
            notes: Some("Practice only".into()),
            category: RowCategory::LeaveUncategorized,
        }],
        ..Default::default()
    }
}
#[test]
fn nested_import_batch() {
    let s = fixture();
    let b = batch(&s);
    outer_rollback(&s, || {
        s.commit_import_batch(&b).unwrap();
    });
}
#[test]
fn nested_staged_import() {
    use super::super::folder_imports::{FolderImportMappingInput, StageInput, StageOutcome};
    let s = fixture();
    let a = account(&s, "Practice Checking");
    let mapping = s
        .save_folder_import_mapping(&FolderImportMappingInput {
            id: None,
            account_id: a,
            stem: "Stage Zero".into(),
            extensions: vec!["csv".into()],
            invert_amounts: false,
            initial_cutoff: None,
        })
        .unwrap();
    let StageOutcome::Queued(id) = s
        .stage_folder_import(&StageInput {
            mapping_id: mapping,
            account_id: a,
            file_name: "Stage Zero.csv",
            digest: "stage0-practice",
            content: b"practice",
            export_start: today(),
            export_end: today(),
            now: "2026-12-09T12:00:00",
        })
        .unwrap()
    else {
        panic!("not queued")
    };
    let version = s.folder_import_batch(id).unwrap().unwrap().row_version;
    let b = batch(&s);
    outer_rollback(&s, || {
        s.commit_staged_import(&b, id, version, "2026-12-09T12:00:00").unwrap();
    });
}
#[test]
fn nested_account_move() {
    let s = fixture();
    let id = fresh_tx(&s, -50);
    let dest = account(&s, "Emergency Savings");
    let p = s.preview_account_move(&[id], dest, today()).unwrap();
    assert!(p.can_commit);
    outer_rollback(&s, || {
        assert!(matches!(
            s.move_transactions_to_account(&[id], dest, &p.token, today()).unwrap(),
            MoveOutcome::Moved(_)
        ));
    });
}
