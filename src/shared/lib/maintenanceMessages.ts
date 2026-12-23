import type { MaintenanceSummary } from "./types";

/** Copy for completed maintenance operations; names are the actual changed records. */
export function rolloverMessage(names: readonly string[]): string {
  return `Rolled forward this month's starting balance for ${names.length} account${names.length === 1 ? "" : "s"}: ${names.join(", ")}.`;
}

export function contributionMessage(names: readonly string[]): string {
  return `Added this month's automatic contribution for ${names.length} bucket${names.length === 1 ? "" : "s"}: ${names.join(", ")}.`;
}

/** What to say about the month-start upkeep. A phone that restarted to show a new copy from the computer
 * works it out again, and saying so each time would read as money added twice. */
export function maintenanceNotes(summary: MaintenanceSummary, afterSync: boolean): { message: string; kind: "success" | "error" }[] {
  const done = (message: string) => ({ message, kind: "success" as const });
  return [
    ...(!afterSync && summary.rolled.length ? [done(rolloverMessage(summary.rolled.map((r) => r.account_name)))] : []),
    ...(!afterSync && summary.contributions.length ? [done(contributionMessage(summary.contributions.map((c) => c.bucket_name)))] : []),
    ...(summary.warnings.length ? [{ message: summary.warnings.join(" "), kind: "error" as const }] : []),
  ];
}
