"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { dayOf } from "@/lib/dates";
import { phoneText } from "@/lib/phone";
import { ScopePicker, type ScopeChoices } from "@/modules/scope/picker";
import { CodeField } from "@/modules/sign-in/forms";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { FormPopup, PasswordField, SelectField, SettingRow, TextField, TickBox, type SaveResult } from "@/ui/form";
import { StatusMark } from "@/ui/marks";
import { useSaving } from "@/ui/saving";
import { showToast } from "@/ui/toast";
import {
  addUser,
  askNewPassword,
  deactivateUser,
  finishNewEmail,
  inviteUser,
  openUser,
  reactivateUser,
  resetTwoFactor,
  saveUser,
  startNewEmail,
} from "./actions";
import type { GivenRole, ListedPerson, PersonDetails } from "./data";
import { modeWords } from "@/modules/activity/day";

export type FormChoices = Omit<ScopeChoices, "people"> & {
  /** Given to those who may change people. */
  roles: GivenRole[];
};
/** What the person who has the form open may do with it. */
export type Reader = {
  mayChange: boolean;
  isSuperAdmin: boolean;
  maySwitchCheck: boolean;
  /** Someone with this right chooses whose apps count as productive, and how. */
  mayChooseProfile: boolean;
  /** Not on preview links, which have no key for it. */
  maySetPassword: boolean;
  timeZone: string;
};

type Option = { value: string; label: string };

/** The choices, with the one that stands there now. It can be something that isn't offered any more. */
const withCurrent = (options: Option[], value: string | null, label: string | null) =>
  value && !options.some((one) => one.value === value) ? [{ value, label: label ?? "" }, ...options] : options;

const areaOptions = ({ places }: FormChoices) =>
  places.flatMap((place) => place.areas.map((area) => ({ value: area.id, label: `${place.name} › ${area.name}` })));

const managerOptions = (users: ListedPerson[], but?: string) => [
  { value: "", label: "Nobody (top of the company)" },
  ...users
    .filter((user) => user.status !== "deactivated" && user.id !== but)
    .map((user) => ({ value: user.id, label: [user.name, user.title].filter(Boolean).join(" · ") })),
];

export function AddUser(props: { users: ListedPerson[]; choices: FormChoices; reader: Reader; onClose: () => void }) {
  const { area } = useTerms();
  const has = useModules();
  const [withPassword, setWithPassword] = useState(false);
  const roles = props.choices.roles.filter((role) => role.may_give);
  return (
    <FormPopup title="Add a user" save={addUser} done="Added" onClose={props.onClose}>
      <div className="grid g2">
        <TextField name="name" label="Full name" autoComplete="off" maxLength={101} />
        <TextField
          name="username"
          label="Username (product-wide)"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={30}
        />
      </div>
      <div className="grid g2">
        <TextField
          name="email"
          label="Email"
          type="email"
          autoComplete="off"
          placeholder={has.monitoring ? "Leave empty for monitored-only people" : undefined}
        />
        <TextField name="mobile" label="Mobile number" type="tel" autoComplete="off" placeholder="+91 98450 00000" />
      </div>
      <div className="grid g3">
        <TextField name="employee_id" label="Employee ID (optional)" autoComplete="off" maxLength={30} />
        <TextField name="title" label="Designation" autoComplete="off" maxLength={120} />
        <SelectField
          name="role_id"
          label="Role"
          options={roles.map((role) => ({ value: role.id, label: role.name }))}
          defaultValue={roles.find((role) => role.is_employee)?.id}
        />
      </div>
      <SelectField name="manager_id" label="Reporting manager" options={managerOptions(props.users)} />
      <SelectField name="area_id" label={`Home ${area.one}`} options={areaOptions(props.choices)} />
      {has.work && <TickBox name="has_work_login" label="Has a Work login (uses a Work seat)" defaultChecked />}
      {props.reader.maySetPassword && (
        <TickBox
          name="password_now"
          label="Set password now"
          checked={withPassword}
          onChange={(event) => setWithPassword(event.target.checked)}
        />
      )}
      {withPassword && (
        <>
          <div className="grid g2" style={{ marginTop: 12 }}>
            <PasswordField
              name="password"
              label="Password"
              autoComplete="new-password"
              hint="8 or more, with A-Z, a-z and 0-9"
            />
            <PasswordField name="again" label="Password again" autoComplete="new-password" />
          </div>
          <TickBox name="must_change" label="Must change password at first sign-in" />
        </>
      )}
    </FormPopup>
  );
}

