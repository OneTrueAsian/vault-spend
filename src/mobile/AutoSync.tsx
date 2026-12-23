import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { onDataWrite } from "../askVault/common/dataWriteEvents";
import { UNLOCKED } from "./AppLock";
import { SyncReview, needsReview, type SyncResult } from "./SyncReview";

const EVERY = 10_000;
/** A change made here is sent this soon, so a few quick edits go together. */
const AFTER_CHANGE = 2_000;
/** How long the screen must be left alone before the page starts again on a new copy. */
const UNTOUCHED = 4_000;
/** How long text typed and left on screen is kept there, since starting again would clear it. */
const TYPED = 60_000;
const RESUME = "vault-spend-resume-tab";

/** The page that was open when a new copy started the app's page again. */
export const takeResumeTab = () => sessionStorage.getItem(RESUME);
export const clearResumeTab = () => sessionStorage.removeItem(RESUME);

/** The page on screen, while there is one; first-run pairing has none. */
let showing: string | null = null;
/** Starts the app's page again on the new copy, coming back to the page that was open. */
export function startAgain() {
  if (showing) sessionStorage.setItem(RESUME, showing);
  window.location.reload();
}

/** A dialog, a field or an Undo still on offer: none of them should vanish under the person. */
const inUse = () =>
  !!document.querySelector('[role="dialog"], dialog[open]') ||
  !!document.activeElement?.matches("input, textarea, select, [contenteditable]") ||
  [...document.querySelectorAll(".toast-stack button")].some((button) => button.textContent === "Undo");

/** What a review asks about, so putting it off isn't followed by the same question a moment later. */
const question = (result: SyncResult) =>
  JSON.stringify([
    result.waiting.map((item) => [item.operation_id, item.outcome.status === "held" && item.outcome.result.token]),
    result.unsent,
  ]);

/** Keeps the phone in step while the app is open: it sends what changed here and takes what changed on
 * the computer. Away from home it finds no computer and says nothing; Sync now reports why. */
export function AutoSync({ tab }: { tab: string }) {
  const [asking, setAsking] = useState<SyncResult | null>(null);
  /** Changes still waiting for an answer: nothing syncs until they get one. */
  const [paused, setPaused] = useState<SyncResult | null>(null);
  const putOff = useRef("");
  const open = useRef(false);
  open.current = !!asking;
  useEffect(() => {
    showing = tab;
    return () => {
      showing = null;
    };
  }, [tab]);

  useEffect(() => {
    let running = false;
    let touched = 0;
    let typed: { field: HTMLInputElement; at: number } | null = null;
    let soon: ReturnType<typeof setTimeout> | undefined;
    const sync = async () => {
      if (running || open.current || document.visibilityState !== "visible") return;
      running = true;
      try {
        const result = await invoke<SyncResult>("phone_sync", { automatic: true });
        const unfinished = !!typed && Date.now() - typed.at < TYPED && typed.field.isConnected && !!typed.field.value;
        const busy = inUse() || unfinished || Date.now() - touched < UNTOUCHED;
        setPaused(needsReview(result) ? result : null);
        if (needsReview(result)) {
          // Not over a form being filled in; the next run has the same answer.
          if (!inUse() && question(result) !== putOff.current) setAsking(result);
        } else if (result?.ready && !busy) {
          if ((await invoke<SyncResult>("phone_apply"))?.replaced) {
            startAgain();
          }
        }
      } catch {
        // The next run tries again.
      } finally {
        running = false;
      }
    };
    const run = () => void sync();
    const touch = () => (touched = Date.now());
    const type = (event: Event) => (typed = { field: event.target as HTMLInputElement, at: Date.now() });
    const touches = ["pointerdown", "keydown", "input", "scroll", "touchmove"];
    touches.forEach((name) => document.addEventListener(name, touch, true));
    document.addEventListener("input", type, true);
    document.addEventListener("visibilitychange", run);
    window.addEventListener(UNLOCKED, run);
    const forget = onDataWrite(() => {
      clearTimeout(soon);
      soon = setTimeout(run, AFTER_CHANGE);
    });
    const timer = setInterval(run, EVERY);
    run();
    return () => {
      clearInterval(timer);
      clearTimeout(soon);
      forget();
      window.removeEventListener(UNLOCKED, run);
      document.removeEventListener("visibilitychange", run);
      touches.forEach((name) => document.removeEventListener(name, touch, true));
      document.removeEventListener("input", type, true);
    };
  }, []);

  if (asking) {
    return (
      <SyncReview
        initial={asking}
        onClose={() => {
          putOff.current = question(asking);
          setAsking(null);
        }}
      />
    );
  }
  return (
    paused && (
      <div className="sync-paused" role="status">
        <span>Syncing is paused until you decide about your changes.</span>
        <button type="button" className="modal-secondary" onClick={() => setAsking(paused)}>
          Review
        </button>
      </div>
    )
  );
}
