// VS-118: what the Dashboard's comparison cards take from one comparisons read.
import { describe, expect, it } from "vitest";
import { comparisonsFromResponse } from "./comparisonsState";
import { comparableIncome, response } from "../features/comparisons/testFixtures";

describe("comparisonsFromResponse", () => {
  it("passes a configured response's report through", () => {
    const r = response({}, [comparableIncome()]);
    expect(comparisonsFromResponse(r)).toEqual({ report: r.report, configured: true, failed: false });
  });

  it("says not set up, with no report, when nothing is saved yet", () => {
    expect(comparisonsFromResponse(response({ configured: false, report: null }))).toEqual({ report: null, configured: false, failed: false });
  });

  it("counts a reference-data error as a failed load", () => {
    expect(comparisonsFromResponse(response({ packageError: "bad package", report: null }))).toEqual({ report: null, configured: true, failed: true });
  });
});
