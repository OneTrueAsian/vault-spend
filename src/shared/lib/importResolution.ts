/** The import review screen's rows, and which of them still need the person's choice of
 * category before the import can be saved. Mirrors the backend's order
 * (`budget_core::import_resolution`, which `commit_import` re-checks): the file's own category
 * when it is one of theirs, else the panel's choice for that file category (use one of theirs,
 * or add it), else a rule or auto-categorizer answer that is sure enough, else the person
 * decides. Pure, so changing a panel choice or a checkbox needs no call to the backend. */

import type { CategoryChoice } from "../ui/ImportCategoryReconcile";
import type { RowProblem } from "./types";

/** What the rules ("rule") or the auto-categorizer ("guess") would file a row under. */
export type Suggestion = {
  category: string;
  source: "rule" | "guess";
  /** How sure, 0 to 1. A plain rule match has none. */
  confidence: number | null;
};

export type ImportRow = {
  index: number;
  date: string;
  description: string;
  amount: string;
  is_duplicate: boolean;
  /** The bank marked the row as still pending (a "pending" column). It starts unticked. */
  source_pending?: boolean;
  /** The row's own Account column, when the file has one — this app's own
   * Transactions CSV export does. A matching existing account is preselected; an unfamiliar
   * name uses the selected default account. The row's dropdown can override either. */
  account_name: string | null;
  /** The row's own Category column, when the file has one — the file's name for it, which
   * may not be a category the person has (see `unmatched_categories`). */
  category: string | null;
  /** The person's category the file's one matches, in their spelling. */
  matched_category: string | null;
  /** For every row without a `matched_category`: what the rules or the auto-categorizer suggest. */
  suggestion: Suggestion | null;
  /** A transaction the person added by hand that this row looks like. */
  hand_match?: HandMatch | null;
};

export type HandMatch = { transaction_id: number; date: string; description: string; amount: string; categorized: boolean };

/** The person's answer for a row that looks like a transaction they added, by row index. */
export type MatchAnswers = Map<number, "same" | "separate">;

/** A category name the file uses that isn't one of the person's, and how many rows use it. */
export type UnmatchedCategory = {
  name: string;
  count: number;
  /** The category the person picked for this name on an earlier import, if any. */
  remembered_category?: string | null;
};

export type ImportPreview = {
  rows: ImportRow[];
  row_errors: number;
  /** Each row that could not be read, one per `row_errors`, in plain words. */
  row_problems: RowProblem[];
  /** Category names the file uses that the person doesn't have. Nothing is added for these
   * unless the review screen sends back a "create" choice. */
  unmatched_categories: UnmatchedCategory[];
  /** Sent back to `commit_import`, which refuses a file that changed since this preview. */
  review_token: string;
  /** A suggestion less sure than this needs the person's choice. */
  choice_below: number;
};

/** The person's choice for a row, by row index: a category, or `null` for "Leave uncategorized".
 * A row with no entry has no choice yet. */
export type RowChoices = Map<number, string | null>;

/** A file category name as the backend matches it: trimmed and lower-cased. */
function panelKey(name: string): string {
  return name.trim().toLowerCase();
}

function panelChoiceFor(name: string, panel: Record<string, CategoryChoice>): CategoryChoice | undefined {
  const key = panelKey(name);
  for (const [n, choice] of Object.entries(panel)) {
    if (panelKey(n) === key) return choice;
  }
  return undefined;
}

/** Whether a suggestion is sure enough to file a row without asking. */
export function isSure(suggestion: Suggestion | null, choiceBelow: number): boolean {
  if (!suggestion) return false;
  const c = suggestion.confidence;
  if (c === null) return suggestion.source === "rule";
  return Number.isFinite(c) && c >= choiceBelow && c <= 1;
}

/** Whether the person has to choose this row's category (whatever they have chosen so far). */
export function rowNeedsChoice(row: ImportRow, panel: Record<string, CategoryChoice>, choiceBelow: number, answers?: MatchAnswers): boolean {
  // The transaction it matches already has a category, which the import leaves alone.
  if (row.hand_match?.categorized && answers?.get(row.index) !== "separate") return false;
  if (row.matched_category) return false;
  if (row.category && row.category.trim()) {
    const choice = panelChoiceFor(row.category, panel);
    if (choice && choice.action !== "skip") return false;
  }
  return !isSure(row.suggestion, choiceBelow);
}

