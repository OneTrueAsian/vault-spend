import { describe, expect, it } from "vitest";
import { spendingByTag } from "./tagBreakdown";
import type { Transaction } from "../../shared/lib/types";

function tx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 1, transfer_counterpart_id: null, date: "2026-10-05", description: "Test", amount: "-10.00", category: "Dining Out",
    category_source: "user", confidence: null, account_id: 1, account_name: "Everyday", applied_to_debt: null, principal_amount: null,
    split_count: 0, tags: [], member_id: null, member_name: null, notes: null, excluded_from_budget: false,
    ...overrides,
  };
}

const range = { from: { year: 2026, month: 10 }, to: { year: 2026, month: 11 } };

// Characterization tests: these pin what the Reports page did before the rule was extracted (VS-118 ruling R-C).
describe("spendingByTag (the Reports page's rules, unchanged)", () => {
  it("adds up outflows per tag and sorts the biggest first", () => {
    const rows = spendingByTag([
      tx({ id: 1, amount: "-10.00", tags: ["trip"] }),
      tx({ id: 2, amount: "-25.50", tags: ["work"] }),
      tx({ id: 3, amount: "-5.00", tags: ["trip"] }),
    ], range);
    expect(rows).toEqual([{ tag: "work", amount: 25.5 }, { tag: "trip", amount: 15 }]);
  });

  it("counts a transaction with two tags in full under each tag", () => {
    const rows = spendingByTag([tx({ amount: "-40.00", tags: ["trip", "work"] })], range);
    expect(rows).toEqual([{ tag: "trip", amount: 40 }, { tag: "work", amount: 40 }]);
  });

  it("counts a transfer's outflow too (the page does not exclude transfers here)", () => {
    const rows = spendingByTag([tx({ amount: "-300.00", category: "Transfer", transfer_counterpart_id: 9, tags: ["move"] })], range);
    expect(rows).toEqual([{ tag: "move", amount: 300 }]);
  });

  it("ignores money in (zero or positive), untagged transactions and months outside the range", () => {
    const rows = spendingByTag([
      tx({ id: 1, amount: "50.00", tags: ["refund"] }),
      tx({ id: 2, amount: "0.00", tags: ["zero"] }),
      tx({ id: 3, amount: "-9.00", tags: [] }),
      tx({ id: 4, amount: "-9.00", date: "2026-09-30", tags: ["old"] }),
      tx({ id: 5, amount: "-9.00", date: "2026-12-01", tags: ["future"] }),
      tx({ id: 6, amount: "-7.00", date: "2026-11-30", tags: ["edge"] }),
    ], range);
    expect(rows).toEqual([{ tag: "edge", amount: 7 }]);
  });

  it("is empty when no tag was used", () => {
    expect(spendingByTag([tx()], range)).toEqual([]);
  });
});
