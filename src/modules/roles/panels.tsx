"use client";

import { useOptimistic, useState } from "react";
import { TwoFactorPopup } from "@/modules/security/panels";
import type { Leader } from "@/modules/teams/data";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { FormPopup, SelectField, SettingRow, Switch, TextField } from "@/ui/form";
import { Tag } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { allowRole } from "@/modules/ai/actions";
import { aiSaid } from "@/modules/ai/activity";
import { copyRole, deleteRole, renameRole, saveApprover, saveMode, saveRights } from "./actions";
import type { ApproverKind, Role } from "./data";
import { rightRows, says, sensitiveRows, stepsHeld } from "./rights";

type Props = {
  roles: Role[];
  /** What the person who looks may do. They can't hand out more. */
  held: string[];
  superAdmin: boolean;
  /** Given to those who may change roles. */
  leaders?: Leader[];
};
type OpenPopup = "new" | "rename" | "delete" | "two-factor";
type Change = { id: string; now: Partial<Role> };

export function RoleMaster({ roles: saved, held, superAdmin, leaders }: Props) {
  const [roles, show] = useOptimistic(saved, (all: Role[], change: Change) =>
    all.map((role) => (role.id === change.id ? { ...role, ...change.now } : role)),
  );
  const [saving, save] = useSaving();
  const { team } = useTerms();
  const { monitoring, work } = useModules();
  const [chosenId, choose] = useState((saved.find((role) => role.base === "manager") ?? saved[0])?.id);
  const [open, setOpen] = useState<OpenPopup>();
  const role = roles.find((one) => one.id === chosenId) ?? roles[0];
  if (!role) return null;

  const mayChange = Boolean(leaders);
  const mayChangeThis = mayChange && role.base !== "super_admin";
  const change = (of: Role, now: Partial<Role>, work: () => ReturnType<typeof saveMode>, done: string) =>
    save(work, done, () => show({ id: of.id, now }));
  const setRights = (of: Role, give: string[], take: string[], done: string) => {
    const rights = [...of.rights.filter((right) => !take.includes(right)), ...give];
    change(of, { rights }, () => saveRights(of.id, give, take), `${of.name}: ${done} · logged`);
  };
  const close = () => setOpen(undefined);
  const decided = [work && "timesheets", monitoring && "disputes", "seat-free requests"].filter(Boolean).join(", ");
  const approves = decided[0]!.toUpperCase() + decided.slice(1);
  return (
    <>
      <PageHead
        title="Role Master"
        description={`Role decides WHAT a person can do; ${team.many} and viewing scope decide WHERE. All roles are editable defaults.`}
        actions={
          mayChange && (
            <Button look="main" icon="plus" onClick={() => setOpen("new")}>
              New role (copy of…)
            </Button>
          )
        }
      />
      <div className="stack">
        <Chips
          label="Role"
          options={roles.map((one) => [one.id, one.name] as const)}
          chosen={role.id}
          choose={choose}
        />
        <div className="split">
          <Panel title={`${role.name} · permissions`} flush>
            <RightsTable {...{ roles, role, held, mayChange, saving, setRights }} />
            {monitoring && (
              <p className="note" style={{ padding: "8px 12px" }}>
                Employees never see screenshots or check results. Nobody deletes captured data by hand, not even Super
                Admin. Nobody changes their own monitoring settings.
              </p>
            )}
          </Panel>
          <Panel title={`${role.name} · settings`}>
            {monitoring && (
              <SettingRow
                title="Default monitoring mode"
                detail={`People get this unless it is changed for them. Never per ${team.one}.`}
              >
                {mayChangeThis && !role.mine ? (
                  <div className="seg" role="group" aria-label="Default monitoring mode">
                    {modes.map(([mode, name]) => (
                      <button
                        key={mode}
                        type="button"
                        className={role.default_mode === mode ? "on" : undefined}
                        aria-pressed={role.default_mode === mode}
                        disabled={saving}
                        onClick={() =>
                          role.default_mode !== mode &&
                          change(
                            role,
                            { default_mode: mode },
                            () => saveMode(role.id, mode),
                            `${role.name} default mode → ${name}`,
                          )
                        }
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                ) : (
                  <Tag>{modes.find(([mode]) => mode === role.default_mode)![1]}</Tag>
                )}
              </SettingRow>
            )}
            <SettingRow
              title="Two-factor sign-in"
              detail="On by default for Super Admin and roles with sensitive rights"
            >
              <Switch
                label={`Two-factor for ${role.name}`}
                checked={role.twoFactor.two_factor !== "off"}
                disabled={!mayChange || (role.base === "super_admin" && !superAdmin)}
                aria-haspopup="dialog"
                onChange={() => setOpen("two-factor")}
              />
            </SettingRow>
            <SettingRow
              title="Approver for this role"
              detail={`${approves}. If the approver is away, anyone in that approver role can act.`}
            >
              {leaders && mayChangeThis ? (
                <ApproverChoice
                  {...{ role, leaders, saving }}
                  choose={(approver) =>
                    change(
                      role,
                      { approver },
                      () => saveApprover(role.id, approver.kind, approver.person_id),
                      "Approver saved",
                    )
                  }
                />
              ) : (
                <Tag>{approverWords(role.approver)}</Tag>
              )}
            </SettingRow>
            {!role.approver && <p className="note">{noApprover}</p>}
            <SettingRow title="AI connector (MCP)" detail="Each user can connect their own AI assistant; audited">
              {mayChange ? (
                <Switch
                  label={`AI connector for ${role.name}`}
                  checked={role.ai}
                  disabled={!mayChangeThis || saving}
                  onChange={({ target }) =>
                    change(
                      role,
                      { ai: target.checked },
                      () => allowRole("/set-roles", role.id, target.checked),
                      aiSaid(target.checked),
                    )
                  }
                />
              ) : (
                <Tag>{role.ai ? "On" : "Off"}</Tag>
              )}
            </SettingRow>
            <SettingRow title="People with this role" detail={peopleWords(role)}>
              {null}
            </SettingRow>
            {mayChangeThis && (
              <div className="row" style={{ marginTop: 12 }}>
                <span className="sp" />
                <Button onClick={() => setOpen("rename")}>Rename</Button>
                <Button look="danger" onClick={() => setOpen("delete")}>
                  Delete
                </Button>
              </div>
            )}
          </Panel>
        </div>
      </div>
      {open === "new" && <NewRole roles={roles} onClose={close} choose={choose} />}
      {open === "two-factor" && <TwoFactorPopup role={role.twoFactor} page="/set-roles" onClose={close} />}
      {open === "rename" && (
        <FormPopup
          title={`Rename ${role.name}`}
          save={(typed) => renameRole(role.id, typed)}
          done="Renamed"
          onClose={close}
        >
          <TextField name="name" label="Name" defaultValue={role.name} maxLength={120} />
        </FormPopup>
      )}
      {open === "delete" && (
        <FormPopup
          title={`Delete ${role.name}?`}
          save={() => deleteRole(role.id)}
          saveLabel="Delete"
          done="Role deleted"
          danger
          onClose={close}
        >
          <p>Delete this role? This only works when nobody has it.</p>
        </FormPopup>
      )}
    </>
  );
}

const modes = [
  ["interactive", "Interactive"],
  ["background", "Background"],
] as const;

const noApprover = "No approver is set for this role.";

const kinds: [Exclude<ApproverKind, "person">, string][] = [
  ["reporting_manager", "Reporting manager"],
  ["super_admin", "Any Super Admin"],
  ["admin", "Any Admin"],
  ["manager", "Any Manager"],
];
const approverWords = (approver: Role["approver"]) =>
  approver ? (approver.person ?? kinds.find(([kind]) => kind === approver.kind)?.[1] ?? "") : "Nobody";

const peopleWords = ({ people, people_count }: Role) => {
  if (!people_count) return "Nobody yet";
  const more = people_count - people.length;
  return [people.join(", "), more > 0 && `${more} more`].filter(Boolean).join(" and ");
};

function ApproverChoice(props: {
  role: Role;
  leaders: Leader[];
  saving: boolean;
  choose: (approver: NonNullable<Role["approver"]>) => void;
}) {
  const { approver } = props.role;
  const people = props.leaders.map(({ id, name, role }) => ({ id, name: `${name} (${role})` }));
  // Someone who has left stays on the list until another is picked. Anyone in their role can act meanwhile.
  if (approver?.person_id && !people.some(({ id }) => id === approver.person_id))
    people.push({ id: approver.person_id, name: approver.person ?? "" });
  return (
    <select
      className="inp"
      style={{ width: "auto", maxWidth: 148 }}
      aria-label="Approver for this role"
      disabled={props.saving}
      value={approver ? (approver.person_id ?? approver.kind) : ""}
      onChange={({ target }) => {
        const person = people.find(({ id }) => id === target.value);
        props.choose(
          person
            ? { kind: "person", person_id: person.id, person: person.name }
            : { kind: target.value as ApproverKind, person_id: null, person: null },
        );
      }}
    >
      {!approver && (
        <option value="" disabled>
          Nobody
        </option>
      )}
      {kinds.map(([kind, name]) => (
        <option key={kind} value={kind}>
          {name}
        </option>
      ))}
      {people.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}

function RightsTable(props: {
  roles: Role[];
  role: Role;
  held: string[];
  mayChange: boolean;
  saving: boolean;
  setRights: (of: Role, give: string[], take: string[], done: string) => void;
}) {
  const { roles, role: chosen, mayChange, saving, setRights } = props;
  const words = useTerms();
  // The Super Admin has every right there is, so a row that they don't have belongs to a module the company hasn't bought.
  const all = new Set(roles.flatMap((role) => (role.base === "super_admin" ? role.rights : [])));
  const rows = rightRows.filter((row) => row.steps.every((step) => step.rights.every((right) => all.has(right))));
  const guarded = sensitiveRows.filter(({ right }) => all.has(right));
  const mayGive = (rights: string[]) => rights.every((right) => props.held.includes(right));
  const notHeld = "You can only give or take rights that you have yourself";

  const ordinary = (row: (typeof rightRows)[number], name: string, role: Role) => {
    const level = stepsHeld(row, role.rights);
    const steps = row.steps.slice(0, role.base === "super_admin" ? undefined : stepsHeld(row, role.can_have));
    const now = level ? says(row.steps[level - 1]!, role.base) : "—";
    if (role !== chosen || !mayChange || role.base === "super_admin" || !steps.length)
      return <span className={level ? "yes" : "no"}>{now}</span>;
    const label = `${name} for ${role.name}`;
    const open = mayGive(steps.flatMap((step) => step.rights));
    const reach = (to: number) =>
      setRights(
        role,
        steps
          .slice(0, to)
          .flatMap((step) => step.rights)
          .filter((right) => !role.rights.includes(right)),
        steps
          .slice(to)
          .flatMap((step) => step.rights)
          .filter((right) => role.rights.includes(right)),
        "rights saved",
      );
    return steps.length === 1 ? (
      <Switch
        label={label}
        checked={level > 0}
        disabled={saving || !open}
        onChange={(event) => reach(event.target.checked ? 1 : 0)}
      />
    ) : (
      <select
        className="inp"
        style={{ width: "auto" }}
        aria-label={label}
        title={open ? undefined : notHeld}
        value={level}
        disabled={saving || !open}
        onChange={(event) => reach(Number(event.target.value))}
      >
        <option value={0}>—</option>
        {steps.map((step, place) => (
          <option key={step.says} value={place + 1}>
            {says(step, role.base)}
          </option>
        ))}
      </select>
    );
  };

  const sensitive = ({ name, right }: (typeof sensitiveRows)[number], role: Role) => {
    if (role.base === "super_admin") return <span className="yes">Yes</span>;
    if (!role.can_have.includes(right)) return <span className="no">—</span>;
    const on = role.rights.includes(right);
    if (!mayChange) return <span className={on ? "yes" : "no"}>{on ? "On" : "Off"}</span>;
    return (
      <Switch
        label={`${name} for ${role.name}`}
        checked={on}
        disabled={saving || !mayGive([right])}
        onChange={({ target }) =>
          setRights(
            role,
            target.checked ? [right] : [],
            target.checked ? [] : [right],
            `${name} ${target.checked ? "on" : "off"}`,
          )
        }
      />
    );
  };

  return (
    <div className="scroll" tabIndex={0} role="region" aria-label="Rights of each role">
      <table className="t mx">
        <thead>
          <tr>
            <th scope="col">Right</th>
            {roles.map((role) => (
              <th scope="col" key={role.id} className={role === chosen ? "sel" : undefined}>
                {role.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const name = typeof row.name === "string" ? row.name : row.name(words);
            return (
              <tr key={name}>
                <td data-l="Right">{name}</td>
                {roles.map((role) => (
                  <td key={role.id} data-l={role.name}>
                    {ordinary(row, name, role)}
                  </td>
                ))}
              </tr>
            );
          })}
          {guarded.length > 0 && (
            <tr>
              <td colSpan={roles.length + 1} style={{ background: "var(--surface-sunken)" }}>
                <b className="overline">Sensitive rights ★ · off by default except Super Admin</b>
              </td>
            </tr>
          )}
          {guarded.map((row) => (
            <tr key={row.right}>
              <td data-l="Right">★ {row.name}</td>
              {roles.map((role) => (
                <td key={role.id} data-l={role.name}>
                  {sensitive(row, role)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NewRole({ roles, onClose, choose }: { roles: Role[]; onClose: () => void; choose: (id: string) => void }) {
  const origins = roles.filter((role) => role.base !== "super_admin");
  return (
    <FormPopup
      title="New role"
      save={async (typed) => {
        const result = await copyRole(typed);
        if (result.ok) choose(result.answer);
        return result;
      }}
      done="Role created"
      onClose={onClose}
    >
      <TextField name="name" label="Name" placeholder="e.g. Shift Lead" maxLength={120} />
      <SelectField
        name="from"
        label="Copy rights from"
        options={origins.map((role) => ({ value: role.id, label: role.name }))}
      />
    </FormPopup>
  );
}
