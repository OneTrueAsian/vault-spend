use super::*;

#[test]
fn debt_payoff_projection_with_no_debt_resolves_immediately() {
    let store = Store::open_in_memory().unwrap();
    store.get_or_create_account("Checking", AccountType::Checking).unwrap();

    let plan = store
        .debt_payoff_projection("snowball", Decimal::ZERO, &[], "2026-08-20".parse().unwrap())
        .unwrap();

    assert!(plan.per_account.is_empty());
    assert_eq!(plan.total_months, Some(0));
    assert_eq!(plan.total_interest_paid, Decimal::ZERO);
}

#[test]
fn debt_payoff_projection_pays_off_a_zero_interest_loan_using_only_the_minimum() {
    let store = Store::open_in_memory().unwrap();
    let loan = store.get_or_create_account("Car Loan", AccountType::Loan).unwrap();
    store.set_account_starting_balance(loan, "1200.00".parse().unwrap()).unwrap();

    let plan = store
        .debt_payoff_projection(
            "snowball",
            Decimal::ZERO,
            &[(loan, "100.00".parse().unwrap())],
            "2026-08-20".parse().unwrap(),
        )
        .unwrap();

    assert_eq!(plan.per_account.len(), 1);
    assert_eq!(plan.per_account[0].payoff_date, Some("2027-08-20".parse().unwrap()));
    assert_eq!(plan.per_account[0].total_interest_paid, Decimal::ZERO);
    assert_eq!(plan.total_months, Some(12));
}

#[test]
fn debt_payoff_projection_snowball_pays_off_the_smaller_balance_first_and_rolls_its_minimum_forward() {
    let store = Store::open_in_memory().unwrap();
    let small = store.get_or_create_account("Small Debt", AccountType::Loan).unwrap();
    store.set_account_starting_balance(small, "100.00".parse().unwrap()).unwrap();
    let big = store.get_or_create_account("Big Debt", AccountType::Loan).unwrap();
    store.set_account_starting_balance(big, "1000.00".parse().unwrap()).unwrap();

    let plan = store
        .debt_payoff_projection(
            "snowball",
            Decimal::ZERO,
            &[(small, "100.00".parse().unwrap()), (big, "10.00".parse().unwrap())],
            "2026-08-20".parse().unwrap(),
        )
        .unwrap();

    let small_line = plan.per_account.iter().find(|l| l.account_id == small).unwrap();
    assert!(plan.per_account.iter().any(|l| l.account_id == big));

    // Small Debt clears in month 1 (its $100 minimum covers the whole
    // $100 balance in one shot).
    assert_eq!(small_line.payoff_date, Some("2026-09-20".parse().unwrap()));
    // Once freed, Small Debt's $100 minimum rolls into Big Debt on top
    // of its own $10 — $110/month clears $1000 in well under the ~100
    // months a flat $10/month alone would take.
    let big_months = plan.total_months.unwrap();
    assert!(
        big_months < 20,
        "expected the rolled-over minimum to accelerate payoff, got {big_months} months"
    );
}

#[test]
fn debt_payoff_projection_extra_payment_shortens_the_timeline() {
    let store = Store::open_in_memory().unwrap();
    let loan = store.get_or_create_account("Loan", AccountType::Loan).unwrap();
    store.set_account_starting_balance(loan, "5000.00".parse().unwrap()).unwrap();

    let without_extra = store
        .debt_payoff_projection(
            "snowball",
            Decimal::ZERO,
            &[(loan, "100.00".parse().unwrap())],
            "2026-08-20".parse().unwrap(),
        )
        .unwrap()
        .total_months
        .unwrap();
    let with_extra = store
        .debt_payoff_projection(
            "snowball",
            "200.00".parse().unwrap(),
            &[(loan, "100.00".parse().unwrap())],
            "2026-08-20".parse().unwrap(),
        )
        .unwrap()
        .total_months
        .unwrap();

    assert!(with_extra < without_extra);
}

