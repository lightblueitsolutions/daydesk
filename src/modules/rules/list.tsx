"use client";

import { useOptimistic, useState } from "react";
import { momentOf } from "@/lib/dates";
import { count } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { ButtonLink } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { Figures } from "@/ui/figures";
import { Switch } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Badge, type Mark } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { switchRule } from "./actions";
import {
  newRule,
  ruleAddress,
  ruleTypes,
  sentence,
  validWords,
  type ListedRule,
  type Rule,
  type RulesPage,
} from "./rules";

/** Devices that a rule names count along: a shared one has nobody to count. */
function coveredWords({ people, scope }: ListedRule) {
  const devices = scope.filter(({ kind, side }) => kind === "device" && side === "include").length;
  return [
    (people > 0 || !devices) && count(people, "person", "people"),
    devices > 0 && count(devices, "device", "devices"),
  ]
    .filter(Boolean)
    .join(" and ");
}

const states: Record<Rule["state"], [Mark, string]> = {
  active: ["success", "Active"],
  off: ["offline", "Off"],
  expired: ["offline", "Expired"],
};
type Shown = "all" | Rule["state"];
const filters: [Shown, string][] = [
  ["all", "All"],
  ["active", "Active"],
  ["off", "Off"],
  ["expired", "Expired"],
];

const AddRule = () => (
  <ButtonLink look="main" icon="plus" href={newRule}>
    New rule
  </ButtonLink>
);

export const RulesHead = ({ mayChange }: { mayChange?: boolean }) => (
  <PageHead
    title="Rules"
    description="Each rule watches for one thing on the device and then captures, warns, blocks or notifies. Changes reach devices within 1 minute."
    actions={mayChange && <AddRule />}
  />
);

/** Every rule of the company, the newest first (S70). */
export function Rules({ page, timeZone }: { page: RulesPage; timeZone: string }) {
  const { may_change, figures, yesterday } = page;
  const words = useTerms();
  const [shown, show] = useState<Shown>("all");
  const [rules, turn] = useOptimistic(page.rules, (now, changed: Pick<Rule, "id" | "is_on" | "state">) =>
    now.map((rule) => (rule.id === changed.id ? { ...rule, ...changed } : rule)),
  );
  const [saving, save] = useSaving();
  const add = may_change && <AddRule />;
  const head = <RulesHead mayChange={may_change} />;
  if (!page.rules.length)
    return (
      <>
        {head}
        <div className="empty">
          No rules yet. Rules warn, block, capture or notify when something happens on a device.
          {add && <p style={{ marginTop: 12 }}>{add}</p>}
        </div>
      </>
    );

  const { waiting, waiting_devices } = figures;
  return (
    <>
      {head}
      <div className="stack">
        <Figures
          figures={[
            { label: "Active rules", value: figures.active, mark: "success" },
            {
              label: "Fired yesterday",
              value: yesterday.fired,
              mark: "offline",
              note: [
                count(yesterday.shots, "screenshot"),
                count(yesterday.clips, "recording"),
                count(yesterday.notices, "notice"),
              ].join(" · "),
            },
            { label: "Off or expired", value: figures.not_active, mark: "offline" },
            {
              label: "Devices waiting for an update",
              value: waiting,
              mark: "offline",
              note:
                waiting > 0 &&
                `${waiting_devices.join(", ")}${waiting > waiting_devices.length ? ` and ${waiting - waiting_devices.length} more` : ""} ${waiting === 1 ? "is" : "are"} offline`,
            },
          ]}
        />
        <Chips label="Show" options={filters} chosen={shown} choose={show} />
        <Panel title="Rules" flush>
          <Table
            rows={rules.filter(({ state }) => shown === "all" || state === shown)}
            rowKey={({ id }) => id}
            href={({ number }) => ruleAddress(number)}
            linkIn="Rule"
            empty="No rules match this filter."
            columns={[
              {
                head: "On",
                cell: (rule) =>
                  may_change && rule.state !== "expired" ? (
                    <Switch
                      label={`${rule.name} on`}
                      checked={rule.is_on}
                      disabled={saving}
                      onChange={(event) => {
                        const is_on = event.target.checked;
                        save(
                          () => switchRule(rule.id, is_on),
                          is_on ? "Rule on · reaches devices within 1 minute" : "Rule off",
                          () => turn({ id: rule.id, is_on, state: is_on ? "active" : "off" }),
                        );
                      }}
                    />
                  ) : (
                    <Badge kind={states[rule.state][0]}>{states[rule.state][1]}</Badge>
                  ),
              },
              {
                head: "Rule",
                wrap: true,
                cell: (rule) => (
                  <>
                    <b>{rule.name}</b> {rule.actions.trial && <Badge kind="warning">On trial</Badge>}
                    <br />
                    <span className="small muted">{sentence(rule, words)}</span>
                  </>
                ),
              },
              {
                head: "Type",
                cell: ({ type }) => (
                  <span className="row nw">
                    <Icon name={ruleTypes[type][1]} size={14} /> {ruleTypes[type][0]}
                  </span>
                ),
              },
              { head: "Applies to", cell: coveredWords },
              { head: "Valid", cell: validWords },
              {
                head: "Last fired",
                cell: ({ last_fired_at, last_fired_for }) => (
                  <span className="small">
                    {last_fired_at
                      ? [momentOf(last_fired_at, timeZone).replace(/ \d{4},/, ""), last_fired_for]
                          .filter(Boolean)
                          .join(" · ")
                      : "Never"}
                  </span>
                ),
              },
            ]}
          />
        </Panel>
        <p className="note">
          Background mode: &quot;Warn&quot; and &quot;Notify the employee&quot; are skipped silently. Devices with
          private accounts, such as Employee-owned ones: actions run only inside the work account.
        </p>
      </div>
    </>
  );
}
