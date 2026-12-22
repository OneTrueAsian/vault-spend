import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { UNLOCKED } from "./AppLock";
import { SyncReview, needsReview, type SyncResult } from "./SyncReview";

const LAST = "vault-spend-last-auto-sync";
/** Long enough to cover the page starting again on a new copy. */
const GAP = 60_000;

/** Call when the phone has just synced, so the page starting again doesn't ask a second time. */
export const justSynced = () => sessionStorage.setItem(LAST, String(Date.now()));

/** Gets the computer's latest copy when the phone app opens or is unlocked again. Away from home it
 * finds no computer and says nothing; Sync now reports why. */
export function AutoSync() {
  const [asking, setAsking] = useState<SyncResult | null>(null);
  useEffect(() => {
    const sync = () => {
      if (Date.now() - Number(sessionStorage.getItem(LAST)) < GAP) return;
      justSynced();
      void invoke<SyncResult>("phone_sync", { automatic: true })
        .then((result) => {
          if (result?.replaced) window.location.reload();
          else if (needsReview(result)) setAsking(result);
        })
        .catch(() => undefined);
    };
    sync();
    window.addEventListener(UNLOCKED, sync);
    return () => window.removeEventListener(UNLOCKED, sync);
  }, []);
  return asking && <SyncReview initial={asking} onClose={() => setAsking(null)} />;
}