#[test]
fn cash_flow_forecast_stays_flat_with_no_transaction_history() {
    let store = Store::open_in_memory().unwrap();
    let checking = store.get_or_create_account("Checking", AccountType::Checking).unwrap();
    store.set_account_starting_balance(checking, "1000.00".parse().unwrap()).unwrap();

    let points = store.cash_flow_forecast("2026-08-20".parse().unwrap(), 30).unwrap();

    assert_eq!(points.len(), 31);
    assert!(points.iter().all(|p| p.balance == "1000.00".parse().unwrap()));
    assert_eq!(points[0].date, "2026-08-20".parse().unwrap());
    assert_eq!(points[30].date, "2026-09-19".parse().unwrap());
}

#[test]
fn cash_flow_forecast_projects_the_trailing_average_daily_net_forward() {
    let store = Store::open_in_memory().unwrap();
    let checking = store.get_or_create_account("Checking", AccountType::Checking).unwrap();
    store.set_account_starting_balance(checking, "0.00".parse().unwrap()).unwrap();
    // Earliest activity is 14 days before "today" (the shortest history that
    // is extrapolated; clamps the window to 14 days, not the full 90) —
    // balance there is $1000. Two more transactions bring it to $1700 by
    // today: a net gain of $700 over 14 days = $50/day.
    store
        .save_transactions(
            checking,
            &[
                tx("2026-08-06", "Opening balance", "1000.00"),
                tx("2026-08-15", "Paycheck", "400.00"),
                tx("2026-08-20", "Side income", "300.00"),
            ],
        )
        .unwrap();

    let points = store.cash_flow_forecast("2026-08-20".parse().unwrap(), 10).unwrap();

    assert_eq!(points[0].balance, "1700.00".parse().unwrap());
    assert_eq!(points[1].balance, "1750.00".parse().unwrap());
    assert_eq!(points[10].balance, "2200.00".parse().unwrap());
}

#[test]
fn cash_flow_forecast_clamps_the_window_to_available_history_not_a_blind_90_days() {
    // If the $50/day-net test above instead divided by a blind 90 days
    // (rather than the 14 days of history that actually exist), the
    // slope would come out roughly 6x too shallow — this pins the
    // clamping behavior specifically, here with 20 days of history.
    let store = Store::open_in_memory().unwrap();
    let checking = store.get_or_create_account("Checking", AccountType::Checking).unwrap();
    store.set_account_starting_balance(checking, "0.00".parse().unwrap()).unwrap();
    store
        .save_transactions(
            checking,
            &[tx("2026-07-31", "Opening balance", "100.00"), tx("2026-08-20", "Deposit", "50.00")],
        )
        .unwrap();

    let points = store.cash_flow_forecast("2026-08-20".parse().unwrap(), 1).unwrap();

    // 20 days of history, $50 net over that window -> $2.50/day slope.
    assert_eq!(points[0].balance, "150.00".parse().unwrap());
    assert_eq!(points[1].balance, "152.50".parse().unwrap());
}

#[test]
fn cash_flow_forecast_with_zero_days_returns_just_todays_balance() {
    let store = Store::open_in_memory().unwrap();
    let checking = store.get_or_create_account("Checking", AccountType::Checking).unwrap();
    store.set_account_starting_balance(checking, "1000.00".parse().unwrap()).unwrap();

    let points = store.cash_flow_forecast("2026-08-20".parse().unwrap(), 0).unwrap();

    assert_eq!(points.len(), 1);
    assert_eq!(points[0].balance, "1000.00".parse().unwrap());
}

#[test]
fn cash_flow_forecast_only_starts_from_cash_group_accounts() {
    let store = Store::open_in_memory().unwrap();
    let checking = store.get_or_create_account("Checking", AccountType::Checking).unwrap();
    store.set_account_starting_balance(checking, "1000.00".parse().unwrap()).unwrap();
    let brokerage = store.get_or_create_account("Brokerage", AccountType::Investment).unwrap();
    store.set_account_starting_balance(brokerage, "5000.00".parse().unwrap()).unwrap();

    let points = store.cash_flow_forecast("2026-08-20".parse().unwrap(), 5).unwrap();

    assert_eq!(points[0].balance, "1000.00".parse().unwrap(), "investment balance must not count");
}

