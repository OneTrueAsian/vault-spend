/** A balance history without the flat run before anything happened, which for a new account is a year it
 * never had. The last unchanged point stays, so the first change still has somewhere to start from. */
export function sinceFirstChange<T extends { balance: string }>(history: T[]): T[] {
  const first = history.findIndex((p) => p.balance !== history[0].balance);
  return first === -1 ? history.slice(-1) : history.slice(first - 1);
}
