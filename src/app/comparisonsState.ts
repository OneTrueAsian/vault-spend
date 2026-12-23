import type { ComparisonsReport, ComparisonsResponse } from "../features/comparisons/types";

/** What the Dashboard's comparison cards take from one comparisons read. A reference-data error is a failed load. */
export function comparisonsFromResponse(response: ComparisonsResponse): { report: ComparisonsReport | null; configured: boolean; failed: boolean } {
  if (response.packageError) return { report: null, configured: response.configured, failed: true };
  return { report: response.report, configured: response.configured, failed: false };
}