type Asking = "deactivate" | "place" | "email" | "two-factor" | "password";

export function EditUser(props: {
  person: PersonDetails;
  users: ListedPerson[];
  choices: FormChoices;
  reader: Reader;
  /** Called with the person as they are after a change that leaves the form open. */
  onChanged: (person: PersonDetails) => void;
  onClose: () => void;
}) {
  const { person, users, choices, reader, onClose } = props;
  const { location, area, team, task } = useTerms();
  const has = useModules();
  const [names, setNames] = useState({
    first: person.first_name,
    preferred: person.preferred_name ?? "",
    employee: person.employee_id ?? "",
  });
  const [roleId, setRoleId] = useState(person.role_id);
  const [asking, setAsking] = useState<Asking>();
  const [saving, save] = useSaving();
  const [, startReading] = useTransition();

  const gone = person.status === "deactivated";
  const mayEdit = reader.mayChange && !gone && (reader.isSuperAdmin || !person.is_super_admin);
  const onlySuperAdmin =
    person.is_super_admin &&
    users.every((user) => user.id === person.id || !user.is_super_admin || user.status !== "active");
  const roleMode = choices.roles.find((role) => role.id === roleId)?.mode ?? person.role_mode;
  const hasLogin = person.username !== null;
  const mayChangeEmail = mayEdit && person.signs_in && reader.isSuperAdmin && !person.is_super_admin;

  const readAgain = () =>
    startReading(async () => {
      const answer = await openUser(person.id);
      if (!("problem" in answer)) props.onChanged(answer);
    });
  const saveForm = async (typed: FormData): Promise<SaveResult> => {
    const result = await saveUser(
      { id: person.id, first_name: person.first_name, last_name: person.last_name, has_login: hasLogin },
      typed,
    );
    const mode = typed.has("mode") ? typed.get("mode") || roleMode : (person.mode ?? person.role_mode);
    const changed = mode !== (person.mode ?? person.role_mode);
    return result.ok && changed && person.is_monitored
      ? { ok: true, done: "Saved · mode change reaches the device within 1 minute" }
      : result;
  };

  const placeGone = areaOptions(choices).every((option) => option.value !== person.area_id);
  const leave = gone ? (
    <Button
      disabled={saving}
      onClick={() =>
        placeGone
          ? setAsking("place")
          : save(async () => {
              const result = await reactivateUser(person.id);
              if (result.ok) onClose();
              return result;
            }, "Reactivated")
      }
    >
      Reactivate
    </Button>
  ) : (
    (!person.is_me || onlySuperAdmin) && (
      <Button look="danger" onClick={() => setAsking("deactivate")}>
        Deactivate
      </Button>
    )
  );

  return (
    <>
      <FormPopup
        wide
        title={mayEdit ? `Edit ${person.name}` : person.name}
        note={`User ID ${person.user_number} · never changes`}
        save={saveForm}
        done="Saved"
        readOnly={!mayEdit}
        aside={reader.mayChange && (mayEdit || gone) && leave}
        onClose={onClose}
      >
        <div className="grid g3">
          <TextField
            name="name"
            label="Full name"
            defaultValue={person.name}
            maxLength={101}
            onChange={(event) => setNames({ ...names, first: event.target.value.trim().split(/\s/)[0]! })}
          />
          <TextField
            name="preferred_name"
            label="Preferred name (optional)"
            defaultValue={person.preferred_name ?? ""}
            placeholder={names.first}
            maxLength={30}
            hint={`Shown as "${[names.preferred.trim() || names.first, names.employee.trim()].filter(Boolean).join(" · ")}" in the top bar`}
            onChange={(event) => setNames({ ...names, preferred: event.target.value })}
          />
          <TextField
            name="employee_id"
            label="Employee ID (optional, free text)"
            defaultValue={person.employee_id ?? ""}
            maxLength={30}
            onChange={(event) => setNames({ ...names, employee: event.target.value })}
          />
        </div>
        <div className="grid g3">
          <TextField
            name="email"
            label="Email"
            type="email"
            placeholder={has.monitoring ? "No email needed if monitored only" : undefined}
            hint="For sign-in and email notifications"
            // Once it lets them in, it changes with a code from the new address.
            {...(person.signs_in
              ? { value: person.email ?? "", readOnly: true }
              : { defaultValue: person.email ?? "", autoComplete: "off" })}
            beside={mayChangeEmail && <Button onClick={() => setAsking("email")}>Change</Button>}
          />
          <TextField
            name="mobile"
            label="Mobile number"
            type="tel"
            defaultValue={person.mobile ? phoneText(person.mobile) : ""}
            placeholder="+91 98450 00000"
            hint="For SMS notifications, if SMS is on"
          />
          <TextField name="title" label="Designation" defaultValue={person.title ?? ""} maxLength={120} />
        </div>
        <div className="grid g3">
          <TextField
            name="username"
            label="Username (product-wide)"
            defaultValue={person.username ?? ""}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={30}
          />
          <SelectField
            name="role_id"
            label="Role"
            hint={
              person.is_super_admin
                ? "Super Admin changes hands by a hand-over"
                : person.is_me
                  ? "Someone else has to change your role"
                  : "Roles are added and changed in Role Master"
            }
            options={withCurrent(
              choices.roles.filter((role) => role.may_give).map((role) => ({ value: role.id, label: role.name })),
              person.role_id,
              person.role,
            )}
            value={roleId}
            onChange={(event) => setRoleId(event.target.value)}
            disabled={person.is_me || person.is_super_admin}
          />
          <SelectField
            name="manager_id"
            label="Reporting manager"
            hint='Gets "reporting manager" alerts from rules'
            options={withCurrent(managerOptions(users, person.id), person.manager_id, person.manager)}
            defaultValue={person.manager_id ?? ""}
          />
        </div>
        <div className="grid g3">
          <SelectField
            name="area_id"
            label={`Home ${location.one} and ${area.one}`}
            options={withCurrent(areaOptions(choices), person.area_id, person.area)}
            defaultValue={person.area_id}
          />
          <TickList
            name="team_ids"
            label={team.Many}
            options={choices.teams.map((one) => ({ value: one.id, label: one.name }))}
            ticked={person.team_ids}
          />
          {has.monitoring && (
            <SelectField
              name="mode"
              label="Monitoring mode"
              hint={
                person.is_me
                  ? "You can't change your own monitoring settings"
                  : `Never set per ${team.one}. Switches both ways remotely.`
              }
              options={[
                { value: "", label: `From role (${modeWords[roleMode]})` },
                { value: "interactive", label: "Interactive · for this person" },
                { value: "background", label: "Background · for this person" },
              ]}
              defaultValue={person.mode ?? ""}
              disabled={person.is_me}
            />
          )}
        </div>
        <div className="grid g3">
          {has.monitoring && (
            <TickBox
              name="is_monitored"
              label="Monitored (hidden from monitoring lists if off)"
              defaultChecked={person.is_monitored}
              disabled={person.is_me}
            />
          )}
          {has.work && (
            <TickBox name="has_work_login" label="Has a Work login" defaultChecked={person.has_work_login} />
          )}
          {has.monitoring && has.work && (
            <TickBox
              name="task_check_on"
              label={`${task.One}-vs-activity check (logged)`}
              defaultChecked={person.task_check_on}
              disabled={person.is_me || !reader.maySwitchCheck}
              title={reader.maySwitchCheck ? undefined : "Admins only"}
            />
          )}
        </div>
        {has.monitoring && (
          <div style={{ margin: "8px 0 16px" }}>
            <TickBox
              name="private_time_allowed"
              label="Private time allowed (Interactive only)"
              defaultChecked={person.private_time_allowed}
              disabled={person.is_me}
            />
          </div>
        )}
        {has.monitoring && person.profiles && (
          <div className="grid g3">
            <SelectField
              name="profile_id"
              label="Productivity profile"
              hint={
                person.more_profiles?.length
                  ? `Also named in ${person.more_profiles.join(", ")}. Another choice here takes them off every other one.`
                  : reader.mayChooseProfile
                    ? "For this person alone. It goes before every other profile and counts from today."
                    : "Needs the right to change productivity profiles"
              }
              options={[
                { value: "", label: "None of their own" },
                ...person.profiles.map(({ id, name }) => ({ value: id, label: name })),
              ]}
              defaultValue={person.profile_id ?? ""}
              disabled={!reader.mayChooseProfile}
            />
          </div>
        )}
        <div className="overline" style={{ marginBottom: 8 }}>
          Viewing scope · advanced picker
        </div>
        <p className="small muted" style={{ marginBottom: 8 }}>
          {`A person sees anyone in their ${team.many} OR anything inside this scope. Their role decides what they can do there. No per-person permission exceptions: a different set of rights means a new role.`}
        </p>
        <ScopePicker
          name="scope"
          start={person.scope}
          choices={{
            ...choices,
            people: users.filter((user) => user.status !== "deactivated"),
          }}
          note={`plus everyone in their ${team.many}`}
          readOnly={!mayEdit}
          counted={reader.mayChange}
        />
        {mayEdit && hasLogin && !person.is_me && !person.is_super_admin && (
          <SignInPart person={person} timeZone={reader.timeZone} onAsk={setAsking} onChanged={readAgain} />
        )}
      </FormPopup>
      {asking === "deactivate" &&
        (onlySuperAdmin ? (
          <CantDeactivate onClose={() => setAsking(undefined)} />
        ) : (
          <FormPopup
            title={`Deactivate ${person.name}?`}
            save={() => deactivateUser(person.id)}
            saveLabel="Deactivate"
            danger
            done={`${person.name} deactivated${has.work && person.has_work_login ? " · seat freed" : ""}`}
            onClose={() => setAsking(undefined)}
            onSaved={onClose}
          >
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              <li>The seat frees at once and sign-in stops.</li>
              <li>Their data stays for the retention period.</li>
              {has.monitoring && <li>Their one-person device moves to Unassigned.</li>}
              {has.work && person.has_work_login && <li>{`A running ${task.one} timer stops now.`}</li>}
            </ul>
          </FormPopup>
        ))}
      {asking === "place" && (
        <FormPopup
          title={`Reactivate ${person.name}`}
          save={(typed) => reactivateUser(person.id, String(typed.get("area_id")))}
          saveLabel="Reactivate"
          done="Reactivated"
          onClose={() => setAsking(undefined)}
          onSaved={onClose}
        >
          <p style={{ marginBottom: 12 }}>{person.area} isn&apos;t in use any more. Pick where they belong now.</p>
          <SelectField name="area_id" label={`Home ${area.one}`} options={areaOptions(choices)} />
        </FormPopup>
      )}
      {asking === "email" && (
        <NewEmail
          person={person}
          onClose={() => setAsking(undefined)}
          onSaved={() => {
            setAsking(undefined);
            readAgain();
          }}
        />
      )}
      {asking === "two-factor" && (
        <FormPopup
          title={`Reset two-factor for ${person.name}?`}
          save={() => resetTwoFactor(person.id)}
          saveLabel="Reset"
          danger
          done="Two-factor reset · signed out everywhere"
          onClose={() => setAsking(undefined)}
          onSaved={() => {
            setAsking(undefined);
            readAgain();
          }}
        >
          <p>
            For someone who lost their phone. First make sure that it is really them who asks. They get an email about
            it, and set two-factor up again after their next sign-in if their role needs it.
          </p>
        </FormPopup>
      )}
      {asking === "password" && (
        <FormPopup
          title={`Ask ${person.name} for a new password?`}
          save={() => askNewPassword(person.id)}
          saveLabel="Ask"
          done="They choose a new password at their next sign-in"
          onClose={() => setAsking(undefined)}
        >
          <p>
            They are signed out everywhere. At their next sign-in they choose a new password that nobody else knows. If
            they forgot the one they have, &quot;Forgot password?&quot; on the sign-in page emails them a code. That
            works for 24 hours, so first make sure that it is really them who asks.
          </p>
        </FormPopup>
      )}
    </>
  );
}

