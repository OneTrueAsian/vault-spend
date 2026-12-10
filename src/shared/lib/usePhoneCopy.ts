import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isPhone } from "./isPhone";

/** True while a phone shows the computer's copy and sends its changes back. What only the computer
 * can do is left off that screen, since the app would refuse it. */
export function usePhoneCopy(): boolean {
  const [copy, setCopy] = useState(false);
  useEffect(() => {
    if (!isPhone()) return;
    let live = true;
    void invoke<boolean>("phone_records_changes")
      .then((sends) => {
        if (live) setCopy(sends === true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return copy;
}