#[test]
fn average_monthly_spend_is_zero_with_no_transaction_history() {
    let store = Store::open_in_memory().unwrap();

    let avg = store.average_monthly_spend("2026-08-20".parse().unwrap()).unwrap();

    assert_eq!(avg, Decimal::ZERO);
}

#[test]
fn average_monthly_spend_divides_trailing_window_spend_by_months_in_that_window() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    // 30 days of history, $900 spent, $500 deposited — spend only,
    // income must not offset it.
    store
        .save_transactions(
            account,
            &[tx("2026-07-21", "Rent", "-900.00"), tx("2026-07-25", "Payroll Deposit", "500.00")],
        )
        .unwrap();

    let avg = store.average_monthly_spend("2026-08-20".parse().unwrap()).unwrap();

    // Window clamps to the 30 days of actual history (earliest tx to
    // today), not the full 90-day cap — 900 spent / (30/30) months.
    assert_eq!(avg, "900.00".parse().unwrap());
}

#[test]
fn average_monthly_spend_clamps_the_window_to_available_history_not_a_blind_90_days() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    // Only 20 days of history — the window must clamp to that, not
    // divide by a full 90/30 = 3 months' worth.
    store.save_transactions(account, &[tx("2026-07-31", "Rent", "-600.00")]).unwrap();

    let avg = store.average_monthly_spend("2026-08-20".parse().unwrap()).unwrap();

    // 600 spent over a 20-day window == 2/3 month -> 900/month average.
    assert_eq!(avg, "900.00".parse().unwrap());
}

#[test]
fn average_monthly_spend_excludes_transfers() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    store
        .save_transactions(
            account,
            &[
                tx("2026-07-21", "Rent", "-900.00"),
                Transaction {
                    category: Some("Transfer".to_string()),
                    ..tx("2026-07-25", "To Savings", "-2000.00")
                },
            ],
        )
        .unwrap();

    let avg = store.average_monthly_spend("2026-08-20".parse().unwrap()).unwrap();

    assert_eq!(avg, "900.00".parse().unwrap(), "a $2,000 move to savings is not $2,000 of spending");
}

#[test]
fn bill_aware_forecast_falls_back_to_the_trend_forecast_when_there_are_no_recurring_items() {
    let store = Store::open_in_memory().unwrap();
    let account = checking_with_balance(&store, "1000.00");
    store
        .save_transactions(account, &[tx("2026-08-25", "Payroll Deposit", "600.00")])
        .unwrap();

    let forecast = store.bill_aware_forecast(forecast_today(), 30).unwrap();

    assert!(!forecast.uses_recurring);
    assert!(forecast.events.is_empty());
    assert_eq!(forecast.points, store.cash_flow_forecast(forecast_today(), 30).unwrap());
}

#[test]
fn a_recurring_bill_lands_on_its_due_date_and_not_before() {
    let store = Store::open_in_memory().unwrap();
    let account = checking_with_balance(&store, "3000.00");
    store
        .create_recurring(
            "Union Realty",
            Some("Rent"),
            "-1000.00".parse().unwrap(),
            "monthly",
            "2026-09-28".parse().unwrap(),
            Some(account),
        )
        .unwrap();

    let forecast = store.bill_aware_forecast(forecast_today(), 30).unwrap();

    assert!(forecast.uses_recurring);
    assert_eq!(forecast.start_balance, "3000.00".parse().unwrap());
    assert_eq!(balance_on(&forecast, "2026-09-18"), "3000.00".parse().unwrap());
    assert_eq!(balance_on(&forecast, "2026-09-27"), "3000.00".parse().unwrap());
    assert_eq!(balance_on(&forecast, "2026-09-28"), "2000.00".parse().unwrap());
    assert_eq!(
        balance_on(&forecast, "2026-10-18"),
        "2000.00".parse().unwrap(),
        "next month's rent is past the 30-day horizon"
    );
    assert_eq!(forecast.points.len(), 31, "today plus one point per day");
    assert_eq!(
        forecast.events,
        vec![ForecastEvent {
            date: "2026-09-28".parse().unwrap(),
            label: "Union Realty".to_string(),
            amount: "-1000.00".parse().unwrap()
        }]
    );
}

