"use client";

import { useState } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextField } from "@/ui/form";
import { answerSamePc, cancelKey, matchAccount, savePcSetUp } from "./actions";
import { modeWords, ownershipWords, tellApart, usedAs, type Account, type Choices, type PcPage } from "./pc";

const options = (words: Record<string, string>) => Object.entries(words).map(([value, label]) => ({ value, label }));
const nobody = { value: "", label: "— none —" };

const editButton = "edit-set-up";

/** Opens the pop-up in which an Admin says how a PC is used, whose it is and who works on it. */
export function SetUpButton({ pc, choices }: { pc: PcPage; choices: Choices }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button id={editButton} look="main" icon="settings" onClick={() => setOpen(true)}>
        Edit set-up
      </Button>
      {open && <SetUp pc={pc} choices={choices} onClose={() => setOpen(false)} />}
    </>
  );
}

/** For a PC that is lost, sold or broken, or that DayDesk has to leave without a code by email. */
export function CancelKeyButton({ pc }: { pc: PcPage }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon="key" onClick={() => setOpen(true)}>
        Cancel key
      </Button>
      {open && (
        <FormPopup
          title={`Cancel the key of ${pc.number}`}
          note={pc.windowsName}
          save={() => cancelKey({ id: pc.id, number: pc.number })}
          saveLabel="Yes, cancel its key"
          done="Key cancelled · reaches the PC within 1 minute when online"
          danger
          onClose={() => setOpen(false)}
        >
          <p style={{ marginBottom: 12 }}>
            This PC gives back its seat. When it is next online, it stops recording, and DayDesk can be uninstalled on
            it without a code. What it sent before stays. What it hasn&apos;t sent yet is deleted.
          </p>
          <p className="note">This can&apos;t be undone. To use the PC again, uninstall DayDesk and install it anew.</p>
        </FormPopup>
      )}
    </>
  );
}

/** Only a person can say it when some serial numbers are the same and others aren't, as after a new main board. */
export function SamePcButton({ pc, earlier }: { pc: PcPage; earlier: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button small onClick={() => setOpen(true)}>
        Say if it is
      </Button>
      {open && (
        <FormPopup
          title={`Is ${pc.number} the PC that was ${earlier}?`}
          note={pc.windowsName}
          save={(typed) => answerSamePc({ id: pc.id, number: pc.number }, typed)}
          onClose={() => setOpen(false)}
        >
          <SelectField
            name="same"
            label="Is it the same PC?"
            hint={`Look at the PC itself, and at who had ${earlier}. If you aren't sure, choose No.`}
            options={[
              { value: "", label: "— choose —" },
              { value: "yes", label: `Yes, it was ${earlier}` },
              { value: "no", label: "No, it is another PC" },
            ]}
            defaultValue=""
          />
          <p className="note">
            With Yes it gets back the device ID and the history of {earlier}. This can&apos;t be undone.
          </p>
        </FormPopup>
      )}
    </>
  );
}

/** The same from the line that says a PC isn't set up. That line is gone afterwards, so the other button gets the focus. */
export const SetUpNowButton = () => (
  <Button
    small
    onClick={() => {
      const edit = document.getElementById(editButton);
      edit?.focus();
      edit?.click();
    }}
  >
    Set up now
  </Button>
);

function SetUp({ pc, choices, onClose }: { pc: PcPage; choices: Choices; onClose: () => void }) {
  const { location, area } = useTerms();
  const [use, setUse] = useState<string>(pc.use ?? "personal");
  const [ownership, setOwnership] = useState<string>(pc.ownership ?? "company");
  const becomesPrivate = ownership === "employee" && pc.ownership !== "employee";
  const lost = [
    becomesPrivate &&
      (pc.accounts.length > 0 || pc.hardware) &&
      "The other Windows accounts and the hardware details of this PC will be deleted.",
    use !== "multi_user" &&
      pc.accounts.some(({ person }) => person) &&
      "Its Windows accounts will no longer be matched to people.",
  ].filter((words) => typeof words === "string");
  return (
    <FormPopup
      title={`Set up ${pc.number}`}
      note={pc.windowsName}
      save={(typed) => savePcSetUp({ id: pc.id, number: pc.number }, typed)}
      done="Saved · reaches the PC within 1 minute"
      onClose={onClose}
    >
      <input type="hidden" name="was" value={pc.ownership ?? ""} />
      <div className="grid g2">
        <SelectField
          name="use"
          label="PC use"
          hint="Personal: one person. Multi-user: one Windows account per person. Shared: credited to the PC."
          options={options(usedAs)}
          value={use}
          onChange={(event) => setUse(event.target.value)}
        />
        <SelectField
          name="ownership"
          label="Ownership"
          hint="Employee-owned captures only the chosen work accounts."
          options={options(ownershipWords)}
          value={ownership}
          onChange={(event) => setOwnership(event.target.value)}
        />
      </div>
      {/* What doesn't apply is only hidden, so it is still there when the choice changes back. */}
      <div hidden={use !== "personal"}>
        <SelectField
          name="person"
          label="Person"
          hint={`A Personal PC takes its person's ${location.one} and ${area.one}.`}
          options={[
            nobody,
            ...tellApart(choices.people).map(({ id, name, monitored }) => ({
              value: id,
              label: monitored ? name : `${name} (not monitored)`,
            })),
          ]}
          defaultValue={pc.personId ?? ""}
        />
      </div>
      <div hidden={use === "personal"}>
        <SelectField
          name="area"
          label={area.One}
          options={[nobody, ...choices.areas.map(({ id, name }) => ({ value: id, label: name }))]}
          defaultValue={pc.areaId ?? ""}
        />
      </div>
      <div hidden={ownership !== "employee"}>
        <TextField
          name="accounts"
          label="Work Windows accounts"
          hint={`Comma-separated.${pc.ownership === "employee" ? " An account that you take out is deleted here." : ""}`}
          placeholder="e.g. ravi.work"
          autoCapitalize="none"
          spellCheck={false}
          defaultValue={pc.accounts
            .filter(({ work }) => work)
            .map(({ name }) => name)
            .join(", ")}
        />
      </div>
      <div role="status">
        {lost.map((words) => (
          <p key={words} className="note" style={{ marginBottom: 8 }}>
            {words}
          </p>
        ))}
      </div>
      <p className="note">Changes reach the PC within 1 minute when online. No reinstall needed.</p>
    </FormPopup>
  );
}

export function MatchButton(props: { pc: string; account: Account; called: string; choices: Choices }) {
  const { pc, account, called, choices } = props;
  const [open, setOpen] = useState(false);
  // Someone who isn't monitored can still stand here from before.
  const people = tellApart(choices.people).filter(({ id, monitored }) => monitored || id === account.personId);
  return (
    <>
      <Button small aria-label={`${account.person ? "Change" : "Match"} ${called}`} onClick={() => setOpen(true)}>
        {account.person ? "Change" : "Match"}
      </Button>
      {open && (
        <FormPopup
          title={`Match ${called}`}
          save={(typed) => matchAccount({ id: account.id, name: called, pc, matched: account.person !== null }, typed)}
          done="Saved"
          onClose={() => setOpen(false)}
        >
          <SelectField
            name="person"
            label="Person"
            options={[
              nobody,
              ...people.map(({ id, name, mode }) => ({ value: id, label: `${name} · ${modeWords[mode]}` })),
            ]}
            defaultValue={account.personId ?? ""}
          />
          <p className="note">
            Each person gets their own mode on this PC. One person can be tied on many PCs, but only once per PC.
          </p>
        </FormPopup>
      )}
    </>
  );
}