/** The checked rows that need a choice and don't have one yet, in file order. */
export function unresolvedRows(
  rows: ImportRow[],
  included: Set<number>,
  panel: Record<string, CategoryChoice>,
  choices: RowChoices,
  choiceBelow: number,
  answers?: MatchAnswers,
): ImportRow[] {
  return rows.filter((r) => included.has(r.index) && rowNeedsChoice(r, panel, choiceBelow, answers) && !choices.has(r.index));
}

/** The choices `commit_import` takes: only checked rows that need one (`null` = leave uncategorized). */
export function rowChoicesToSend(
  rows: ImportRow[],
  included: Set<number>,
  panel: Record<string, CategoryChoice>,
  choices: RowChoices,
  choiceBelow: number,
  answers?: MatchAnswers,
): Record<number, string | null> {
  const out: Record<number, string | null> = {};
  for (const r of rows) {
    if (included.has(r.index) && rowNeedsChoice(r, panel, choiceBelow, answers) && choices.has(r.index)) {
      out[r.index] = choices.get(r.index) ?? null;
    }
  }
  return out;
}

/** Drops the choices of rows that no longer need one (the panel now settles them), so going back
 * to "Let the app guess" asks again. An unchecked row keeps its choice. Returns `choices` itself
 * when nothing changes. */
export function pruneRowChoices(
  rows: ImportRow[],
  panel: Record<string, CategoryChoice>,
  choices: RowChoices,
  choiceBelow: number,
  answers?: MatchAnswers,
): RowChoices {
  const stale = rows.filter((r) => choices.has(r.index) && !rowNeedsChoice(r, panel, choiceBelow, answers));
  if (stale.length === 0) return choices;
  const next = new Map(choices);
  for (const r of stale) next.delete(r.index);
  return next;
}

/** "Leave the rest uncategorized": every checked row still without a choice gets "Leave
 * uncategorized"; choices already made are kept. */
export function leaveRestUncategorized(
  rows: ImportRow[],
  included: Set<number>,
  panel: Record<string, CategoryChoice>,
  choices: RowChoices,
  choiceBelow: number,
  answers?: MatchAnswers,
): RowChoices {
  const next = new Map(choices);
  for (const r of unresolvedRows(rows, included, panel, choices, choiceBelow, answers)) next.set(r.index, null);
  return next;
}

/** The checked rows that look like one the person added and haven't been answered, in file order. */
export function unansweredMatches(rows: ImportRow[], included: Set<number>, answers: MatchAnswers): ImportRow[] {
  return rows.filter((r) => included.has(r.index) && r.hand_match && !answers.has(r.index));
}

/** The matches `commit_import` takes: each checked row answered "Same purchase", with the transaction it updates. */
export function matchesToSend(rows: ImportRow[], included: Set<number>, answers: MatchAnswers): Record<number, number> {
  const out: Record<number, number> = {};
  for (const r of rows) {
    if (included.has(r.index) && r.hand_match && answers.get(r.index) === "same") out[r.index] = r.hand_match.transaction_id;
  }
  return out;
}

/** The answers that still apply to fresh suggestions: the same transaction suggested for the same row. */
export function carryMatchAnswers(before: ImportRow[], next: ImportRow[], answers: MatchAnswers): MatchAnswers {
  const suggested = (rows: ImportRow[]) => new Map(rows.map((r) => [r.index, r.hand_match?.transaction_id]));
  const was = suggested(before);
  const is = suggested(next);
  return new Map([...answers].filter(([i]) => is.get(i) !== undefined && is.get(i) === was.get(i)));
}

/** Rows whose file names an account the person already has (any casing) start on that account. */
export function seedAccountOverrides(
  preview: ImportPreview,
  accounts: { id: number; name: string }[],
  defaultAccountId: number,
): Map<number, number> {
  const overrides = new Map<number, number>();
  for (const row of preview.rows) {
    if (!row.account_name) continue;
    const matched = accounts.find((a) => a.name.toLowerCase() === row.account_name!.toLowerCase());
    if (matched && matched.id !== defaultAccountId) overrides.set(row.index, matched.id);
  }
  return overrides;
}