#[test]
fn the_forecast_skips_a_bill_due_today_that_has_already_posted() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    netflix_with(&store, account, "-15.49", &[("2026-08-03", "-15.49"), ("2026-09-03", "-15.49")]);

    let forecast = store.bill_aware_forecast(day("2026-09-03"), 10).unwrap();

    assert!(
        !forecast.events.iter().any(|e| e.label == "Netflix" && e.date == day("2026-09-03")),
        "a charge that already hit the account must not be counted again: {:?}",
        forecast.events
    );
}

#[test]
fn the_forecast_still_counts_a_bill_due_today_that_has_not_posted() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    netflix_with(&store, account, "-15.49", &[("2026-08-03", "-15.49")]);

    let forecast = store.bill_aware_forecast(day("2026-09-03"), 10).unwrap();

    assert!(forecast.events.iter().any(|e| e.label == "Netflix" && e.date == day("2026-09-03")));
}

// QA-FUNC-003 (owner-approved 27 Oct 2026): everyday spending is only extrapolated from at least 14 days
// of history. With less, the everyday baseline is 0 and the page says so.
const TODAY: &str = "2026-08-20";

#[test]
fn the_reported_one_day_case_no_longer_projects_a_huge_overdraft() {
    // Cash 1,000; one 45.00 purchase today; a 35.00 bill due 15 Nov; 90 days ahead.
    let store = Store::open_in_memory().unwrap();
    let account = checking_with_balance(&store, "1000.00");
    store.save_transactions(account, &[tx(TODAY, "Only Purchase", "-45.00")]).unwrap();
    store
        .create_recurring("Phone Bill", None, "-35.00".parse().unwrap(), "monthly", day("2026-11-15"), Some(account))
        .unwrap();

    let forecast = store.bill_aware_forecast(day(TODAY), 90).unwrap();

    assert!(forecast.uses_recurring);
    assert!(!forecast.enough_history);
    assert_eq!(forecast.daily_baseline, Decimal::ZERO);
    assert_eq!(forecast.start_balance, "955.00".parse().unwrap());
    let lowest = forecast.points.iter().map(|p| p.balance).min().unwrap();
    assert_eq!(lowest, "920.00".parse().unwrap(), "955.00 less the 35.00 bill, nothing else");
}

#[test]
fn thirteen_days_of_history_leave_the_everyday_baseline_out_and_fourteen_include_it() {
    for (earliest, expected_baseline, enough) in [("2026-08-07", "0", false), ("2026-08-06", "-20", true)] {
        let store = Store::open_in_memory().unwrap();
        let account = checking_with_balance(&store, "5000.00");
        store.save_transactions(account, &[tx(earliest, "Grocery Run", "-280.00")]).unwrap();
        store
            .create_recurring("Netflix", None, "-15.00".parse().unwrap(), "monthly", day("2026-12-01"), Some(account))
            .unwrap();

        let forecast = store.bill_aware_forecast(day(TODAY), 10).unwrap();

        assert_eq!(forecast.enough_history, enough, "history from {earliest}");
        assert_eq!(
            forecast.daily_baseline,
            expected_baseline.parse::<Decimal>().unwrap(),
            "history from {earliest}"
        );
    }
}

