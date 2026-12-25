"use client";

import { useOptimistic, useState } from "react";
import { momentOf } from "@/lib/dates";
import { count, grouped } from "@/lib/formats";
import { Button, ButtonLink } from "@/ui/button";
import { FormPopup, SettingRow, Switch } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Facts, PageHead, Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { allowRole, disconnectEveryone, disconnectOne } from "./actions";
import { aiSaid, type OthersConnection } from "./activity";
import { assistantPage } from "./address";
import { CopyLink } from "./copy";
import type { Figures, RoleAi } from "./data";
import { endsAtOnce } from "./my-assistant";
import { UseCharts, UseFigures } from "./usage";

type Props = {
  roles: RoleAi[];
  people: number;
  /** For the Super Admin only. */
  connections: OthersConnection[] | null;
  /** Everyone's use, for the Super Admin only. */
  figures: Figures | null;
  /** Their own role has it, so the page with the steps is theirs too. */
  hasOwn: boolean;
  link: string;
  timeZone: string;
  /** They may change roles. */
  mayChange: boolean;
};

export const ConnectorHead = () => (
  <PageHead
    title="AI Connector (MCP)"
    description="Each user can connect their own AI assistant if their role allows it. It sees only what that person could see, and every call is audited."
  />
);

export function ConnectorSettings(props: Props) {
  const { roles: saved, people, connections, figures, hasOwn, link, timeZone, mayChange } = props;
  const [roles, show] = useOptimistic(saved, (all, change: { id: string; allowed: boolean }) =>
    all.map((role) => (role.id === change.id ? { ...role, ...change } : role)),
  );
  const [saving, save] = useSaving();
  const [ending, end] = useState<OthersConnection | "all">();
  return (
    <>
      <div className="grid g2">
        <Panel title="Allowed by role">
          {roles.map((role) => (
            <SettingRow
              key={role.id}
              title={role.name}
              detail={role.base === "super_admin" ? "Always on for this role" : undefined}
            >
              <Switch
                label={`AI connector for ${role.name}`}
                checked={role.allowed}
                disabled={!mayChange || saving || role.base === "super_admin"}
                onChange={({ target: { checked: allowed } }) =>
                  save(
                    () => allowRole("/set-mcp", role.id, allowed),
                    aiSaid(allowed),
                    () => show({ id: role.id, allowed }),
                  )
                }
              />
            </SettingRow>
          ))}
        </Panel>
        <Panel title="Connection address">
          <Facts
            facts={[
              [
                "Server",
                <span key="link" className="row">
                  <span className="mono">{link}</span> <CopyLink link={link} />
                </span>,
              ],
              ["Sign-in", "With the person's own DayDesk account"],
              ["Connected now", count(people, "person", "people"), true],
            ]}
          />
        </Panel>
      </div>
      {hasOwn && (
        <div className="ban info">
          <Icon name="link" />
          <span className="sp">
            How to connect Claude, ChatGPT, Cursor and other apps, and what to ask them, stands on the page AI
            Assistant. Everyone whose role has it finds that page in their own menu.
          </span>
          <ButtonLink small href={assistantPage}>
            Open AI Assistant
          </ButtonLink>
        </div>
      )}
      {figures && (
        <>
          <UseFigures
            figures={figures}
            timeZone={timeZone}
            connected={grouped(connections?.length ?? 0)}
            note={`Used by ${count(figures.people, "person", "people")} in 30 days`}
          />
          <UseCharts figures={figures} everyone />
        </>
      )}
      {connections && (
        <Panel
          title="Connected assistants"
          flush
          actions={
            connections.length > 0 && (
              <Button small look="danger" onClick={() => end("all")}>
                Disconnect all
              </Button>
            )
          }
        >
          <Table
            rows={connections}
            rowKey={(one) => one.id}
            empty="Nothing here yet."
            columns={[
              { head: "Person", cell: (one) => one.person },
              { head: "Role", cell: (one) => one.role },
              { head: "AI app", cell: (one) => one.app, wrap: true },
              {
                head: "Connected",
                cell: (one) => <span className="mono">{momentOf(one.connected_at, timeZone)}</span>,
              },
              {
                head: "Last used",
                cell: (one) =>
                  one.used_at ? <span className="mono">{momentOf(one.used_at, timeZone)}</span> : "Not yet",
              },
              {
                head: "",
                cell: (one) => (
                  <Button small onClick={() => end(one)}>
                    Disconnect
                  </Button>
                ),
              },
            ]}
          />
        </Panel>
      )}
      {ending && (
        <FormPopup
          title={
            ending === "all" ? "Disconnect everyone's assistants?" : `Disconnect ${ending.app} of ${ending.person}?`
          }
          saveLabel="Disconnect"
          done={ending === "all" ? "All assistants disconnected" : "Disconnected"}
          danger
          save={() => (ending === "all" ? disconnectEveryone() : disconnectOne(ending.id))}
          onClose={() => end(undefined)}
        >
          <p>{endsAtOnce}</p>
        </FormPopup>
      )}
    </>
  );
}
