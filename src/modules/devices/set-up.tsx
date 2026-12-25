"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextField, TickBox } from "@/ui/form";
import { answerSameDevice, cancelKey, matchAccount, saveDeviceDetails, saveDeviceSetUp } from "./actions";
import {
  formChoices,
  formWords,
  longestDescription,
  modeWords,
  monitoredChoices,
  monitoredWords,
  onlySelected,
  ownershipWords,
  setUpNotes,
  shortName,
  tellApart,
  usedAs,
  type Account,
  type Choices,
  type DevicePage,
} from "./device";
import { deviceNumber, longestNumber } from "./number";

const options = (words: Record<string, string>) => Object.entries(words).map(([value, label]) => ({ value, label }));
const nobody = { value: "", label: "— none —" };

const editButton = "edit-set-up";

/** Opens the pop-up in which an Admin says whose a device is, who uses it, and which of its Windows accounts are monitored. */
export function SetUpButton({ device, choices }: { device: DevicePage; choices: Choices }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button id={editButton} look="main" icon="settings" onClick={() => setOpen(true)}>
        Edit set-up
      </Button>
      {open && <SetUp device={device} choices={choices} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Opens the pop-up for what an Admin says of a device: its number, a description, and desktop or laptop. */
export function DetailsButton({ device }: { device: DevicePage }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  // Nothing of the hardware is collected from an employee's own device, so there it is only what an Admin says.
  const told = device.hardware?.form;
  const unsaid =
    device.ownership === "employee" ? "Not set" : `As detected: ${told ? formWords[told] : "not known yet"}`;
  return (
    <>
      <Button small onClick={() => setOpen(true)}>
        Edit details
      </Button>
      {open && (
        <FormPopup
          title={`Details of ${device.number}`}
          note={device.windowsName}
          save={(typed) => saveDeviceDetails({ id: device.id, number: device.number }, typed)}
          onClose={() => setOpen(false)}
          onSaved={(typed) => {
            setOpen(false);
            const number = deviceNumber(String(typed.get("number")));
            if (number && number !== device.number) router.replace(`/device-${number}`);
          }}
        >
          <TextField
            name="number"
            label="Device name"
            hint={`Such as DEV-003 or LAB-01, up to ${longestNumber} letters, digits and hyphens. A link with the earlier name still leads here, until another device gets that name. The 16-digit device ID never changes.`}
            maxLength={longestNumber}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            defaultValue={device.number}
          />
          <TextField
            name="description"
            label="Description"
            hint="Where it stands or what it is for, in your own words."
            placeholder="e.g. Front desk, billing"
            maxLength={longestDescription}
            defaultValue={device.description ?? ""}
          />
          {device.type === "computer" && (
            <SelectField
              name="form"
              label="Desktop or laptop"
              options={[{ value: "", label: unsaid }, ...options(formChoices)]}
              defaultValue={device.formSet ?? ""}
            />
          )}
        </FormPopup>
      )}
    </>
  );
}

/** For a device that is lost, sold or broken, or that DayDesk has to leave without a code by email. */
export function CancelKeyButton({ device }: { device: DevicePage }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon="key" onClick={() => setOpen(true)}>
        Cancel key
      </Button>
      {open && (
        <FormPopup
          title={`Cancel the key of ${device.number}`}
          note={device.windowsName}
          save={() => cancelKey({ id: device.id, number: device.number })}
          saveLabel="Yes, cancel its key"
          done="Key cancelled · reaches the device within 1 minute when online"
          danger
          onClose={() => setOpen(false)}
        >
          <p style={{ marginBottom: 12 }}>
            This device gives back its seat. When it is next online, it stops recording, and DayDesk can be uninstalled
            on it without a code. What it sent before stays. What it hasn&apos;t sent yet is deleted.
          </p>
          <p className="note">
            This can&apos;t be undone. To use the device again, uninstall DayDesk and install it anew.
          </p>
        </FormPopup>
      )}
    </>
  );
}

/** Only a person can say it when some serial numbers are the same and others aren't, as after a new main board. */
export function SameDeviceButton({ device, earlier }: { device: DevicePage; earlier: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button small onClick={() => setOpen(true)}>
        Say if it is
      </Button>
      {open && (
        <FormPopup
          title={`Is ${device.number} the device that was ${earlier}?`}
          note={device.windowsName}
          save={(typed) => answerSameDevice({ id: device.id, number: device.number }, typed)}
          onClose={() => setOpen(false)}
        >
          <SelectField
            name="same"
            label="Is it the same device?"
            hint={`Look at the device itself, and at who had ${earlier}. If you aren't sure, choose No.`}
            options={[
              { value: "", label: "— choose —" },
              { value: "yes", label: `Yes, it was ${earlier}` },
              { value: "no", label: "No, it is another device" },
            ]}
            defaultValue=""
          />
          <p className="note">
            With Yes it gets back the device ID, the number and the history of {earlier}. This can&apos;t be undone.
          </p>
        </FormPopup>
      )}
    </>
  );
}

/** The same from the line that says a device isn't set up. That line is gone afterwards, so the other button gets the focus. */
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

function SetUp({ device, choices, onClose }: { device: DevicePage; choices: Choices; onClose: () => void }) {
  const { location, area } = useTerms();
  const [use, setUse] = useState<string>(device.use ?? "personal");
  const [ownership, setOwnership] = useState<string>(device.ownership ?? "company");
  const [wanted, setWanted] = useState(onlySelected(device) ? "selected" : "all");
  const offered = monitoredChoices(ownership, use);
  // The other two answers can leave only one choice. What was wanted before is back once they allow it again.
  const monitored = offered.find((one) => one === wanted) ?? offered[0]!;
  const selected = monitored === "selected";
  const told = setUpNotes(device, { use, ownership, monitored }, choices.seatFree);
  return (
    <FormPopup
      title={`Set up ${device.number}`}
      note={device.windowsName}
      save={(typed) => saveDeviceSetUp({ id: device.id, number: device.number }, typed)}
      done="Saved · reaches the device within 1 minute"
      onClose={onClose}
    >
      <input type="hidden" name="was" value={device.ownership ? (onlySelected(device) ? "selected" : "all") : ""} />
      <div className="grid g2">
        <SelectField
          name="ownership"
          label="Ownership"
          hint="Who owns the device. The notice on it says so."
          options={options(ownershipWords)}
          value={ownership}
          onChange={(event) => setOwnership(event.target.value)}
        />
        <SelectField
          name="use"
          label="Used by"
          hint="One person: always the same one. Several people: one Windows account per person. Shared: credited to the device."
          options={options(usedAs)}
          value={use}
          onChange={(event) => setUse(event.target.value)}
        />
      </div>
      {/* What doesn't apply is only hidden, so it is still there when the choice changes back. */}
      <div hidden={use !== "personal"}>
        <SelectField
          name="person"
          label="Person"
          hint={`A one-person device takes its person's ${location.one} and ${area.one}.`}
          options={[
            nobody,
            ...tellApart(choices.people).map(({ id, name, monitored }) => ({
              value: id,
              label: monitored ? name : `${name} (not monitored)`,
            })),
          ]}
          defaultValue={device.personId ?? ""}
        />
      </div>
      <div hidden={use === "personal"}>
        <SelectField
          name="area"
          label={area.One}
          options={[nobody, ...choices.areas.map(({ id, name }) => ({ value: id, label: name }))]}
          defaultValue={device.areaId ?? ""}
        />
      </div>
      <SelectField
        name="monitored"
        label="Monitored accounts"
        hint={
          selected
            ? `Nothing is recorded in any other account, not even its name.${ownership === "employee" ? " An employee's own device never has all its accounts monitored." : ""}`
            : `Every Windows account on this device, also one that is made later.${use === "shared" ? " A shared device of the company always has all of them monitored." : ""}`
        }
        options={offered.map((value) => ({ value, label: monitoredWords[value] }))}
        value={monitored}
        onChange={(event) => setWanted(event.target.value)}
      />
      <div hidden={!selected}>
        {device.accounts.length > 0 && (
          <fieldset className="plain" style={{ marginBottom: 12 }}>
            <legend className="small muted" style={{ marginBottom: 4 }}>
              Windows accounts to monitor
            </legend>
            <div className="stack" style={{ gap: 8 }}>
              {device.accounts.map(({ id, name, work, person }) => (
                <TickBox
                  key={id}
                  name={`account-${id}`}
                  label={shortName(name, device.accounts)}
                  defaultChecked={work || (!onlySelected(device) && person !== null)}
                />
              ))}
            </div>
          </fieldset>
        )}
        <TextField
          name="accounts"
          label="Add accounts by name"
          hint={
            device.accounts.length > 0
              ? "Only for accounts that aren't in the list above. Comma-separated."
              : "The names as Windows has them. Comma-separated."
          }
          placeholder="e.g. ravi.work"
          autoCapitalize="none"
          spellCheck={false}
        />
      </div>
      <div role="status">
        {told.map((words) => (
          <p key={words} className="note" style={{ marginBottom: 8 }}>
            {words}
          </p>
        ))}
      </div>
      <p className="note">Changes reach the device within 1 minute when online. No reinstall needed.</p>
    </FormPopup>
  );
}

export function MatchButton(props: { device: string; account: Account; called: string; choices: Choices }) {
  const { device, account, called, choices } = props;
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
          save={(typed) =>
            matchAccount({ id: account.id, name: called, device, matched: account.person !== null }, typed)
          }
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
            Each person gets their own mode on this device. One person can be tied on many devices, but only once per
            device.
          </p>
        </FormPopup>
      )}
    </>
  );
}