#[test]
fn history_is_counted_from_the_earliest_transaction_on_any_account() {
    let store = Store::open_in_memory().unwrap();
    let checking = checking_with_balance(&store, "5000.00");
    let other = store.get_or_create_account("Old Savings", AccountType::Savings).unwrap();
    store.save_transactions(other, &[tx("2026-07-01", "Interest", "1.00")]).unwrap();
    store.save_transactions(checking, &[tx("2026-08-18", "Cafe", "-10.00")]).unwrap();
    store
        .create_recurring("Netflix", None, "-15.00".parse().unwrap(), "monthly", day("2026-12-01"), Some(checking))
        .unwrap();

    let forecast = store.bill_aware_forecast(day(TODAY), 10).unwrap();

    assert!(forecast.enough_history, "50 days since the first transaction anywhere");
}

#[test]
fn no_transactions_at_all_is_not_enough_history() {
    let store = Store::open_in_memory().unwrap();
    checking_with_balance(&store, "1000.00");

    let forecast = store.bill_aware_forecast(day(TODAY), 10).unwrap();

    assert!(!forecast.enough_history);
    assert_eq!(forecast.daily_baseline, Decimal::ZERO);
}

#[test]
fn a_transaction_dated_in_the_future_does_not_count_as_history() {
    let store = Store::open_in_memory().unwrap();
    let account = checking_with_balance(&store, "1000.00");
    store.save_transactions(account, &[tx("2026-09-30", "Dated ahead", "-500.00")]).unwrap();

    let forecast = store.bill_aware_forecast(day(TODAY), 10).unwrap();

    assert!(!forecast.enough_history);
}

#[test]
fn the_trend_forecast_stays_flat_below_fourteen_days_and_slopes_from_fourteen() {
    for (earliest, slope) in [("2026-08-07", "0"), ("2026-08-06", "-20")] {
        let store = Store::open_in_memory().unwrap();
        let account = checking_with_balance(&store, "5000.00");
        // Balance moves only after the window's first day, so an opening row sets the start.
        store
            .save_transactions(account, &[tx(earliest, "Opening", "100.00"), tx("2026-08-19", "Grocery Run", "-280.00")])
            .unwrap();

        let points = store.cash_flow_forecast(day(TODAY), 2).unwrap();

        let step = points[1].balance - points[0].balance;
        assert_eq!(step, slope.parse::<Decimal>().unwrap(), "history from {earliest}");
    }
}

#[test]
fn the_runway_spending_average_needs_fourteen_days_too() {
    for (earliest, expected) in [("2026-08-07", "0"), ("2026-08-06", "600")] {
        let store = Store::open_in_memory().unwrap();
        let account = test_account(&store);
        store.save_transactions(account, &[tx(earliest, "Rent", "-280.00")]).unwrap();

        let avg = store.average_monthly_spend(day(TODAY)).unwrap();

        assert_eq!(avg, expected.parse::<Decimal>().unwrap(), "history from {earliest}");
    }
}

#[test]
fn the_ninety_day_cap_and_thirty_day_history_behave_as_before() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    store
        .save_transactions(account, &[tx("2026-01-01", "Old", "-9000.00"), tx("2026-07-21", "Rent", "-900.00")])
        .unwrap();

    // The 90-day window starts 2026-05-22, so the January row is outside it: 900 over 90 days = 300 a month.
    assert_eq!(store.average_monthly_spend(day(TODAY)).unwrap(), "300.00".parse::<Decimal>().unwrap());
}