/** A file category's starting choice: the person's earlier choice when it is still one of their
 * categories, else "Let the app guess". */
export function defaultPanelChoice(u: UnmatchedCategory, categories: string[]): CategoryChoice {
  return u.remembered_category && categories.includes(u.remembered_category)
    ? { action: "map_to", category: u.remembered_category }
    : { action: "skip" };
}

/** Only remembered destinations that still exist can settle a bank category without asking. */
export function splitBankCategories(unmatched: UnmatchedCategory[], categories: string[]): { ask: UnmatchedCategory[]; remembered: UnmatchedCategory[] } {
  const ask: UnmatchedCategory[] = [];
  const remembered: UnmatchedCategory[] = [];
  for (const category of unmatched) {
    (defaultPanelChoice(category, categories).action === "map_to" ? remembered : ask).push(category);
  }
  return { ask, remembered };
}

export type ReviewChoices = {
  included: Set<number>;
  panel: Record<string, CategoryChoice>;
  rowChoices: RowChoices;
  accountOverrides: Map<number, number>;
};

/** The review after the file was read again (an import was refused): every choice that still
 * applies is kept. File category choices carry over by name (any casing) unless they point at a
 * category that no longer exists. When the file is unchanged, the checked rows, accounts and row
 * choices carry over too, minus picks of vanished categories and rows the fresh review now places
 * itself. When the file changed, its rows may be different rows, so they start over. */
/** The rows ticked when a review opens: everything except rows already in the account and rows
 * the bank still shows as pending. The person can tick either back. */
export function initiallyIncluded(preview: ImportPreview): Set<number> {
  return new Set(preview.rows.filter((r) => !r.is_duplicate && !r.source_pending).map((r) => r.index));
}

export function carryOverReview(
  before: ReviewChoices & { preview: ImportPreview; defaultAccountId: number },
  next: ImportPreview,
  categories: string[],
  accounts: { id: number; name: string }[],
  /** `sameRows`: the same file read again another way (its amount signs flipped). The review is new,
   * but its rows are the same rows, so the person's choices for them are kept. */
  { sameRows = false }: { sameRows?: boolean } = {},
): ReviewChoices & { fileChanged: boolean } {
  const fileChanged = before.preview.review_token !== next.review_token;
  const panel: Record<string, CategoryChoice> = {};
  for (const u of next.unmatched_categories) {
    const earlier = panelChoiceFor(u.name, before.panel);
    const stillValid = earlier && (earlier.action !== "map_to" || categories.includes(earlier.category));
    panel[u.name] = stillValid ? earlier : defaultPanelChoice(u, categories);
  }
  if (fileChanged && !sameRows) {
    return {
      fileChanged,
      panel,
      included: initiallyIncluded(next),
      rowChoices: new Map(),
      accountOverrides: seedAccountOverrides(next, accounts, before.defaultAccountId),
    };
  }
  const indices = new Set(next.rows.map((r) => r.index));
  const kept: RowChoices = new Map(
    [...before.rowChoices].filter(([i, c]) => indices.has(i) && (c === null || categories.includes(c))),
  );
  // A flipped amount can make a row match (or stop matching) one already in the account: that row
  // starts the way a new review would start it; every other row keeps its tick.
  const wasDuplicate = new Map(before.preview.rows.map((r) => [r.index, r.is_duplicate]));
  const fresh = initiallyIncluded(next);
  const included = new Set(
    next.rows
      .filter((r) => (wasDuplicate.get(r.index) === r.is_duplicate ? before.included.has(r.index) : fresh.has(r.index)))
      .map((r) => r.index),
  );
  return {
    fileChanged,
    panel,
    included,
    rowChoices: pruneRowChoices(next.rows, panel, kept, next.choice_below),
    accountOverrides: new Map([...before.accountOverrides].filter(([i]) => indices.has(i))),
  };
}
