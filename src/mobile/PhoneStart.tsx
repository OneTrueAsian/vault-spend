import "./PhoneStart.css";
import "../app/LaunchErrorScreen.css";
import { useState, type ReactNode } from "react";
import { PhoneConnection } from "./PhoneConnection";
import { WELCOME_SEEN_STORAGE_KEY } from "../app/WelcomeDialog";
import { invokeProfile } from "../shared/native/profileIpc";
import { errorMessage } from "../shared/lib/errorMessage";
import { isPhone } from "../shared/lib/isPhone";

const CHOSEN_KEY = "vaultspend-phone-started";

/** Only a new install is asked: a phone that has been used has either made this choice or seen Welcome. */
function isNewPhone(): boolean {
  if (!isPhone()) return false;
  try {
    return localStorage.getItem(CHOSEN_KEY) !== "1" && localStorage.getItem(WELCOME_SEEN_STORAGE_KEY) !== "1";
  } catch {
    return false; // storage unavailable: don't hold the app behind a question that can't be remembered
  }
}

function remember() {
  try {
    localStorage.setItem(CHOSEN_KEY, "1");
  } catch {
    // at worst the question is asked again
  }
}

/** The phone app's first screen: bring the data over from a computer, or start fresh on the phone. */
export function PhoneStart({ children }: { children: ReactNode }) {
  const [step, setStep] = useState<"ask" | "connect" | "done">(() => (isNewPhone() ? "ask" : "done"));
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function startHere() {
    setBusy(true);
    setProblem("");
    try {
      const wanted = name.trim();
      if (wanted) {
        const profiles = await invokeProfile("list_profiles");
        const current = profiles.find((p) => p.is_active) ?? profiles[0];
        if (current) await invokeProfile("rename_profile", { id: current.id, newName: wanted });
      }
      remember();
      setStep("done");
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (step === "done") return <>{children}</>;
  return (
    <div className="launch-error phone-start">
      {step === "ask" ? (
        <div className="launch-error-card">
          <h1>How would you like to start?</h1>
          <section>
            <h2>I use Vault Spend on a computer</h2>
            <p>Bring your accounts over from it and keep the two in step over your home Wi-Fi.</p>
            <button type="button" disabled={busy} onClick={() => setStep("connect")}>
              Connect to my computer
            </button>
          </section>
          <section>
            <h2>I'm new to Vault Spend</h2>
            <p>Keep everything on this phone. You can connect a computer later, in Settings.</p>
            <label>
              Profile name (optional)
              <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            </label>
            <button type="button" disabled={busy} onClick={() => void startHere()}>
              Start on this phone
            </button>
          </section>
          <p className="launch-error-problem" role="alert">
            {problem}
          </p>
        </div>
      ) : (
        // The connection card is a card already, so it isn't put inside another.
        <div className="phone-start-connect">
          <PhoneConnection onCopied={remember} />
          <button type="button" className="modal-secondary" onClick={() => setStep("ask")}>
            Back
          </button>
        </div>
      )}
    </div>
  );
}
