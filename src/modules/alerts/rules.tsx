"use client";

import Link from "next/link";
import { useOptimistic, useState } from "react";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { FormPopup, SelectField, Switch, TextField, TickBox } from "@/ui/form";
import { Badge, Neutral } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { saveAlertRule, switchAlert } from "./actions";
import {
  alertName,
  firesWhen,
  limitBox,
  limitPlace,
  roleNames,
  type AlertRule,
  type AlertRulesPage,
  type RoleName,
} from "./alerts";

/** What raises an alert, who hears it and how. */
export function AlertRules({
  rules,
  private_limit,
  may_change,
  maySetNotifications,
}: AlertRulesPage & { maySetNotifications: boolean }) {
  const words = useTerms();
  const [shown, show] = useOptimistic(rules, (now, changed: { type: string; is_on: boolean }) =>
    now.map((rule) => (rule.type === changed.type ? { ...rule, ...changed } : rule)),
  );
  const [saving, save] = useSaving();
  const [edited, edit] = useState<AlertRule>();
  const nameOf = ({ type, limit }: AlertRule) => alertName(type, words, limit);
  return (
    <>
      <PageHead
        title="Alert Rules"
        description="Each alert type has its own on/off, limit, recipients by role, and delivery: instant or the daily digest."
        actions={
          maySetNotifications && (
            <ButtonLink icon="mail" href="/set-notifications">
              Notification settings
            </ButtonLink>
          )
        }
      />
      <Panel title="Alert types" flush>
        <Table
          rows={shown}
          rowKey={({ type }) => type}
          empty="Nothing here yet."
          columns={[
            {
              head: "On",
              cell: (rule) =>
                may_change ? (
                  <Switch
                    label={nameOf(rule)}
                    checked={rule.is_on}
                    disabled={saving}
                    onChange={(event) => {
                      const is_on = event.target.checked;
                      save(
                        () => switchAlert(rule.type, is_on),
                        `${nameOf(rule)} ${is_on ? "on" : "off"}`,
                        () => show({ type: rule.type, is_on }),
                      );
                    }}
                  />
                ) : (
                  <Badge kind={rule.is_on ? "success" : "offline"}>{rule.is_on ? "On" : "Off"}</Badge>
                ),
            },
            { head: "Alert", cell: (rule) => <b>{nameOf(rule)}</b> },
            { head: "Fires when", cell: (rule) => firesWhen(rule, private_limit, words) },
            { head: "Recipients", cell: ({ send_to }) => send_to.map((role) => roleNames[role]).join(", ") },
            {
              head: "Delivery",
              cell: ({ delivery }) =>
                delivery === "instant" ? <Badge kind="danger">Instant</Badge> : <Neutral>Daily digest</Neutral>,
            },
            {
              head: "",
              cell: (rule) =>
                may_change ? (
                  <Button small aria-label={`Edit ${nameOf(rule)}`} onClick={() => edit(rule)}>
                    Edit
                  </Button>
                ) : (
                  "—"
                ),
            },
          ]}
        />
      </Panel>
      {edited && (
        <EditRule
          rule={edited}
          title={`Edit · ${nameOf(edited)}`}
          fires={firesWhen(edited, private_limit, words)}
          onClose={() => edit(undefined)}
        />
      )}
    </>
  );
}

function EditRule(props: { rule: AlertRule; title: string; fires: string; onClose: () => void }) {
  const { type, limit, lowest, highest, send_to, delivery } = props.rule;
  const box = limitBox(type);
  const place = limitPlace[type];
  return (
    <FormPopup
      title={props.title}
      save={(typed) => saveAlertRule(type, typed)}
      done="Alert rule saved"
      onClose={props.onClose}
    >
      {box ? (
        <TextField
          name="limit"
          label={box}
          hint={`${lowest} to ${highest}`}
          type="number"
          min={lowest!}
          max={highest!}
          defaultValue={limit!}
        />
      ) : (
        <p style={{ marginBottom: 12 }}>
          Fires when: {props.fires}.
          {place && (
            <>
              {" "}
              The limit is on <Link href={place.href}>{place.label}</Link>.
            </>
          )}
        </p>
      )}
      <fieldset className="plain" style={{ marginBottom: 12 }}>
        <legend className="small muted" style={{ marginBottom: 4 }}>
          Recipients (roles)
        </legend>
        <div className="stack" style={{ gap: 8 }}>
          {(Object.keys(roleNames) as RoleName[]).map((role) => (
            <TickBox key={role} name={role} label={roleNames[role]} defaultChecked={send_to.includes(role)} />
          ))}
        </div>
      </fieldset>
      <SelectField
        name="delivery"
        label="Delivery"
        options={[
          { value: "instant", label: "Instant" },
          { value: "digest", label: "Daily digest" },
        ]}
        defaultValue={delivery}
      />
      <p className="note">
        Manager is the reporting manager. People in Background mode never get an email or pop-up about their own
        monitoring.
      </p>
    </FormPopup>
  );
}
