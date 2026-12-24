"use client";

import { useOptimistic, useState } from "react";
import { kindOfUse } from "@/modules/devices/device";
import { useTerms } from "@/modules/words/context";
import type { Words } from "@/modules/words/words";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, SettingRow, Switch } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Badge, Neutral } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { removeCapture, saveCapture, saveLiveSound, saveLogSwitch } from "./actions";
import {
  every,
  frequencies,
  nameAmong,
  switchNames,
  type CaptureChoice,
  type CaptureSetting,
  type CaptureSettings,
  type Level,
  type Switches,
  type Use,
} from "./capture";

const levelWords = ({ location }: Words): Record<Level, string> => ({
  person: "1 · Person or device",
  device: "1 · Person or device",
  role: "2 · Role",
  location: `3 · ${location.One}`,
  company: "4 · Company default",
});
type Open = { kind: "new" } | { kind: "edit" | "remove"; setting: CaptureSetting };

/** Every setting in the order in which it wins. */
export function CaptureSettingsPage({ settings, choices, switches }: CaptureSettings & { switches: Switches }) {
  const terms = useTerms();
  const { location, team } = terms;
  const [open, setOpen] = useState<Open>();
  const close = () => setOpen(undefined);
  const levels = levelWords(terms);
  const nameOf = (setting: CaptureSetting) =>
    nameAmong(setting, settings) ?? `${kindOfUse[setting.target as Use]} devices`;
  return (
    <>
      <PageHead
        title="Capture Settings"
        description={`Order used: person or device → role → ${location.one} → company default for how the device is used. Never by ${team.one}, because people move between ${team.many}.`}
        actions={
          choices && (
            <Button look="main" icon="plus" onClick={() => setOpen({ kind: "new" })}>
              Add an override
            </Button>
          )
        }
      />
      <div className="stack">
        <div className="ban info">
          <Icon name="layers" />
          <span className="sp">
            {`Example: a person's own setting comes before the one of the device, their role, their ${location.one} and the company default.`}
          </span>
        </div>
        <Panel title="Settings in order of priority" flush>
          <Table
            rows={settings}
            rowKey={({ level, target }) => level + target}
            empty="Nothing here yet."
            columns={[
              { head: "Level", cell: ({ level }) => levels[level] },
              { head: "Who or what", cell: nameOf },
              {
                head: "Screenshots",
                cell: ({ minutes, off }) =>
                  off ? <Badge kind="offline">Screenshots off</Badge> : <span className="mono">{every(minutes)}</span>,
              },
              { head: "Blur", cell: ({ blur }) => (blur ? <Neutral>Blur on</Neutral> : "—") },
              ...(choices
                ? [
                    {
                      head: "",
                      cell: (setting: CaptureSetting) =>
                        setting.own ? (
                          <span className="subtle">Your own</span>
                        ) : (
                          <span className="row">
                            <Button small onClick={() => setOpen({ kind: "edit", setting })}>
                              Edit
                            </Button>
                            {setting.level !== "company" && (
                              <Button small look="quiet" onClick={() => setOpen({ kind: "remove", setting })}>
                                Remove
                              </Button>
                            )}
                          </span>
                        ),
                    },
                  ]
                : []),
            ]}
          />
        </Panel>
        <Panel title="Other capture switches (company)">
          <CompanySwitches
            switches={switches}
            mayChange={Boolean(choices)}
            words={{
              clipboard: [
                switchNames.clipboard,
                "Time, person, device and copied text up to 1,000 characters. Off by default.",
              ],
              location: [
                switchNames.location,
                "From the network, first activity to midnight, every 4 hours. Off by default.",
              ],
              live_sound: [
                "Sound of the computer in live view",
                "Live view only, starts muted. Never in recordings, never the microphone.",
              ],
            }}
          />
        </Panel>
      </div>
      {open?.kind === "new" && <NewSetting choices={choices ?? []} onClose={close} />}
      {open?.kind === "edit" && (
        <FormPopup
          title="Edit capture setting"
          note={nameOf(open.setting)}
          save={(typed) => {
            typed.set("level", open.setting.level);
            typed.set("target", open.setting.target);
            return saveCapture(typed, false);
          }}
          done={saved}
          onClose={close}
        >
          <Shots {...open.setting} />
        </FormPopup>
      )}
      {open?.kind === "remove" && (
        <FormPopup
          title={`Remove the setting of ${nameOf(open.setting)}?`}
          save={() => removeCapture(open.setting.level, open.setting.target)}
          saveLabel="Remove"
          done="Removed · reaches devices within 1 minute"
          danger
          onClose={close}
        >
          <p>The next setting in the order is used instead.</p>
        </FormPopup>
      )}
    </>
  );
}

