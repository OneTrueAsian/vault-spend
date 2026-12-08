import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorMessage } from "../shared/lib/errorMessage";
import { cardAttr } from "../shared/ui/SettingStar";

/** iPads report themselves as Macs, but unlike Macs have a touch screen. */
export function isPhone(agent = navigator.userAgent, touches = navigator.maxTouchPoints): boolean {
  return /iPhone|iPad|Android/.test(agent) || (/Macintosh/.test(agent) && touches > 1);
}

/** The phone app's side of pairing. The computer's side is MobileSettings. */
export function PhoneConnection() {
  const [paired, setPaired] = useState(false),
    [waiting, setWaiting] = useState(false),
    [code, setCode] = useState(""),
    [label, setLabel] = useState("My phone"),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    invoke<boolean>("phone_paired").then(setPaired, (error) => setNotice(errorMessage(error)));
    return () => clearTimeout(timer.current);
  }, []);

  const check = async () => {
    try {
      if ((await invoke<string>("phone_pair_check")) === "paired") {
        setPaired(true);
        setWaiting(false);
        setCode("");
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
    try {
      await action();
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="phone-connection-title" {...cardAttr("mobile-snapshots")}>
      <div className="card-head">
        <h2 id="phone-connection-title" className="reports-section-title">
          Your computer
        </h2>
      </div>
      {paired ? (
        <>
          <p role="status">Paired with your computer. Syncing your data isn't available yet.</p>
          <div className="settings-actions">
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
          <p>On your computer, open Settings, then Mobile snapshots, and choose Pair the phone app. Paste its code here.</p>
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
              onClick={() =>
                void run(async () => {
                  await invoke("phone_pair_begin", { code: code.trim(), label: label.trim() });
                  setWaiting(true);
                  await check();
                })
              }
            >
              Pair with computer
            </button>
          </div>
          {waiting && <p role="status">Approve this phone on your computer.</p>}
        </>
      )}
      {notice && <p role="alert">{notice}</p>}
    </section>
  );
}
