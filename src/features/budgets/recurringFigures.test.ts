import { describe, expect, it } from "vitest";
import { auditBills, auditRows, normalizedMonthlyCost } from "./recurringFigures";
import type { Recurring } from "../../shared/lib/types";

const item = (id: number, amount: string, cadence: string, status: Recurring["status"] = "keep") => ({ id, amount, cadence, status }) as Recurring;

describe("recurring figures (VS-121)", () => {
  it("puts weekly, every-2-weeks, monthly and yearly costs on a monthly footing, ignoring the sign", () => {
    expect(normalizedMonthlyCost(item(1, "-12.00", "weekly"))).toBeCloseTo(52, 10);
    expect(normalizedMonthlyCost(item(2, "-60.00", "biweekly"))).toBeCloseTo(130, 10);
    expect(normalizedMonthlyCost(item(3, "-45.00", "monthly"))).toBe(45);
    expect(normalizedMonthlyCost(item(4, "-1200.00", "annual"))).toBeCloseTo(100, 10);
    expect(normalizedMonthlyCost(item(5, "300.00", "monthly"))).toBe(300);
  });

  it("orders every item by monthly cost, highest first, without reordering the list given", () => {
    const list = [item(1, "-10.00", "monthly"), item(2, "-12.00", "weekly"), item(3, "500.00", "monthly"), item(4, "-10.00", "monthly")];
    expect(auditRows(list).map((r) => r.id)).toEqual([3, 2, 1, 4]);
    expect(list.map((r) => r.id)).toEqual([1, 2, 3, 4]);
  });

  it("keeps only bills that are not cancelled", () => {
    const list = [item(1, "-10.00", "monthly"), item(2, "-99.00", "monthly", "canceled"), item(3, "500.00", "monthly"), item(4, "-20.00", "monthly", "reviewing")];
    expect(auditBills(list).map((r) => r.id)).toEqual([4, 1]);
  });
});
