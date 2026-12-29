import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isPhone } from "../../shared/lib/isPhone";
import { type BackgroundSettings } from "../../shared/lib/types";
import { settingAttr, SettingStar } from "../../shared/ui/SettingStar";
import { MoreInfo } from "../../shared/ui/MoreInfo";

const ALERTS = [
  { name: "budgets", label: "Budget alerts", hint: "When a budget is close to or over its limit." },
  { name: "low_balance", label: "Low balance alerts", hint: "When your forecast balance drops below your safe-to-spend buffer." },
  { name: "large_charges", label: "Large charge alerts", hint: "When a charge is unusually large for its category." },
] as const;

type Alerts = Record<(typeof ALERTS)[number]["name"], boolean>;

/** The optional alerts, each switched on its own. None of them ever shows an amount. */
function AlertToggles({ phone, withPermission }: { phone: boolean; withPermission: (then: () => void) => Promise<void> }) {
  const [alerts, setAlerts] = useState<Alerts | null>(null);
  useEffect(() => {
    let live = true;
    invoke<Alerts>("get_alert_settings")
      .then((found) => {
        if (live && typeof found?.budgets === "boolean") setAlerts(found);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  if (!alerts) return null;
  async function save(next: Alerts) {
    await invoke("set_alert_settings", { budgets: next.budgets, lowBalance: next.low_balance, largeCharges: next.large_charges });
    setAlerts(next);
    await invoke("check_alerts");
  }
  return (
    <>
      <p className="modal-message-secondary">
        {phone
          ? "Alerts are checked while you use Vault Spend, not while it is closed."
          : "Alerts are checked while Vault Spend is open or in the tray."}
      </p>
      {ALERTS.map((alert) => (
        <label className="feature-toggle-row" key={alert.name}>
          <input
            type="checkbox"
            checked={alerts[alert.name]}
            data-alert={alert.name}
            onChange={(e) => {
              const next = { ...alerts, [alert.name]: e.target.checked };
              if (e.target.checked) void withPermission(() => void save(next));
              else void save(next);
            }}
          />
          <span className="feature-toggle-text">
            <span className="feature-toggle-label">{alert.label}</span>
            <span className="modal-message-secondary">{alert.hint}</span>
          </span>
        </label>
      ))}
    </>
  );
}

/** Opt-in: keep Vault Spend running in the system tray so it can remind you
 * about bills while the window is closed. */
export function BackgroundRemindersSection({
  settings,
  onSetTray,
  onSetAutostart,
  onSendTest,
  showBillNamesInReminders,
  onSetShowBillNamesInReminders,
}: {
  settings: BackgroundSettings | null;
  onSetTray: (enabled: boolean) => void;
  onSetAutostart: (enabled: boolean) => void;
  onSendTest: () => void;
  showBillNamesInReminders: boolean;
  onSetShowBillNamesInReminders: (enabled: boolean) => void;
}) {
  const phone = isPhone();
  const [refused, setRefused] = useState(false);
  if (!settings) return null;
  // A phone shows nothing until it has been allowed to, so ask before turning reminders on or testing them.
  const withPermission = async (then: () => void) => {
    const allowed = !phone || (await invoke<boolean>("phone_allow_notifications"));
    setRefused(!allowed);
    if (allowed) then();
  };
  return (
    <div className="card" data-background-reminders>
      <div className="card-head">
        <h2 className="reports-section-title">{phone ? "Bill reminders" : "Background reminders"}</h2>
        <span className="setting-inline" {...settingAttr("test-reminder")}>
          <button type="button" className="modal-secondary" onClick={() => void withPermission(onSendTest)} data-test-reminder>
            Send a test reminder
          </button>
          <SettingStar id="test-reminder" />
        </span>
      </div>
      {phone ? (
        <p className="modal-message-secondary">
          Off by default. Sends a notification at 9:00 in the morning, 3 days before a bill is due.{" "}
          <MoreInfo>
            Each reminder is set up for a bill's next due date while you use Vault Spend, so open it now and then.
          </MoreInfo>
        </p>
      ) : (
        <p className="modal-message-secondary">
          Off by default. Turn this on to keep getting reminders after you close the window.{" "}
          <MoreInfo>
            Reminders normally only appear while Vault Spend is open. When this is on, it stays in the system tray and
            reminds you about bills due in the next 3 days.
          </MoreInfo>
        </p>
      )}
      {refused && (
        <p className="field-problem" role="alert">
          Notifications are turned off for Vault Spend. Allow them in iPhone Settings, under Notifications, then try again.
        </p>
      )}
      <div className="feature-toggle-list">
        <div className="setting-row" {...settingAttr("keep-running-in-tray")}>
<label className="feature-toggle-row">
          <input type="checkbox" checked={settings.tray_enabled} onChange={(e) => (e.target.checked ? void withPermission(() => onSetTray(true)) : onSetTray(false))} data-tray-toggle />
          <span className="feature-toggle-text">
            <span className="feature-toggle-label">{phone ? "Remind me about bills" : "Keep Vault Spend running in the tray"}</span>
            {!phone && (
              <span className="modal-message-secondary">
                Closing the window hides it instead of quitting. Use the tray icon's menu to open it again or to quit.
              </span>
            )}
          </span>
        </label>
<SettingStar id="keep-running-in-tray" />
</div>
        {!phone && settings.autostart_supported && (
          <div className="setting-row" {...settingAttr("start-when-i-sign-in")}>
<label className="feature-toggle-row">
            <input
              type="checkbox"
              checked={settings.autostart_enabled}
              disabled={!settings.tray_enabled}
              onChange={(e) => onSetAutostart(e.target.checked)}
              data-autostart-toggle
            />
            <span className="feature-toggle-text">
              <span className="feature-toggle-label">Start Vault Spend when I sign in</span>
              <span className="modal-message-secondary">
                It starts hidden in the tray, so reminders work without you opening it. Needs the tray option above.
              </span>
            </span>
          </label>
<SettingStar id="start-when-i-sign-in" />
</div>
        )}
        <div className="setting-row" {...settingAttr("show-bill-names")}>
<label className="feature-toggle-row">
          <input
            type="checkbox"
            checked={showBillNamesInReminders}
            onChange={(e) => onSetShowBillNamesInReminders(e.target.checked)}
            data-show-bill-names-toggle
          />
          <span className="feature-toggle-text">
            <span className="feature-toggle-label">Show bill names in reminders</span>
            <span className="modal-message-secondary">
              Only applies while a password-protected profile is unlocked — its reminders and alerts name nothing (for
              example "A bill is due soon") unless this is on. An unprotected profile always names them.
            </span>
          </span>
        </label>
<SettingStar id="show-bill-names" />
</div>
        <AlertToggles phone={phone} withPermission={withPermission} />
      </div>
    </div>
  );
}
