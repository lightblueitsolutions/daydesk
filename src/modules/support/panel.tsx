"use client";

import { unstable_rethrow } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { SettingRow, Switch } from "@/ui/form";
import { Badge } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { showToast } from "@/ui/toast";
import { switchSupportAccess } from "./actions";

/** `until` is when it ends, in words. Empty while it is off. */
export function SupportAccess({ until }: { until?: string }) {
  const [on, show] = useOptimistic(Boolean(until));
  const [busy, start] = useTransition();
  const change = (next: boolean) =>
    start(async () => {
      show(next);
      const problem = await switchSupportAccess(next).catch((error) => {
        // Moving to the sign-in page also arrives here.
        unstable_rethrow(error);
        return "Couldn't save. Try again.";
      });
      showToast(problem ?? (next ? "Support access on for 24 hours" : "Support access ended"));
    });
  return (
    <Panel title="24-hour support access">
      <SettingRow
        title="Let DayDesk support open screenshots and recordings"
        detail={
          on && until
            ? `On until ${until}. Switch off to end it at once.`
            : "Off. Switch on for 24 hours when support asks."
        }
      >
        <Switch
          label="Support access"
          checked={on}
          disabled={busy}
          onChange={(event) => change(event.target.checked)}
        />
      </SettingRow>
      <SettingRow title="Live view" detail="Never available to DayDesk support">
        <Badge kind="offline">Never</Badge>
      </SettingRow>
    </Panel>
  );
}