// VS-45 (owner decision 22 Nov 2026): the forecast reaches 12 months, but everyday spending is only guessed for the
// first 90 days. After that only Recurring bills and paychecks move the line.
#[test]
fn a_twelve_month_forecast_stops_the_everyday_estimate_after_ninety_days_and_still_lands_a_yearly_bill() {
    let store = Store::open_in_memory().unwrap();
    let account = checking_with_balance(&store, "5000.00");
    // 280 out over the 14 days of history = 20 a day of everyday spending.
    store.save_transactions(account, &[tx("2026-08-06", "Grocery Run", "-280.00")]).unwrap();
    store
        .create_recurring(
            "Car Insurance",
            None,
            "-1200.00".parse().unwrap(),
            "annual",
            day("2027-06-15"),
            Some(account),
        )
        .unwrap();

    let forecast = store.bill_aware_forecast(day(TODAY), 365).unwrap();

    assert_eq!(forecast.daily_baseline, "-20".parse::<Decimal>().unwrap());
    assert_eq!(forecast.points.len(), 366, "today plus one point per day");
    assert_eq!(
        forecast.points[90].balance,
        "2920.00".parse::<Decimal>().unwrap(),
        "4720 less 90 days at 20"
    );
    assert_eq!(forecast.points[91].balance, forecast.points[90].balance, "no everyday guess after day 90");
    assert_eq!(balance_on(&forecast, "2027-06-14"), "2920.00".parse::<Decimal>().unwrap());
    assert_eq!(
        balance_on(&forecast, "2027-06-15"),
        "1720.00".parse::<Decimal>().unwrap(),
        "the yearly bill lands on its date"
    );
    assert_eq!(forecast.points[365].date, day("2027-08-20"));
    assert_eq!(forecast.points[365].balance, "1720.00".parse::<Decimal>().unwrap());
}

#[test]
fn the_trend_forecast_also_stops_after_ninety_days() {
    let store = Store::open_in_memory().unwrap();
    let account = checking_with_balance(&store, "5000.00");
    store
        .save_transactions(
            account,
            &[tx("2026-08-06", "Opening", "100.00"), tx("2026-08-19", "Grocery Run", "-280.00")],
        )
        .unwrap();

    let points = store.cash_flow_forecast(day(TODAY), 365).unwrap();

    assert_eq!(points.len(), 366);
    assert_eq!(
        points[90].balance - points[0].balance,
        "-1800".parse::<Decimal>().unwrap(),
        "20 a day for 90 days"
    );
    assert_eq!(points[365].balance, points[90].balance, "flat after day 90");
}

#[test]
fn a_ninety_day_forecast_is_unchanged() {
    let store = Store::open_in_memory().unwrap();
    let account = checking_with_balance(&store, "5000.00");
    store.save_transactions(account, &[tx("2026-08-06", "Grocery Run", "-280.00")]).unwrap();
    store
        .create_recurring("Netflix", None, "-15.00".parse().unwrap(), "monthly", day("2026-12-01"), Some(account))
        .unwrap();

    let forecast = store.bill_aware_forecast(day(TODAY), 90).unwrap();

    // 4720 less 90 days at 20; the first Netflix charge (1 Dec) is day 103, past the window.
    assert_eq!(forecast.points[90].balance, "2920.00".parse::<Decimal>().unwrap());
}

#[test]
fn a_twelve_month_forecast_places_every_occurrence_of_many_recurring_items() {
    let store = Store::open_in_memory().unwrap();
    let account = checking_with_balance(&store, "100000.00");
    for i in 0..200 {
        let cadence = ["weekly", "biweekly", "monthly", "annual"][i % 4];
        store
            .create_recurring(
                &format!("Bill {i}"),
                None,
                "-1.00".parse().unwrap(),
                cadence,
                day("2026-08-21"),
                Some(account),
            )
            .unwrap();
    }

    let started = std::time::Instant::now();
    let forecast = store.bill_aware_forecast(day(TODAY), 365).unwrap();
    eprintln!("200 recurring items over 365 days: {:?}", started.elapsed());

    // From 21 Aug 2026 to 20 Aug 2027 (364 days later): 53 weekly, 27 biweekly, 12 monthly and 1 annual occurrence, 50 items each.
    assert_eq!(forecast.events.len(), 50 * (53 + 27 + 12 + 1));
    assert_eq!(
        forecast.points[365].balance,
        "100000.00".parse::<Decimal>().unwrap() - Decimal::from(50 * (53 + 27 + 12 + 1))
    );
}
