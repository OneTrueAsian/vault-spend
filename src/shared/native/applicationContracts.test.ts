import { describe, expect, it } from "vitest";
import { bannerErrors, financialMutations, validateApplicationResult } from "./applicationContracts";
describe("legacy application read boundaries", () => {
  it("refuses numeric money, missing nulls and incomplete protection metadata", () => {
    expect(() =>
      validateApplicationResult("list_assets", [
        {
          id: 1,
          name: "Fixture",
          asset_type: "other",
          value: 12,
          valued_on: "2026-10-01",
          notes: null,
          member_id: null,
          member_name: null,
        },
      ]),
    ).toThrow();
    expect(() =>
      validateApplicationResult("list_profiles", [{ id: "fixture", name: "Fixture", is_active: true, icon_key: null }]),
    ).toThrow();
    expect(() => validateApplicationResult("recurring_totals", { monthly_expense: "0" })).toThrow();
  });
  it("accepts genuine empty lists and keeps exact asset money", () => {
    expect(validateApplicationResult("list_holdings", [])).toEqual([]);
    const rows = [
      {
        id: 1,
        name: "Fixture",
        asset_type: "other",
        value: "9007199254740992.01",
        valued_on: "2026-10-01",
        notes: null,
        member_id: null,
        member_name: null,
      },
    ];
    expect(validateApplicationResult("list_assets", rows)).toBe(rows);
  });
  it("requires the Exclude from budget switch in app settings", () => {
  const settings = { apply_to_debt_enabled: true, split_purchases_enabled: true, envelope_caps_enabled: true, rollover_enabled: true, auto_link_transfers: false, safe_to_spend_enabled: false, budget_exclusion_enabled: false };
  expect(validateApplicationResult("get_app_settings", settings)).toBe(settings);
  const { budget_exclusion_enabled: _missing, ...incomplete } = settings;
  void _missing;
  expect(() => validateApplicationResult("get_app_settings", incomplete)).toThrow();
});
  it("invalidates financial settings/budget/asset mutations but not backup bookkeeping", () => {
    for (const command of ["set_budget", "update_asset_value", "refresh_live_prices", "create_recurring"])
      expect(financialMutations.has(command)).toBe(true);
    for (const command of ["create_backup_now", "set_profile_icon", "get_app_settings"])
      expect(financialMutations.has(command)).toBe(false);
  });
});
describe("Money put in read boundaries (VS-120)", () => {
  const row = {
    account_id: 1,
    months: [{ month: "2026-11", money_in: "100.00", money_out: "0" }],
    total_in: "100.00",
    total_out: "250.00",
    net: "-150.00",
    first_deposit: "2026-11-02",
    deposit_count: 1,
    plan: { monthly_contribution: null, annual_return_pct: "7", withdraw_month: "2040-06", withdraw_years: null },
  };
  it("accepts what the backend sends", () => {
    for (const rows of [[], [row], [{ ...row, months: [], first_deposit: null, plan: { ...row.plan, monthly_contribution: "50", withdraw_month: null, withdraw_years: 20 } }]])
      expect(validateApplicationResult("list_investment_accumulation", rows)).toBe(rows);
    expect(validateApplicationResult("get_inflation_pct", "3")).toBe("3");
  });
  it("refuses null, numeric money and a missing plan", () => {
    for (const rows of [null, [{ ...row, net: 5 }], [{ ...row, plan: undefined }]])
      expect(() => validateApplicationResult("list_investment_accumulation", rows)).toThrow();
    for (const value of [null, 3]) expect(() => validateApplicationResult("get_inflation_pct", value)).toThrow();
  });
  it("keeps a failed card read out of the page's error banner", () => {
    const errors = { list_investment_accumulation: 1, get_inflation_pct: 2, list_assets: 3 };
    expect(bannerErrors(errors)).toEqual([3]);
  });
});
