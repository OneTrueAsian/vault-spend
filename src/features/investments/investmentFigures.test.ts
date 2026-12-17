import { describe, expect, it } from "vitest";
import { donutData, driftText, targetsSummary } from "./investmentFigures";

const h = (asset_class: string | null, value: string) => ({ asset_class, value });

describe("donutData", () => {
  it("adds each kind up in the order the kinds first appear, not by size, with no kind counted as Other", () => {
    expect(donutData([h("Cash", "1.00"), h(null, "5.00"), h("Bonds", "900.00"), h("Cash", "2.50")])).toEqual([
      { label: "Cash", value: 3.5, color: "var(--cat-1)" },
      { label: "Other", value: 5, color: "var(--cat-2)" },
      { label: "Bonds", value: 900, color: "var(--cat-3)" },
    ]);
    expect(donutData([])).toEqual([]);
  });
});

describe("driftText", () => {
  it("says how far off a kind is, and over or under only from 5 points", () => {
    expect(driftText({ driftPoints: 5 })).toBe("+5.0 pts over");
    expect(driftText({ driftPoints: 4.9 })).toBe("+4.9 pts");
    expect(driftText({ driftPoints: 0 })).toBe("0.0 pts");
    expect(driftText({ driftPoints: -4.9 })).toBe("-4.9 pts");
    expect(driftText({ driftPoints: -12.34 })).toBe("-12.3 pts under");
    expect(driftText({ driftPoints: null })).toBe("—");
  });
});

describe("targetsSummary", () => {
  const of = (...percents: string[]) => targetsSummary(percents.map((percent) => ({ percent })));
  it("says when there are no targets, and whether they total 100%", () => {
    expect(of()).toBe("No targets set.");
    expect(of("", "0")).toBe("No targets set.");
    expect(of("60", "40")).toBe("Targets add up to 100%.");
    expect(of("99.96")).toBe("Targets add up to 100%.");
    expect(of("60", "30")).toBe("Targets add up to 90% — they should total 100%.");
    expect(of("60.25", "50")).toBe("Targets add up to 110.3% — they should total 100%.");
  });
});
