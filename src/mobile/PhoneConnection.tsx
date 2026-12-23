import "./PhoneConnection.css";
import { isPhone } from "../shared/lib/isPhone";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { cancel, checkPermissions, Format, requestPermissions, scan } from "@tauri-apps/plugin-barcode-scanner";
import { startAgain } from "./AutoSync";
import { SyncReview, needsReview, type SyncResult } from "./SyncReview";
import { errorMessage } from "../shared/lib/errorMessage";
import { cardAttr } from "../shared/ui/SettingStar";
import { usePhoneCopy } from "../shared/lib/usePhoneCopy";

export { isPhone };

/** The phone app's side of pairing. The computer's side is MobileSettings. */
export function PhoneConnection({ onCopied }: { /** First run: the data comes over as soon as the computer approves, and this hears when it has. */ onCopied?: () => void } = {}) {
  const [paired, setPaired] = useState(false),
    [waiting, setWaiting] = useState(false),
    [code, setCode] = useState(""),
    [label, setLabel] = useState("My phone"),
    [notice, setNotice] = useState(""),
    [said, setSaid] = useState(""),
    [busy, setBusy] = useState(false),
    [scanning, setScanning] = useState(false),
    [asking, setAsking] = useState<SyncResult | null>(null);
  const cancelled = useRef(false);
  const copy = usePhoneCopy();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    invoke<boolean>("phone_paired").then(setPaired, (error) => setNotice(errorMessage(error)));
    return () => {
      clearTimeout(timer.current);
      // The camera must not stay open, or the page stay see-through, once this card is gone.
      if (document.documentElement.classList.contains("scanning")) {
        document.documentElement.classList.remove("scanning");
        void cancel().catch(() => undefined);
      }
    };
  }, []);

  const check = async () => {
    try {
      if ((await invoke<string>("phone_pair_check")) === "paired") {
        setPaired(true);
        setWaiting(false);
        setCode("");
        if (onCopied) await run(sync);
      } else {
        timer.current = setTimeout(() => void check(), 2000);
      }
    } catch (error) {
      setWaiting(false);
      setNotice(errorMessage(error));
    }
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setNotice("");
    setSaid("");
    try {
      await action();
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const sync = async () => {
    const result = await invoke<SyncResult>("phone_sync", { automatic: false });
    if (needsReview(result)) setAsking(result);
    setSaid(result.note ?? "");
    if (!result.replaced) return;
    onCopied?.();
    startAgain();
  };

  const pair = async (text: string) => {
    await invoke("phone_pair_begin", { code: text.trim(), label: label.trim() || "My phone" });
    setWaiting(true);
    await check();
  };

  const scanCode = async () => {
    let allowed = await checkPermissions();
    if (allowed !== "granted") allowed = await requestPermissions();
    if (allowed !== "granted")
      throw "Vault Spend can't use the camera. Allow it in your phone's settings for Vault Spend, or paste the code below.";
    cancelled.current = false;
    // The camera sits behind the page, so the page has to get out of its way.
    document.documentElement.classList.add("scanning");
    setScanning(true);
    let found: string;
    try {
      found = (await scan({ windowed: true, formats: [Format.QRCode] })).content;
    } catch (error) {
      if (cancelled.current) return;
      throw error;
    } finally {
      document.documentElement.classList.remove("scanning");
      setScanning(false);
    }
    await pair(found);
  };

  return (
    <section className="card phone-connection" aria-labelledby="phone-connection-title" {...cardAttr("mobile-snapshots")}>
      <div className="card-head">
        <h2 id="phone-connection-title" className="reports-section-title">
          Your computer
        </h2>
      </div>
      {paired ? (
        <>
          <p role="status">Paired with your computer.</p>
          <p>Keep your profile open on your computer, on the same Wi-Fi. This phone gets a copy of it, and keeps it up to date while the app is open.</p>
          {copy && <p>Changes made here go to your computer by themselves. Some things still have to be changed there.</p>}
          <div className="settings-actions">
            <button
              disabled={busy}
              onClick={() => void run(sync)}
            >
              Sync now
            </button>
            <button
              className="modal-secondary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const told = await invoke<boolean>("phone_forget");
                  setPaired(false);
                  if (!told) setNotice("Forgotten on this phone. Your computer couldn't be reached, so remove it on the computer under Approved phones.");
                })
              }
            >
              Forget this computer
            </button>
          </div>
        </>
      ) : (
        <>
          <p>On your computer, open Settings, then Mobile snapshots, and choose Pair the phone app. Scan the code it shows. Keep the phone and computer on the same Wi-Fi.</p>
          <div className="settings-actions">
            <button disabled={busy || waiting} onClick={() => void run(scanCode)}>
              Scan the code
            </button>
          </div>
          <p>If you can't scan it, paste the code instead.</p>
          <label>
            Pairing code
            <textarea rows={4} value={code} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setCode(e.target.value)} />
          </label>
          <label>
            Phone name
            <input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <div className="settings-actions">
            <button
              disabled={busy || waiting || !code.trim() || !label.trim()}
              onClick={() => void run(() => pair(code))}
            >
              Pair with computer
            </button>
          </div>
          {waiting && <p role="status">Approve this phone on your computer.</p>}
        </>
      )}
      {said && <p role="status">{said}</p>}
      {notice && <p role="alert">{notice}</p>}
      {asking && <SyncReview initial={asking} onClose={() => setAsking(null)} />}
      {scanning &&
        createPortal(
          <div className="scan-overlay">
            <p>Point the camera at the code on your computer.</p>
            <button
              type="button"
              onClick={() => {
                cancelled.current = true;
                void cancel();
              }}
            >
              Cancel
            </button>
          </div>,
          document.body,
        )}
    </section>
  );
}
