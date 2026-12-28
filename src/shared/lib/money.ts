/** Adds money amounts (the backend's decimal strings, or numbers) in whole cents, so a page-side total
 * matches what exact decimal arithmetic gives instead of drifting like summed floats. A blank or
 * non-numeric value counts as zero. */
export function sumMoney(values: Iterable<string | number>): number {
  let cents = 0;
  for (const value of values) cents += toCents(value);
  return cents / 100;
}

/** One amount in whole cents, a half cent rounded away from zero for + and - alike. A decimal string is read
 * digit by digit, so "0.285" is exactly 28.5 cents and not 28.499999999999996. */
function toCents(value: string | number): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return 0;
    return Math.sign(value) * Math.round(Math.abs(value) * 100);
  }
  const text = value.replace(/[$,]/g, "").trim();
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text);
  if (!match || (match[2] === "" && !match[3])) {
    const n = parseFloat(text);
    return Number.isFinite(n) ? Math.sign(n) * Math.round(Math.abs(n) * 100) : 0;
  }
  const [, sign, whole, fraction = ""] = match;
  const digits = fraction.padEnd(3, "0");
  const magnitude = Number(whole || "0") * 100 + Number(digits.slice(0, 2)) + (Number(digits[2]) >= 5 ? 1 : 0);
  return sign === "-" ? -magnitude : magnitude;
}
