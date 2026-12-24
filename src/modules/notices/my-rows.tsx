"use client";

import { useOptimistic, useState, useSyncExternalStore } from "react";
import { useTerms } from "@/modules/words/context";
import { SettingRow, Switch } from "@/ui/form";
import { useSaving } from "@/ui/saving";
import { showToast } from "@/ui/toast";
import { saveMyChoice } from "./push-actions";
import { pushState, switchPushOff, switchPushOn, type PushState } from "./push-browser";

type Props = {
  tasks: boolean;
  summary: boolean;
  mayHaveSummary: boolean;
  /** They have a Work login. */
  works: boolean;
  /** This browser takes messages for them. */
  pushIsOn: boolean;
};

/** What My profile says about messages. */
export function MyMessages({ tasks, summary, mayHaveSummary, works, pushIsOn }: Props) {
  return (
    <>
      {works && <TaskEmails isOn={tasks} />}
      {mayHaveSummary && (
        <Choice
          choice="summary"
          title="Daily summary"
          detail="Email at 08:00 about yesterday, for the people you can see"
          isOn={summary}
        />
      )}
      <BrowserMessages isOn={pushIsOn} monitors={mayHaveSummary} works={works} />
    </>
  );
}

function TaskEmails({ isOn }: { isOn: boolean }) {
  const { task } = useTerms();
  return (
    <Choice
      choice="tasks"
      title={`Email notifications for ${task.many}`}
      detail="Assigned, @mention, due soon"
      isOn={isOn}
    />
  );
}

function Choice(props: { choice: "tasks" | "summary"; title: string; detail: string; isOn: boolean }) {
  const { choice, title, detail, isOn } = props;
  const [on, show] = useOptimistic(isOn);
  const [saving, save] = useSaving();
  return (
    <SettingRow title={title} detail={detail}>
      <Switch
        label={title}
        checked={on}
        disabled={saving}
        onChange={(event) => {
          const now = event.target.checked;
          save(
            () => saveMyChoice(choice, now),
            `${title} ${now ? "on" : "off"}`,
            () => show(now),
          );
        }}
      />
    </SettingRow>
  );
}

const never = () => () => {};

function BrowserMessages({ isOn, monitors, works }: { isOn: boolean; monitors: boolean; works: boolean }) {
  const { task } = useTerms();
  const what = monitors ? (works ? `Alerts and ${task.one} messages` : "Alerts") : `${task.One} alerts`;
  const details: Record<PushState, string> = {
    on: `${what} in this browser, also while DayDesk is closed`,
    off: `${what} in the browser if you allow them`,
    blocked: "This browser blocks them. Allow notifications for this site in its settings first.",
    missing: "This browser can't show them. The bell has them all.",
    iphone:
      "On an iPhone or iPad, first add DayDesk to the Home Screen: Share, then Add to Home Screen. Open it from there.",
    later: "DayDesk is still setting this up. The bell has them all.",
  };
  const state = useSyncExternalStore(
    never,
    () => pushState(isOn),
    () => (isOn ? "on" : "off"),
  );
  const [saving, setSaving] = useState(false);
  const change = async (now: boolean) => {
    setSaving(true);
    const result = now ? await switchPushOn() : (await switchPushOff()) ? "off" : "failed";
    setSaving(false);
    showToast(
      {
        on: "Browser notifications on",
        off: "Browser notifications off",
        "not allowed": "Not allowed",
        failed: "Couldn't save. Try again.",
      }[result],
    );
  };
  return (
    <SettingRow title="Browser notifications" detail={details[state]}>
      <Switch
        label="Browser notifications"
        checked={state === "on"}
        disabled={saving || !["on", "off"].includes(state)}
        onChange={(event) => void change(event.target.checked)}
      />
    </SettingRow>
  );
}
