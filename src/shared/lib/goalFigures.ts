import { toLocalIsoDate } from "./format";
import type { Bucket } from "./types";

export function daysLeft(targetDate: string): number {
  const target = new Date(targetDate + "T00:00:00");
  const today = new Date(toLocalIsoDate() + "T00:00:00");
  return Math.max(0, Math.round((target.getTime() - today.getTime()) / 86400000));
}

/** The account and person a goal is linked to, worded as on the Goals page; `null` with neither. */
export function linkedLabel(bucket: Pick<Bucket, "account_name" | "member_name" | "tracks_account">): string | null {
  const account = bucket.account_name && (bucket.tracks_account ? `Follows the ${bucket.account_name} balance` : bucket.account_name);
  return [account, bucket.member_name].filter(Boolean).join(" · ") || null;
}
