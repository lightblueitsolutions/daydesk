"use client";

import { useState, useSyncExternalStore } from "react";
import { useTerms } from "@/modules/words/context";
import { SettingRow, Switch } from "@/ui/form";
import { showToast } from "@/ui/toast";
import { alertChoice, switchAlerts, type AlertChoice } from "./browser-alerts";

const detailsFor = (alerts: string): Record<AlertChoice, string> => ({
  on: `${alerts} in this browser while DayDesk is open in it`,
  off: `${alerts} in the browser if you allow them`,
  blocked: "This browser blocks them. Allow notifications for this site in its settings first.",
  missing: "This browser can't show them. The bell has them all.",
});
const never = () => () => {};

/** The switch in My profile. */
export function BrowserAlertsRow() {
  const { task } = useTerms();
  const found = useSyncExternalStore(never, alertChoice, () => "off" as const);
  const [chosen, setChosen] = useState<AlertChoice>();
  const choice = chosen ?? found;
  return (
    <SettingRow title="Browser notifications" detail={detailsFor(`${task.One} alerts`)[choice]}>
      <Switch
        label="Browser notifications"
        checked={choice === "on"}
        disabled={choice === "blocked" || choice === "missing"}
        onChange={async (event) => {
          const asked = event.target.checked;
          const now = await switchAlerts(asked);
          setChosen(now);
          showToast(now === "on" ? "Browser notifications on" : asked ? "Not allowed" : "Browser notifications off");
        }}
      />
    </SettingRow>
  );
}
