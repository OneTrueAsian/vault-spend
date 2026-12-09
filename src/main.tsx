import React from "react";
import { invoke } from "@tauri-apps/api/core";
import { isPhone } from "./shared/lib/isPhone";
import ReactDOM from "react-dom/client";
import App from "./app/App";
import { LegalNoticeGate } from "./features/help/LegalNoticeGate";
import { StartupGate } from "./app/StartupGate";
import "./themes/default.css";
import "./features/dashboard/DashboardLayout.css";
import { applyPhoneLayout } from "./app/phoneLayout";

applyPhoneLayout();
// Leaving the app is the last chance to hand the phone the reminders for what was just changed.
if (isPhone()) document.addEventListener("visibilitychange", () => void invoke("phone_refresh_reminders").catch(() => undefined));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <LegalNoticeGate>
      <StartupGate>
        <App />
      </StartupGate>
    </LegalNoticeGate>
  </React.StrictMode>,
);