/** Several boxes to tick, in a frame that scrolls. */
function TickList({
  name,
  label,
  options,
  ticked,
}: {
  name: string;
  label: string;
  options: Option[];
  ticked: string[];
}) {
  const id = useId();
  return (
    <div className="fld" role="group" aria-labelledby={id}>
      <label id={id}>{label}</label>
      <div className="scopebox" style={{ maxHeight: 110 }}>
        <input type="hidden" name="teams_asked" value="yes" />
        {options.map((option) => (
          <label key={option.value}>
            <input type="checkbox" name={name} value={option.value} defaultChecked={ticked.includes(option.value)} />{" "}
            {option.label}
          </label>
        ))}
        {options.length === 0 && <span className="small muted">Nothing here yet.</span>}
      </div>
      <span className="hint" />
    </div>
  );
}

const secondSteps = { app: "Authenticator app", email: "Emailed code" };
const twoFactorRules = {
  mandatory: "Required for their role",
  optional: "Optional for their role",
  off: "Not used for their role",
};

/** Helps someone who can't get in. */
function SignInPart({
  person,
  timeZone,
  onAsk,
  onChanged,
}: {
  person: PersonDetails;
  timeZone: string;
  onAsk: (what: Asking) => void;
  onChanged: () => void;
}) {
  const [saving, save] = useSaving();
  const { invited_until, two_factor, two_factor_rule } = person;
  const row = (title: string, detail: string, button: ReactNode) => (
    <SettingRow title={title} detail={detail}>
      {button}
    </SettingRow>
  );
  const linkState = !invited_until
    ? "Not sent yet"
    : new Date(invited_until) > new Date()
      ? `The link works until ${dayOf(invited_until, timeZone)}`
      : "The last link has expired";
  return (
    <>
      <div className="overline" style={{ marginTop: 16 }}>
        Sign-in
      </div>
      {!person.signs_in &&
        row(
          "Invitation",
          linkState,
          <Button
            small
            disabled={saving}
            onClick={(event) => {
              const typed = new FormData(event.currentTarget.form!).get("email");
              if (typed !== person.email)
                return showToast("The email address isn't saved yet. Save, and the invitation goes there.");
              save(async () => {
                const result = await inviteUser(person.id);
                onChanged();
                return result;
              }, "Invitation emailed");
            }}
          >
            {invited_until ? "Send a new invitation" : "Send invitation"}
          </Button>,
        )}
      {person.signs_in &&
        row(
          "Password",
          "They choose a new one at their next sign-in",
          <Button small onClick={() => onAsk("password")}>
            Ask for a new one
          </Button>,
        )}
      {person.signs_in &&
        row(
          "Two-factor",
          `${twoFactorRules[two_factor_rule]} · ${two_factor ? secondSteps[two_factor] : "Not set up"}`,
          two_factor && (
            <Button small onClick={() => onAsk("two-factor")}>
              Reset two-factor
            </Button>
          ),
        )}
      {two_factor_rule === "optional" && (
        <div className="grid g3" style={{ marginTop: 8 }}>
          <TickBox name="two_factor_on" label="Needs two-factor" defaultChecked={Boolean(person.two_factor_on)} />
          <TickBox
            name="two_factor_locked"
            label="Can't switch it off themselves"
            defaultChecked={Boolean(person.two_factor_locked)}
          />
        </div>
      )}
    </>
  );
}

