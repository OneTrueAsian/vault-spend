import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { daysLeft, linkedLabel } from "./goalFigures";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 15, 12));
});

afterEach(() => vi.useRealTimers());

describe("daysLeft", () => {
  it("counts whole days to the target date, never below zero", () => {
    expect(daysLeft("2027-03-15")).toBe(120);
    expect(daysLeft("2026-11-15")).toBe(0);
    expect(daysLeft("2026-11-01")).toBe(0);
  });
});

describe("linkedLabel", () => {
  const none = { account_name: null, member_name: null, tracks_account: false };

  it("words the linked account and person as the Goals page does", () => {
    expect(linkedLabel({ ...none, account_name: "Savings" })).toBe("Savings");
    expect(linkedLabel({ ...none, account_name: "Savings", tracks_account: true })).toBe("Follows the Savings balance");
    expect(linkedLabel({ ...none, member_name: "Sam" })).toBe("Sam");
    expect(linkedLabel({ account_name: "Savings", member_name: "Sam", tracks_account: true })).toBe("Follows the Savings balance · Sam");
  });

  it("is null with neither", () => {
    expect(linkedLabel(none)).toBeNull();
    expect(linkedLabel({ ...none, tracks_account: true })).toBeNull();
  });
});
