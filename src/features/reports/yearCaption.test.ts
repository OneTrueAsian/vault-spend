import { describe, expect, it } from "vitest";
import { yearCaption } from "./yearCaption";

describe("yearCaption", () => {
  const from = { year: 2026, month: 6 };
  const to = { year: 2026, month: 11 };

  it("names the months a part-year covers, without the year", () => {
    expect(yearCaption(2026, from, to, false)).toBe("Jun 1 – Nov 30");
  });

  it("says nothing for a full calendar year", () => {
    expect(yearCaption(2025, { year: 2025, month: 1 }, { year: 2025, month: 12 }, false)).toBeNull();
  });

  it("uses the whole year's edges for a year the range only passes through", () => {
    expect(yearCaption(2025, { year: 2025, month: 3 }, { year: 2026, month: 2 }, false)).toBe("Mar 1 – Dec 31");
    expect(yearCaption(2026, { year: 2025, month: 3 }, { year: 2026, month: 2 }, false)).toBe("Jan 1 – Feb 28");
  });

  it("marks the last year partial when its final month is still in progress, even from January to December", () => {
    expect(yearCaption(2026, { year: 2026, month: 1 }, { year: 2026, month: 12 }, true)).toBe("Jan 1 – Dec 31");
    expect(yearCaption(2025, { year: 2025, month: 1 }, { year: 2026, month: 12 }, true)).toBeNull();
  });
});