function CantDeactivate({ onClose }: { onClose: () => void }) {
  return (
    <Popup title="Can't deactivate" onClose={onClose}>
      <div className="bb">
        <div className="ban danger" role="alert">
          <StatusMark kind="danger" />
          <span>You can&apos;t deactivate the only Super Admin. Hand over first.</span>
        </div>
      </div>
      <div className="bf">
        <Button onClick={onClose}>Close</Button>
        <ButtonLink look="main" href="/set-handover">
          Hand over
        </ButtonLink>
      </div>
    </Popup>
  );
}

/** First the new address, then the code that went to it. */
function NewEmail(props: { person: PersonDetails; onClose: () => void; onSaved: () => void }) {
  const { person, onClose } = props;
  const [sentTo, setSentTo] = useState<string>();
  return sentTo ? (
    <FormPopup
      key="code"
      title="Change email"
      save={(typed) => finishNewEmail(person.id, typed)}
      saveLabel="Change email"
      done="Email changed"
      onClose={onClose}
      onSaved={props.onSaved}
    >
      <p style={{ marginBottom: 12 }}>
        A code is on its way to {sentTo}. Ask {person.name} for it.
      </p>
      <CodeField />
    </FormPopup>
  ) : (
    <FormPopup
      key="address"
      title="Change email"
      save={(typed) => startNewEmail(person.id, typed)}
      saveLabel="Send code"
      done="Code sent"
      onClose={onClose}
      onSaved={(typed) => setSentTo(String(typed.get("new_email")).trim())}
    >
      <TextField
        name="new_email"
        label="New email address"
        type="email"
        autoComplete="off"
        hint="They sign in and get their codes with this address from then on"
      />
    </FormPopup>
  );
}
