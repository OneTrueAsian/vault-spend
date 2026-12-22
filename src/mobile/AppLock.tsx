import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { authenticate, checkStatus } from "@tauri-apps/plugin-biometric";
import "./AppLock.css";

const AWAY_LIMIT = 60_000;
/** Set as an unlocked page goes away, so the app restarting its own page does not ask a second time. */
const RELOADED = "vault-spend-unlocked-reload";
const RELOAD_LIMIT = 10_000;

function justReloaded() {
  const at = Number(sessionStorage.getItem(RELOADED));
  const age = Date.now() - at;
  return at > 0 && age >= 0 && age < RELOAD_LIMIT;
}

/** Sent each time the person gets back in. */
export const UNLOCKED = "vault-spend-unlocked";

/** Asks for Face ID or the phone's passcode at start and after a minute away. Phone app only. */
export function AppLock({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(() => !justReloaded());
  /** Nothing loads until the first unlock; later locks keep the page, so no typing is lost. */
  const [opened, setOpened] = useState(() => !locked);
  const [away, setAway] = useState(false);
  const lockedNow = useRef(locked);
  const asking = useRef(false);
  const cover = useRef<HTMLDialogElement>(null);

  const unlock = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      // A phone with no passcode has nothing to ask for, and refusing would lock its owner out for good.
      if ((await checkStatus()).errorCode !== "passcodeNotSet")
        await authenticate("Unlock Vault Spend", { allowDeviceCredential: true });
      lockedNow.current = false;
      setLocked(false);
      setOpened(true);
      window.dispatchEvent(new Event(UNLOCKED));
    } catch {
      // Stays locked; the Unlock button asks again.
    } finally {
      asking.current = false;
    }
  }, []);

  useEffect(() => {
    sessionStorage.removeItem(RELOADED);
    if (lockedNow.current) void unlock();
  }, [unlock]);

  useEffect(() => {
    let leftAt: number | null = null;
    const changed = () => {
      if (document.visibilityState === "hidden") {
        leftAt = Date.now();
        // Covers the page before it is next drawn. The app switcher's picture is main.mm's job.
        flushSync(() => setAway(true));
        return;
      }
      const gone = leftAt === null ? 0 : Date.now() - leftAt;
      leftAt = null;
      setAway(false);
      if (gone >= AWAY_LIMIT || gone < 0) {
        lockedNow.current = true;
        setLocked(true);
      }
      if (lockedNow.current) void unlock();
    };
    const leaving = () => {
      if (!lockedNow.current && document.visibilityState === "visible") sessionStorage.setItem(RELOADED, String(Date.now()));
    };
    document.addEventListener("visibilitychange", changed);
    window.addEventListener("pagehide", leaving);
    return () => {
      document.removeEventListener("visibilitychange", changed);
      window.removeEventListener("pagehide", leaving);
    };
  }, [unlock]);

  const covered = locked || away;
  // A modal dialog sits above every popup the app opens and keeps touches and VoiceOver off them.
  useLayoutEffect(() => {
    if (covered && !cover.current?.open) cover.current?.showModal();
  }, [covered]);

  return (
    <>
      {opened && children}
      {covered && (
        <dialog ref={cover} className="app-lock" aria-label="Vault Spend is locked" onCancel={(event) => event.preventDefault()}>
          <h1>Vault Spend</h1>
          {locked && !away && (
            <button type="button" className="modal-primary" onClick={() => void unlock()}>
              Unlock
            </button>
          )}
        </dialog>
      )}
    </>
  );
}
