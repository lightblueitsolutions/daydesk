"use client";

import { useOptimistic, useState } from "react";
import { switchNames, type Switches } from "@/modules/capture/capture";
import { CompanySwitches } from "@/modules/capture/settings";
import { SettingRow, Switch } from "@/ui/form";
import { PageHead, Panel } from "@/ui/page";
import { Segments } from "@/ui/chips";
import { useSaving } from "@/ui/saving";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { saveDefaults } from "./actions";
import { chains, roundings, roundingWords, type Defaults } from "./defaults";

type Numbers = "idle_after" | "private_limit" | "timer_safety" | "check_long" | "check_short";

/** Each choice saves at once. `switches` are given to those who may see how devices are captured. */
export function CompanyDefaults(props: {
  defaults: Defaults;
  mayChange: boolean;
  switches?: Switches;
  maySwitch?: boolean;
}) {
  const { project, task, team } = useTerms();
  const has = useModules();
  const [saving, save] = useSaving();
  const [shown, show] = useOptimistic(props.defaults, (now, changes: Partial<Defaults>) => ({ ...now, ...changes }));
  const choose = (changes: Partial<Defaults>) =>
    save(
      () => saveDefaults(changes),
      "Saved",
      () => show(changes),
    );
  const rests = saving || !props.mayChange;
  const number = (key: Numbers, label: string, min: number, max: number, unit = "min") => (
    <NumberOf
      {...{ label, min, max, unit }}
      value={shown[key]}
      disabled={rests}
      save={(value) => choose({ [key]: value })}
    />
  );
  const onOff = (key: "discard_idle" | "timer_pause" | "check_on" | "self_report" | "day_report", label: string) => (
    <Switch
      label={label}
      checked={shown[key]}
      disabled={rests}
      onChange={(event) => choose({ [key]: event.target.checked })}
    />
  );
  const perTeam = `Can change per ${team.one}, person or ${task.one}`;
  const managerSees = (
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
  );
  return (
    <>
      <PageHead
        title="Company Defaults"
        description={
          has.monitoring && has.work
            ? `Defaults for the whole company. Many can be changed per ${project.one}, ${task.one}, ${team.one} or person where noted.`
            : "Defaults for the whole company."
        }
      />
      <div className="grid g2">
        {has.monitoring ? (
          <Panel title="Activity and idle">
            <SettingRow title="Idle after" detail="Minutes without keyboard or mouse input">
              {number("idle_after", "Idle after, in minutes", 1, 60)}
            </SettingRow>
            <SettingRow title="Discard idle time" detail="Changes reports from that day forward only">
              {onOff("discard_idle", "Discard idle time")}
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
            {managerSees}
            <SettingRow title="Private time daily limit" detail="Interactive mode only; going over alerts the manager">
              {number("private_limit", "Private time daily limit, in minutes", 10, 240)}
            </SettingRow>
          </Panel>
        ) : (
          <Panel title="General">{managerSees}</Panel>
        )}
        {has.work && (
          <Panel title={`${task.One} timers`}>
            {has.monitoring && (
              <SettingRow
                title={`Pause ${task.one} timers when the device is idle`}
                detail={`Company default; ${project.many} and ${task.many} can override (e.g. "Don't pause" for phone calls). Same in both modes.`}
              >
                {onOff("timer_pause", "Pause when idle")}
              </SettingRow>
            )}
            <SettingRow
              title="Safety stop"
              detail={'Any timer running longer stops and is flagged "Stopped automatically"'}
            >
              {number("timer_safety", "Safety stop, in hours", 1, 24, "hours")}
            </SettingRow>
            <SettingRow title="Daily self-report" detail="Employees fill a short report">
              {onOff("self_report", "Daily self-report")}
            </SettingRow>
            <SettingRow title="End-of-day report">{onOff("day_report", "End-of-day report")}</SettingRow>
          </Panel>
        )}
        {has.monitoring && has.work && (
          <Panel title={`${task.One}-vs-activity check`}>
            <SettingRow
              title="Check on for the company"
              detail="Off automatically for Work-only people and people without a one-person or multi-user device"
            >
              {onOff("check_on", "Check on")}
            </SettingRow>
            <SettingRow title="Long limit · allowed but not expected" detail={perTeam}>
              {number("check_long", "Long limit, in minutes", 1, 120)}
            </SettingRow>
            <SettingRow title="Short limit · on no allowed list" detail={perTeam}>
              {number("check_short", "Short limit, in minutes", 1, 60)}
            </SettingRow>
          </Panel>
        )}
        {props.switches && (
          <Panel title="Capture switches">
            <CompanySwitches
              switches={props.switches}
              mayChange={Boolean(props.maySwitch)}
              words={{
                clipboard: [switchNames.clipboard, "Off by default; own retention period"],
                location: [switchNames.location, "Off by default"],
                live_sound: [switchNames.live_sound, "Live view only, starts muted"],
              }}
            />
          </Panel>
        )}
      </div>
    </>
  );
}

/** A number that saves when the person leaves the box or presses Enter. */
function NumberOf(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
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
      <span className="small muted">{props.unit}</span>
    </span>
  );
}