export const OnOff = ({ isOn }: { isOn: boolean }) => (
  <Badge kind={isOn ? "success" : "offline"}>{isOn ? "On" : "Off"}</Badge>
);

const inOrder = ["clipboard", "location", "live_sound"] as const;

/** The switches that hold for the whole company. Each one saves at once. `words` are a title and a line about it. */
export const CompanySwitches = (props: {
  switches: Switches;
  mayChange: boolean;
  words: Record<keyof Switches, [title: string, about: string]>;
}) =>
  inOrder.map((key) => (
    <SettingRow key={key} title={props.words[key][0]} detail={props.words[key][1]}>
      {props.mayChange ? (
        <CompanySwitch which={key} isOn={props.switches[key]} />
      ) : (
        <OnOff isOn={props.switches[key]} />
      )}
    </SettingRow>
  ));

function CompanySwitch({ which, isOn }: { which: keyof Switches; isOn: boolean }) {
  const [saving, save] = useSaving();
  const [shown, show] = useOptimistic(isOn);
  return (
    <Switch
      label={switchNames[which]}
      checked={shown}
      disabled={saving}
      onChange={({ target: { checked } }) =>
        save(
          () => (which === "live_sound" ? saveLiveSound(checked) : saveLogSwitch(which, checked)),
          `${switchNames[which]} switched ${checked ? "on" : "off"}`,
          () => show(checked),
        )
      }
    />
  );
}

const saved = "Saved · reaches devices within 1 minute";

function NewSetting({ choices, onClose }: { choices: CaptureChoice[]; onClose: () => void }) {
  const { location } = useTerms();
  const [group, setGroup] = useState("person");
  const inGroup = choices.filter(({ level }) => (level === "device" ? "person" : level) === group);
  // People first, then devices.
  const options = [
    ...inGroup.filter(({ level }) => level !== "device"),
    ...inGroup.filter(({ level }) => level === "device"),
  ].map((choice) => ({ value: `${choice.level}:${choice.target}`, label: nameAmong(choice, inGroup)! }));
  return (
    <FormPopup
      title="Add an override"
      save={async (typed) => {
        const [level, target] = String(typed.get("who") ?? "").split(":");
        if (!level || !target) return { ok: false, fields: { who: "Everyone and everything here has a setting." } };
        typed.set("level", level);
        typed.set("target", target);
        return saveCapture(typed, true);
      }}
      done={saved}
      onClose={onClose}
    >
      <SelectField
        name="group"
        label="Level"
        options={[
          { value: "person", label: "Person or device" },
          { value: "role", label: "Role" },
          { value: "location", label: location.One },
        ]}
        value={group}
        onChange={(event) => setGroup(event.target.value)}
      />
      <SelectField key={group} name="who" label="Who or what" options={options} />
      <Shots minutes={10} blur={false} off={false} />
    </FormPopup>
  );
}

const Shots = ({ minutes, blur, off }: Pick<CaptureSetting, "minutes" | "blur" | "off">) => (
  <>
    <SelectField
      name="minutes"
      label="Screenshot frequency"
      hint="From 1 minute to 4 hours. Each screen is captured separately."
      options={frequencies.map((step) => ({ value: String(step), label: every(step) }))}
      defaultValue={minutes}
    />
    <label className="row small" style={{ marginBottom: 8 }}>
      <input type="checkbox" name="blur" defaultChecked={blur} /> Blur screenshots
    </label>
    <label className="row small">
      <input type="checkbox" name="off" defaultChecked={off} /> Screenshots off
    </label>
  </>
);
