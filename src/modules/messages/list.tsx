"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import { shortMomentOf } from "@/lib/dates";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { Popup } from "@/ui/dialog";
import { Switch } from "@/ui/form";
import { Badge, Neutral, StatusMark, Tag } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { TabBar } from "@/ui/tabs";
import { switchChannel } from "./actions";
import type { Delivery, MessagesPage } from "./data";
import {
  channelNames,
  channelOf,
  channels,
  messageEvents,
  messageNames,
  ruleEvent,
  typeFor,
  type Channel,
  type EventType,
} from "./events";
import { listed, reasonWords, type TemplateTab } from "./wording";

const address = (tab: TemplateTab) => (tab === "messages" ? "/set-templates" : `/set-templates?tab=${tab}`);

export function TemplateTabs(props: {
  open: TemplateTab;
  events: number;
  /** Nothing for a company without Work. */
  templates?: number;
  children: ReactNode;
}) {
  const { task, project } = useTerms();
  const router = useRouter();
  const [open, show] = useOptimistic(props.open);
  const [, start] = useTransition();
  return (
    <>
      <TabBar<TemplateTab>
        id="templates"
        label="Template Master"
        tabs={[
          ["messages", "Messages", props.events],
          ["channels", "Channels"],
          ...(props.templates === undefined
            ? []
            : [["templates", `${task.One} and ${project.one} templates`, props.templates] as const]),
          ["log", "Delivery log"],
        ]}
        open={open}
        choose={(tab) =>
          start(() => {
            show(tab);
            router.push(address(tab), { scroll: false });
          })
        }
      />
      <div role="tabpanel" id="templates-panel" aria-labelledby={`templates-${open}`}>
        {props.children}
      </div>
    </>
  );
}

type Shown = "all" | EventType;
const filters: [Shown, string][] = [
  ["all", "All"],
  ["Rules", "From rules"],
  ["Monitoring", "Monitoring"],
  ["Work", "Work"],
  ["People", "People"],
  ["Security", "Security"],
];

export function MessageList({ page }: { page: MessagesPage }) {
  const words = useTerms();
  const has = useModules();
  const [shown, setShown] = useState<Shown>("all");
  const [sought, setSought] = useState("");
  const settings = new Map(page.events.map((event) => [event.key, event]));
  // A rule stands below the events, the newest first.
  const rules = page.events.flatMap(({ key, name }) => (name ? [ruleEvent({ key, name })] : []));
  const events = messageEvents(words).map((event) => ({ ...event, type: typeFor(event, has) }));
  const rows = [...events, ...rules].filter(
    ({ type, name, key }) =>
      settings.has(key) &&
      (shown === "all" || type === shown) &&
      `${name} ${key}`.toLowerCase().includes(sought.trim().toLowerCase()),
  );
  return (
    <div className="stack">
      <div className="row" style={{ gap: 12 }}>
        <Chips
          label="Show"
          options={filters.filter(([type]) =>
            type === "Work" ? has.work : (type !== "Rules" && type !== "Monitoring") || has.monitoring,
          )}
          chosen={shown}
          choose={setShown}
        />
        <span className="sp" />
        <input
          className="inp"
          type="search"
          style={{ width: 240 }}
          placeholder="Search events"
          aria-label="Search events"
          value={sought}
          onChange={(event) => setSought(event.target.value)}
        />
      </div>
      <Panel
        title={
          <>
            Events <span className="ts">{rows.length}</span>
          </>
        }
        flush
      >
        <Table
          rows={rows}
          rowKey={({ key }) => key}
          href={({ key }) => `/tpl-${key}`}
          empty="No events match."
          columns={[
            {
              head: "Event",
              wrap: true,
              cell: ({ name, key }) => (
                <>
                  <b>{name}</b> {settings.get(key)!.is_new && <Badge kind="warning">New</Badge>}
                  <br />
                  <span className="mono small muted">{key}</span>
                </>
              ),
            },
            { head: "Type", cell: ({ type }) => <Tag>{type === "Rules" ? "From a rule" : type}</Tag> },
            {
              head: "Channels on",
              cell: ({ key, locked, channels }) => {
                const on = channels.filter(
                  (channel) =>
                    settings.get(key)!.on[channel] &&
                    (page.channels[channelOf(channel)] || (locked && channel === "email")),
                );
                return on.length ? (
                  <span className="row" style={{ gap: 4 }}>
                    {on.map((channel) => (
                      <Tag key={channel}>
                        {channel === "push_employee" ? "Push to employee" : messageNames[channel]}
                      </Tag>
                    ))}
                  </span>
                ) : (
                  <span className="small muted">None</span>
                );
              },
            },
            {
              head: "Wording",
              cell: ({ key }) =>
                Object.keys(settings.get(key)!.wording).length ? (
                  <Neutral>Changed</Neutral>
                ) : (
                  <span className="small muted">Default</span>
                ),
            },
          ]}
        />
      </Panel>
      <p className="note">
        In-app notifications always go out and can&apos;t be switched off.
        {has.monitoring &&
          " A rule that notifies someone appears here by itself as soon as it is saved, marked New until its wording is saved once."}
      </p>
    </div>
  );
}

