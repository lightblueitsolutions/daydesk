"use client";

import { useOptimistic } from "react";
import { alertName } from "@/modules/alerts/alerts";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { SettingRow, Switch } from "@/ui/form";
import { Badge, Neutral } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { switchAlertRule, switchWorkPush } from "./actions";
import type { AlertDelivery } from "./data";

const roles = { manager: "Manager", admin: "Admin", super_admin: "Super Admin" };

export function AlertDeliveries({ alerts, mayChange }: { alerts: AlertDelivery[]; mayChange: boolean }) {
  const words = useTerms();
  const [shown, show] = useOptimistic(alerts, (now, changed: { type: string; is_on: boolean }) =>
    now.map((alert) => (alert.type === changed.type ? { ...alert, ...changed } : alert)),
  );
  const [saving, save] = useSaving();
  // The switch is the alert's own, as on Alert Rules.
  return (
    <Panel title="Alert delivery" flush>
      <Table
        rows={shown}
        rowKey={({ type }) => type}
        empty="Nothing here yet."
        columns={[
          { head: "Alert", cell: ({ type }) => alertName(type, words) },
          { head: "Recipients", cell: ({ send_to }) => send_to.map((role) => roles[role]).join(", ") },
          {
            head: "Email",
            cell: ({ delivery }) =>
              delivery === "instant" ? <Badge kind="danger">Instant</Badge> : <Neutral>Digest</Neutral>,
          },
          {
            head: "In-app",
            cell: ({ type, is_on }) => (
              <Switch
                label={alertName(type, words)}
                checked={is_on}
                disabled={saving || !mayChange}
                onChange={(event) => {
                  const now = event.target.checked;
                  save(
                    () => switchAlertRule(type, now),
                    now
                      ? `${alertName(type, words)} on`
                      : `${alertName(type, words)} off: this alert isn't raised any more`,
                    () => show({ type, is_on: now }),
                  );
                }}
              />
            ),
          },
        ]}
      />
    </Panel>
  );
}

export function OtherNotifications({ workPush }: { workPush: boolean }) {
  const { task } = useTerms();
  const has = useModules();
  const [on, show] = useOptimistic(workPush);
  const [saving, save] = useSaving();
  return (
    <Panel title="Other notifications">
      {has.work && (
        <SettingRow
          title={`${task.One} assigned, @mention, due soon, timesheet to approve`}
          detail="Email can be switched off per person; browser notifications if allowed"
        >
          <Switch
            label={`Browser notifications for ${task.many}`}
            checked={on}
            disabled={saving}
            onChange={(event) => {
              const now = event.target.checked;
              save(
                () => switchWorkPush(now),
                `Browser notifications ${now ? "on" : "off"}`,
                () => show(now),
              );
            }}
          />
        </SettingRow>
      )}
      {has.monitoring && (
        <SettingRow title="Manager daily summary" detail="Managers who switch it on">
          <Badge kind="success">Available</Badge>
        </SettingRow>
      )}
      <SettingRow
        title={has.monitoring ? "Seats waiting, seat request approved" : "Seat request approved"}
        detail="Super Admin"
      >
        <Badge kind="success">On</Badge>
      </SettingRow>
      <SettingRow title="Non-payment reminders and lock" detail="Super Admin; banner in the app">
        <Badge kind="success">On</Badge>
      </SettingRow>
      <SettingRow title="Data export ready" detail="Super Admin">
        <Badge kind="success">On</Badge>
      </SettingRow>
    </Panel>
  );
}
