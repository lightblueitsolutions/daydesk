"use client";

import { useOptimistic, useState } from "react";
import { momentOf } from "@/lib/dates";
import { count, grouped } from "@/lib/formats";
import { Button, ButtonLink } from "@/ui/button";
import { FormPopup, SettingRow, Switch } from "@/ui/form";
import { PageHead, Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import type { Allowed } from "./abilities";
import { disconnect, switchMyAi } from "./actions";
import type { Connection } from "./activity";
import { ActivityList } from "./activity-list";
import { assistantPage } from "./address";
import { ConnectApps } from "./connect";
import type { ActivityPage, Figures } from "./data";
import { Ideas } from "./ideas";
import { CanDo, Lasting } from "./limits";
import { Start } from "./start";
import { UseCharts, UseFigures } from "./usage";

type Props = {
  isOn: boolean;
  connections: Connection[];
  link: string;
  activity: ActivityPage;
  timeZone: string;
  today: string;
  figures: Figures;
  /** What decides which questions and tools the page shows. */
  allowed: Allowed;
  /** The assistant whose activity was asked for. */
  chosen?: string;
};

/** The person's own assistants: the switch, those that are connected, how to connect one, what to ask and what they did. */
export function MyAssistant(props: Props) {
  const { isOn, connections, link, activity, figures, allowed, timeZone, today, chosen } = props;
  const [on, show] = useOptimistic(isOn);
  const [saving, save] = useSaving();
  const [asking, ask] = useState<"off" | "all" | Connection>();
  const turn = (next: boolean) =>
    save(
      () => switchMyAi(next),
      next ? "AI access on" : "AI access off",
      () => show(next),
    );
  const many = connections.length;
  return (
    <>
      <PageHead
        title="AI Assistant"
        description="Connect your own AI assistant. It sees only what you can see, and every call is written down."
      />
      <div className="stack">
        <Start isOn={isOn} on={on} link={link} allowed={allowed}>
          <Switch
            label="AI access"
            checked={on}
            disabled={saving}
            onChange={({ target }) => (target.checked || !many ? turn(target.checked) : ask("off"))}
          />
        </Start>
        {isOn && <UseFigures figures={figures} timeZone={timeZone} connected={grouped(many)} />}
        {on && isOn && many > 0 && (
          <Panel
            title="Connected assistants"
            actions={
              <Button small look="danger" disabled={saving} onClick={() => ask("all")}>
                Disconnect all
              </Button>
            }
          >
            {connections.map((one) => (
              <SettingRow
                key={one.id}
                title={one.app}
                detail={`Connected ${momentOf(one.connected_at, timeZone)} · ${
                  one.used_at ? `last used ${momentOf(one.used_at, timeZone)}` : "not used yet"
                } · ${count(one.actions, "action", "actions")} in the last 7 days`}
              >
                <span className="row">
                  <ButtonLink small href={`${assistantPage}?assistant=${one.id}#activity`}>
                    View activity
                  </ButtonLink>
                  <Button small disabled={saving} onClick={() => ask(one)}>
                    Disconnect
                  </Button>
                </span>
              </SettingRow>
            ))}
          </Panel>
        )}
        <ConnectApps connections={connections} link={link} on={on && isOn} />
        <Ideas allowed={allowed} />
        <UseCharts figures={figures} />
        <CanDo allowed={allowed} />
        <Lasting />
        <div id="activity">
          <ActivityList
            key={chosen}
            chosen={chosen}
            newest={activity}
            timeZone={timeZone}
            today={today}
            assistants={connections.map(({ id, app }) => ({ id, name: app }))}
          />
        </div>
        <p className="note">Your Super Admin can see this list and can end any connection. You can stop at any time.</p>
      </div>
      {asking && (
        <FormPopup
          title={
            typeof asking === "object"
              ? `Disconnect ${asking.app}?`
              : asking === "all"
                ? "Disconnect all?"
                : "Switch AI access off?"
          }
          saveLabel={asking === "off" ? "Switch off" : "Disconnect"}
          done={asking === "off" ? "AI access off" : asking === "all" ? "All assistants disconnected" : "Disconnected"}
          danger
          save={() =>
            asking === "off" ? switchMyAi(false) : disconnect(typeof asking === "object" ? asking.id : undefined)
          }
          onClose={() => ask(undefined)}
        >
          <p>{endsAtOnce}</p>
        </FormPopup>
      )}
    </>
  );
}

export const endsAtOnce = "It ends at once. To use DayDesk with it again, connect it again.";
