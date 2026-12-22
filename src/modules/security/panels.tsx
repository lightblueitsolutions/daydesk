"use client";

import { unstable_rethrow } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { FormPopup, FormProblem, PageForm, SelectField, SendButton, SettingRow, Switch, TextField } from "@/ui/form";
import { Badge, Tag } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Table } from "@/ui/table";
import { showToast } from "@/ui/toast";
import { saveAutoSignOut, saveRoleTwoFactor, saveWrongPasswordEmail } from "./actions";
import type { RoleTwoFactor, SignInRules } from "./data";

export function TwoFactorByRole(props: { roles: RoleTwoFactor[]; mayChange: boolean; superAdmin: boolean }) {
  const { roles, mayChange, superAdmin } = props;
  const [open, setOpen] = useState<RoleTwoFactor>();
  return (
    <Panel title="Two-factor by role" flush>
      <Table
        rows={roles}
        rowKey={(role) => role.id}
        empty="Nothing here yet."
        columns={[
          { head: "Role", cell: (role) => role.name },
          {
            head: "Two-factor",
            cell: (role) => (
              <Switch
                label={`Two-factor for ${role.name}`}
                checked={role.two_factor !== "off"}
                disabled={!mayChange || (role.base === "super_admin" && !superAdmin)}
                aria-haspopup="dialog"
                onChange={() => setOpen(role)}
              />
            ),
          },
          {
            head: "Why",
            cell: (role) =>
              role.sensitive ? <span className="small muted">On by default: has sensitive rights</span> : "—",
          },
        ]}
      />
      {open && <TwoFactorPopup role={open} page="/set-security" onClose={() => setOpen(undefined)} />}
    </Panel>
  );
}

const choices = [
  { value: "off", label: "Off" },
  { value: "optional", label: "Optional" },
  { value: "mandatory", label: "Mandatory" },
];
const starts = [
  { value: "0", label: "Now" },
  { value: "3", label: "In 3 days" },
  { value: "7", label: "In 7 days" },
  { value: "14", label: "In 14 days" },
];

/** How a role signs in. `page` is where the person comes back to after a fresh code. */
export function TwoFactorPopup({ role, page, onClose }: { role: RoleTwoFactor; page: string; onClose: () => void }) {
  const [choice, setChoice] = useState<string>(role.two_factor);
  const always = role.base === "super_admin";
  return (
    <FormPopup
      title={`Two-factor: ${role.name}`}
      note={`${role.set_up} of ${role.people} ${role.people === 1 ? "user" : "users"} set up`}
      save={(typed) => saveRoleTwoFactor(role.id, page, typed)}
      done="Two-factor saved"
      onClose={onClose}
    >
      {always && <input type="hidden" name="choice" value="mandatory" />}
      <SelectField
        name="choice"
        label="Two-factor"
        options={choices}
        value={choice}
        disabled={always}
        hint={always ? "Super Admin always needs two-factor." : undefined}
        onChange={(event) => setChoice(event.target.value)}
      />
      {choice === "mandatory" && role.two_factor !== "mandatory" ? (
        <SelectField
          name="grace"
          label="Starts"
          options={starts}
          defaultValue="0"
          hint="Until then people see a reminder and can still sign in without it."
        />
      ) : (
        <input type="hidden" name="grace" value="0" />
      )}
      <TextField
        name="days"
        label="Remember a computer for"
        inputMode="numeric"
        maxLength={2}
        defaultValue={String(role.remember_days)}
        hint="Days. 0 asks for a code at every sign-in."
      />
      <SettingRow title="Authenticator app" detail="A code from an app on their phone">
        <Switch label="Authenticator app" name="app" defaultChecked={role.two_factor_app} />
      </SettingRow>
      <SettingRow
        title="Emailed code"
        detail={
          always
            ? "A Super Admin who uses it can't reset a forgotten password by email"
            : "After a password only, because one mailbox can't be both steps"
        }
      >
        <Switch label="Emailed code" name="email" defaultChecked={role.two_factor_email} />
      </SettingRow>
      {choice === "optional" ? (
        <SettingRow title="People may switch it off again" detail="They need a fresh code to do it">
          <Switch
            label="People may switch it off again"
            name="may_turn_off"
            defaultChecked={role.two_factor_may_turn_off}
          />
        </SettingRow>
      ) : (
        role.two_factor_may_turn_off && <input type="hidden" name="may_turn_off" value="on" />
      )}
    </FormPopup>
  );
}

const couldNotSave = (error: unknown) => {
  // Moving to the sign-in page also arrives here.
  unstable_rethrow(error);
  return "Couldn't save. Try again.";
};

export function Passwords({ rules, mayChange }: { rules: SignInRules; mayChange: boolean }) {
  const [sends, show] = useOptimistic(rules.wrong_password_email);
  const [busy, start] = useTransition();
  const title = "Email the account owner after 3 wrong passwords";
  const change = (send: boolean) =>
    start(async () => {
      show(send);
      showToast((await saveWrongPasswordEmail(send).catch(couldNotSave)) ?? "Saved");
    });
  return (
    <Panel title="Passwords">
      <SettingRow title={title} detail="Standard lock-out also applies: 15 minutes after too many tries">
        <Switch
          label={title}
          checked={sends}
          disabled={busy || !mayChange}
          onChange={(event) => change(event.target.checked)}
        />
      </SettingRow>
      <SettingRow title="Backup codes" detail="For a Super Admin's lost phone; each one keeps their own">
        <Badge kind="success">On</Badge>
      </SettingRow>
      <SettingRow title="Sign-in limited to office internet addresses" detail="Version 2">
        <Tag>Later</Tag>
      </SettingRow>
    </Panel>
  );
}

const hourChoices = [1, 2, 4, 8, 12, 24, 72, 168];
const inWords = (hours: number) => {
  const [number, unit] = hours > 24 && hours % 24 === 0 ? [hours / 24, "day"] : [hours, "hour"];
  return `${number} ${unit}${number === 1 ? "" : "s"}`;
};

export function AutoSignOut({ rules }: { rules: SignInRules }) {
  const hours = rules.sign_out_after_hours;
  const at = rules.sign_out_at?.slice(0, 5) ?? "";
  const options = [...new Set([...hourChoices, hours])].sort((one, other) => one - other);
  return (
    <Panel title="Automatic sign-out">
      <PageForm action={saveAutoSignOut} first={{}}>
        {(answer) => (
          <>
            <div className="grid g2" key={`${hours} ${at}`}>
              <SelectField
                name="hours"
                label="After no use for"
                options={options.map((option) => ({ value: String(option), label: inWords(option) }))}
                defaultValue={String(hours)}
                hint="Counts from the last click on any page."
              />
              <TextField
                name="at"
                label="Every day at"
                type="time"
                defaultValue={at}
                hint="On each person's own clock. Leave it empty for no fixed time."
              />
            </div>
            <FormProblem>{answer.problem}</FormProblem>
            <SendButton look="main">Save</SendButton>
          </>
        )}
      </PageForm>
    </Panel>
  );
}