/** `ready` says whether DayDesk itself can send on it now. */
export function Channels({ page, ready }: { page: MessagesPage; ready: Record<Channel, boolean> }) {
  const [on, show] = useOptimistic(page.channels);
  const [saving, save] = useSaving();
  const [asking, setAsking] = useState(false);
  const used = listed(page.events);
  const change = (channel: Channel, now: boolean) =>
    save(
      () => switchChannel(channel, now),
      channel === "sms" && now
        ? "SMS is on. Add approved DLT template IDs to start sending"
        : `${channelNames[channel]} ${now ? "on" : "off"} for the company`,
      () => show({ ...on, [channel]: now }),
    );
  const about: Record<Channel, { name: string; detail: string; off: string; waits: string }> = {
    push: {
      name: "Browser push",
      detail:
        "Pops up on a computer or phone even when DayDesk is closed. Each person allows it once in their browser.",
      off: "Off: no push notifications are sent",
      waits: "On · DayDesk is still setting this up, so nothing is sent yet",
    },
    email: {
      name: "Email",
      detail: "Sent from DayDesk's own mail domain. Security emails always go out.",
      off: "Off: only security emails, invitations and payment reminders are sent",
      waits: "On · DayDesk is still setting this up, so nothing is sent yet",
    },
    sms: {
      name: "SMS",
      detail: "Text message to the mobile number in User Master. Off by default.",
      off: "Off · needs an SMS provider and registered sender and templates (DLT in India)",
      waits: "On · nothing is sent until DayDesk has an SMS provider and each template its approved DLT template ID",
    },
  };
  return (
    <div className="stack">
      <Panel title="Channels for the whole company" flush>
        <ChannelRow name="In-app" detail="The bell in the top bar. Kept 90 days." events={page.events.length}>
          <Badge kind="success">Always on</Badge>
        </ChannelRow>
        {channels.map((channel) => {
          const { name, detail, off, waits } = about[channel];
          return (
            <ChannelRow
              key={channel}
              name={name}
              detail={detail}
              events={used[channel]}
              status={
                <>
                  <StatusMark kind={!on[channel] ? "offline" : ready[channel] ? "success" : "warning"} />{" "}
                  {!on[channel] ? off : ready[channel] ? "Ready" : waits}
                </>
              }
            >
              <Switch
                label={name}
                checked={on[channel]}
                disabled={saving}
                onChange={(event) =>
                  channel === "sms" && event.target.checked ? setAsking(true) : change(channel, event.target.checked)
                }
              />
            </ChannelRow>
          );
        })}
      </Panel>
      <p className="note">
        Off means nothing is sent on that channel, whatever each event says. Each event can also switch a channel off
        for itself.
      </p>
      {asking && (
        <Popup title="Turn SMS on?" onClose={() => setAsking(false)}>
          <div className="bb">
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              <li>SMS goes to the mobile number saved in User Master.</li>
              <li>
                In India every SMS template must be registered (DLT) before it can send. Paste each approved template ID
                in Template Master; until then that SMS waits.
              </li>
              <li>SMS can cost extra per message.</li>
            </ul>
          </div>
          <div className="bf">
            <Button onClick={() => setAsking(false)}>Cancel</Button>
            <Button
              look="main"
              onClick={() => {
                setAsking(false);
                change("sms", true);
              }}
            >
              Turn SMS on
            </Button>
          </div>
        </Popup>
      )}
    </div>
  );
}

function ChannelRow(props: { name: string; detail: string; events: number; status?: ReactNode; children: ReactNode }) {
  return (
    <div className="setrow" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)" }}>
      <div className="sp">
        <b>{props.name}</b>
        <div className="small muted">{props.detail}</div>
        <div className="small" style={{ marginTop: 4 }}>
          {props.status}
        </div>
      </div>
      <span className="small muted mono">{props.events} events</span>
      {props.children}
    </div>
  );
}

const shortNames: Record<Channel, string> = { push: "Push", email: "Email", sms: "SMS" };

function Result({ result, reason, channel }: Delivery) {
  if (result === "sent") return <Badge kind="success">Sent</Badge>;
  if (result === "skipped") return <Neutral>Skipped: Background mode</Neutral>;
  if (result === "not_allowed" && channel === "push") return <Badge kind="warning">Not allowed in browser yet</Badge>;
  const why = reasonWords(reason, channel);
  return (
    <>
      {result === "failed" ? (
        <Badge kind="danger">Failed</Badge>
      ) : (
        <Badge kind="warning">{result === "waiting" ? "Waiting" : "Not sent"}</Badge>
      )}
      {why && <span className="small muted"> {why}</span>}
    </>
  );
}

export function DeliveryLog(props: {
  list: { found: number; rows: Delivery[] };
  page: number;
  size: number;
  timeZone: string;
}) {
  const { list, page, size, timeZone } = props;
  return (
    <>
      <Panel title="Last 7 days" flush>
        <Table
          rows={list.rows.map((row, place) => ({ ...row, place }))}
          rowKey={({ place }) => `${place}`}
          empty="Nothing here yet."
          columns={[
            { head: "When", cell: ({ at }) => <span className="mono">{shortMomentOf(at, timeZone)}</span> },
            {
              head: "Event",
              cell: ({ event, name }) => (
                <>
                  <span className="mono small">{event}</span>
                  {name && (
                    <div className="small muted" style={{ whiteSpace: "normal", minWidth: 160 }}>
                      {name}
                    </div>
                  )}
                </>
              ),
            },
            { head: "Channel", cell: ({ channel }) => shortNames[channel] },
            { head: "To", cell: ({ to }) => to ?? "—" },
            { head: "Result", cell: Result },
          ]}
        />
        <Pager
          page={page}
          size={size}
          total={list.found}
          address={(other) => `${address("log")}${other > 1 ? `&page=${other}` : ""}`}
        />
      </Panel>
      <p className="note">
        Failed messages never stop the action that caused them. In-app notifications are kept for 90 days.
      </p>
    </>
  );
}
