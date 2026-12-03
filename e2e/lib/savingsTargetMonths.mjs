// Expected month counts and monthly equivalents for the Ask the Vault savings-target spec (feature348), worked from the calendar
// so the spec does not depend on the day it runs. Amounts are integer cents; halves round up.

const daysInMonthOf = (year, month) => new Date(year, month, 0).getDate(); // month is 1-12

/**
 * "From now until December 31": the whole months counted without a question, and this month's remaining days (today
 * included). A schedule that starts on the 1st has no part month: this month counts whole and the app does not ask
 * how to count part months (asksPartMonth false, partDays 0).
 */
export function monthsLeftInYear(today) {
  const daysInMonth = daysInMonthOf(today.getFullYear(), today.getMonth() + 1);
  const startsOnFirst = today.getDate() === 1;
  return {
    whole: 11 - today.getMonth() + (startsOnFirst ? 1 : 0),
    partDays: startsOnFirst ? 0 : daysInMonth - today.getDate() + 1,
    daysInMonth,
    asksPartMonth: !startsOnFirst,
  };
}

/**
 * The months a schedule from `from` to `to` (inclusive "YYYY-MM-DD") covers, counted from the calendar: `startPart` and
 * `endPart` are the days of a first or last month the schedule covers only part of (null when it covers all of it),
 * `whole` the complete months, and `byDay` / `wholeOnly` the month counts as { num, den } for the by-the-day and
 * whole-months-only choices.
 */
export function scheduleMonths(from, to) {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const touched = ty * 12 + tm - (fy * 12 + fm) + 1;
  const part = (year, month, first, last) => (first === 1 && last === daysInMonthOf(year, month) ? null : { days: last - first + 1, of: daysInMonthOf(year, month) });
  const parts = touched === 1 ? [part(fy, fm, fd, td)] : [part(fy, fm, fd, daysInMonthOf(fy, fm)), part(ty, tm, 1, td)];
  const partial = parts.filter(Boolean);
  const whole = touched - partial.length;
  let num = BigInt(whole), den = 1n;
  for (const p of partial) {
    num = num * BigInt(p.of) + BigInt(p.days) * den;
    den *= BigInt(p.of);
  }
  return { startPart: touched === 1 ? null : parts[0], endPart: touched === 1 ? null : parts[1], onlyPart: touched === 1 ? parts[0] : null, whole, byDay: { num, den }, wholeOnly: { num: BigInt(whole), den: 1n } };
}

/** The last day of the month `offset` months from `now`, as "YYYY-MM-DD". */
export function lastDayOfMonth(offset, now = new Date()) {
  const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const y = first.getFullYear(), m = first.getMonth() + 1;
  return `${y}-${String(m).padStart(2, "0")}-${String(daysInMonthOf(y, m)).padStart(2, "0")}`;
}

/**
 * How a savings target is shared out, the way Ask the Vault does it: each category can give up its usual month times the month count, cut down to
 * whole cents; the target (or all of that room if it is smaller) is shared in proportion to the room, and the spare cents go to the largest
 * remainders, ties in list order. `usualCents` is in the categories' alphabetical order, as the result table lists them.
 */
export function allocateTarget(targetCents, usualCents, months) {
  const room = usualCents.map(c => c * months.num / months.den);
  const total = room.reduce((a, c) => a + c, 0n);
  const allocated = targetCents < total ? targetCents : total;
  const shares = room.map((c, i) => ({ i, cents: total ? allocated * c / total : 0n, rest: total ? allocated * c % total : 0n }));
  let spare = allocated - shares.reduce((a, s) => a + s.cents, 0n);
  for (const s of [...shares].sort((a, b) => (a.rest > b.rest ? -1 : a.rest < b.rest ? 1 : a.i - b.i))) { if (!spare) break; s.cents++; spare--; }
  return shares.map(s => s.cents);
}

const roundHalfUp = (num, den) => (2n * num + den) / (2n * den);

/** The approximate monthly cut and limit for a category that was allocated `allocatedCents` over `months` ({ num, den } months). */
export function monthlyEquivalent(allocatedCents, usualCents, months) {
  const cut = roundHalfUp(allocatedCents * months.den, months.num);
  const limit = roundHalfUp(usualCents * months.num - allocatedCents * months.den, months.num);
  return { cut, limit };
}
