"use client";

import { useOptimistic, useState } from "react";
import { momentOf } from "@/lib/dates";
import { count } from "@/lib/formats";
import { Button, ButtonLink } from "@/ui/button";
import { FormPopup, SettingRow, Switch } from "@/ui/form";
import { Badge } from "@/ui/marks";
import { Facts, PageHead, Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { disconnect, switchMyAi } from "./actions";
import { assistantPage } from "./address";
import type { Connection } from "./activity";
import { ActivityList } from "./activity-list";
import { CopyLink } from "./copy";
import type { ActivityPage } from "./data";

type Props = {
  isOn: boolean;
  connections: Connection[];
  link: string;
  activity: ActivityPage;
  timeZone: string;
  today: string;
  /** The assistant whose activity was asked for. */
  chosen?: string;
};

/** The person's own assistants: the switch, how to connect one, those that are connected and what they did. */
export function MyAssistant({ isOn, connections, link, activity, timeZone, today, chosen }: Props) {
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
        <Panel title="AI access">
          <SettingRow
            title="Let my AI assistant use DayDesk"
            detail={
              on
                ? "On. Switch off to disconnect every assistant at once."
                : "Off. Nothing can connect until you switch it on."
            }
          >
            <Switch
              label="AI access"
              checked={on}
              disabled={saving}
              onChange={({ target }) => (target.checked || !many ? turn(target.checked) : ask("off"))}
            />
          </SettingRow>
        </Panel>
        {on && isOn && (
          <>
            <Panel
              title="Connect an assistant"
              actions={
                <Badge kind={many ? "success" : "offline"}>
                  {many ? `${count(many, "assistant", "assistants")} connected` : "Not connected yet"}
                </Badge>
              }
            >
              <Facts
                facts={[
                  [
                    "Link",
                    <span key="link" className="row">
                      <span className="mono">{link}</span> <CopyLink link={link} />
                    </span>,
                  ],
                ]}
              />
              <ol className="small" style={{ margin: "12px 0 0", paddingLeft: 20, lineHeight: "22px" }}>
                <li>Copy the link above.</li>
                <li>In your AI app, open its settings and find Connectors, sometimes called MCP servers.</li>
                <li>Add a custom connector, name it DayDesk and paste the link.</li>
                <li>Your AI app opens DayDesk. Sign in and press Allow.</li>
                <li>Ask it something, such as &quot;What is due this week in DayDesk?&quot;</li>
              </ol>
            </Panel>
            {many > 0 && (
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
          </>
        )}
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
