"use client";

import { useOptimistic, useState } from "react";
import { LiveSound, OnOff } from "@/modules/capture/settings";
import { SettingRow, Switch } from "@/ui/form";
import { PageHead, Panel } from "@/ui/page";
import { Segments } from "@/ui/chips";
import { useSaving } from "@/ui/saving";
import { useTerms } from "@/modules/words/context";
import { saveDefaults } from "./actions";
import { chains, roundings, roundingWords, type Defaults } from "./defaults";

/** Each choice saves at once. `liveSound` is given to those who may see how PCs are captured. */
export function CompanyDefaults(props: {
  defaults: Defaults;
  mayChange: boolean;
  liveSound?: { isOn: boolean; mayChange: boolean };
}) {
  const { liveSound } = props;
  const { project, task, team } = useTerms();
  const [saving, save] = useSaving();
  const [shown, show] = useOptimistic(props.defaults, (now, changes: Partial<Defaults>) => ({ ...now, ...changes }));
  const choose = (changes: Partial<Defaults>) =>
    save(
      () => saveDefaults(changes),
      "Saved",
      () => show(changes),
    );
  const rests = saving || !props.mayChange;
  const number = (key: "idle_after" | "private_limit", label: string, min: number, max: number) => (
    <Minutes {...{ label, min, max }} value={shown[key]} disabled={rests} save={(value) => choose({ [key]: value })} />
  );
  return (
    <>
      <PageHead
        title="Company Defaults"
        description={`Defaults for the whole company. Many can be changed per ${project.one}, ${task.one}, ${team.one} or person where noted.`}
      />
      <div className="grid g2">
        <Panel title="Activity and idle">
          <SettingRow title="Idle after" detail="Minutes without keyboard or mouse input">
            {number("idle_after", "Idle after, in minutes", 1, 60)}
          </SettingRow>
          <SettingRow title="Discard idle time" detail="Changes reports from that day forward only">
            <Switch
              label="Discard idle time"
              checked={shown.discard_idle}
              disabled={rests}
              onChange={(event) => choose({ discard_idle: event.target.checked })}
            />
          </SettingRow>
          <SettingRow title="Time-clock rounding" detail="Round first and last activity times">
            <select
              className="inp"
              style={{ width: "auto" }}
              aria-label="Rounding"
              value={shown.rounding}
              disabled={rests}
              onChange={(event) => choose({ rounding: Number(event.target.value) })}
            >
              {roundings.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {roundingWords(minutes)}
                </option>
              ))}
            </select>
          </SettingRow>
          <SettingRow title="Manager sees" detail={`Reporting chain for ${team.one} access`}>
            {props.mayChange ? (
              <Segments
                label="Manager sees"
                options={chains}
                chosen={shown.reporting_chain}
                choose={(chain) => chain !== shown.reporting_chain && choose({ reporting_chain: chain })}
              />
            ) : (
              chains.find(([chain]) => chain === shown.reporting_chain)![1]
            )}
          </SettingRow>
          <SettingRow title="Private time daily limit" detail="Interactive mode only; going over alerts the manager">
            {number("private_limit", "Private time daily limit, in minutes", 10, 240)}
          </SettingRow>
        </Panel>
        {liveSound && (
          <Panel title="Capture switches">
            <SettingRow title="Live view sound" detail="Live view only, starts muted">
              {liveSound.mayChange ? <LiveSound isOn={liveSound.isOn} /> : <OnOff isOn={liveSound.isOn} />}
            </SettingRow>
          </Panel>
        )}
      </div>
    </>
  );
}

/** A number that saves when the person leaves the box or presses Enter. */
function Minutes(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  save: (value: number) => void;
}) {
  const [typed, setTyped] = useState<string>();
  const finish = () => {
    if (typed === undefined) return;
    setTyped(undefined);
    if (typed.trim() && Number(typed) !== props.value) props.save(Number(typed));
  };
  return (
    <span className="row nw">
      <input
        className="inp"
        type="number"
        style={{ width: 80 }}
        min={props.min}
        max={props.max}
        aria-label={props.label}
        value={typed ?? props.value}
        disabled={props.disabled}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={finish}
        onKeyDown={(event) => event.key === "Enter" && finish()}
      />
      <span className="small muted">min</span>
    </span>
  );
}
