"use client";

import { useRef, useState } from "react";
import { count, day } from "@/lib/formats";
import { Icon } from "@/ui/icon";
import { Badge, StatusMark } from "@/ui/marks";
import { Panel } from "@/ui/page";
import type { Connection } from "./activity";
import { aiApps, appOf, readOn, type AiApp } from "./apps";
import { Copy } from "./copy";

const AppMark = ({ app, large }: { app: AiApp; large?: boolean }) => (
  <span className={large ? "av lg" : "av"} aria-hidden="true">
    {app.mark ?? <Icon name="plus" size={14} />}
  </span>
);

function AppBadge({ app, connected }: { app: AiApp; connected: boolean }) {
  if (connected) return <Badge kind="success">Connected</Badge>;
  if (app.tried) return <Badge kind="success">Tried</Badge>;
  return <Badge kind="offline">{app.only ?? "Not tried yet"}</Badge>;
}

type Props = { connections: Connection[]; link: string; on: boolean };

/** Every AI app that can connect, and how to do it in the chosen one. */
export function ConnectApps({ connections, link, on }: Props) {
  const here = new Set(connections.map((one) => appOf(one.app).id));
  const [chosen, choose] = useState(aiApps[0]!);
  const guide = useRef<HTMLDivElement>(null);
  const many = connections.length;
  return (
    <Panel
      title="Connect your AI app"
      flush
      actions={
        <Badge kind={many ? "success" : "offline"}>
          {many ? `${count(many, "assistant", "assistants")} connected` : "Not connected yet"}
        </Badge>
      }
    >
      <div className="ai-apps" role="group" aria-label="AI apps">
        {aiApps.map((app) => (
          <button
            key={app.id}
            type="button"
            className={app === chosen ? "on" : undefined}
            aria-pressed={app === chosen}
            onClick={() => {
              choose(app);
              // On a phone the steps are far below the app that was tapped.
              requestAnimationFrame(() => guide.current?.scrollIntoView({ block: "nearest" }));
            }}
          >
            <AppMark app={app} large />
            <b>{app.name}</b>
            <span className="mini">{app.kind}</span>
            <AppBadge app={app} connected={here.has(app.id)} />
          </button>
        ))}
      </div>
      <div ref={guide}>
        <Guide app={chosen} link={link} on={on} />
      </div>
      <p className="note ai-foot">
        &quot;Tried&quot; means that it was connected to DayDesk and used. The others are explained as their
        makers&apos; own help pages had it on {day(readOn)}. The names belong to their makers, who have no part in
        DayDesk.
      </p>
    </Panel>
  );
}

function Guide({ app, link, on }: { app: AiApp; link: string; on: boolean }) {
  const { name, plan, know, steps, paste, opens, at, help } = app;
  return (
    <div className="ai-guide">
      <div>
        <h3 className="heading">{app.id === "other" ? "Connect another app" : `Connect ${name}`}</h3>
        <ol>
          {steps.map((step, place) => (
            <li key={step}>
              <span className="rnum" aria-hidden="true">
                {place + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="stack">
        {on ? (
          <div>
            <div className="label muted">{paste ? "Command" : "Your DayDesk link"}</div>
            <div className="ai-link">
              <code>{paste ? paste(link) : link}</code>
              <Copy
                about={paste ? `the command for ${name}` : "your DayDesk link"}
                text={paste ? paste(link) : link}
                done={paste ? "Command copied" : "Link copied"}
              />
            </div>
          </div>
        ) : (
          <div className="ban info">
            <StatusMark kind="offline" />
            <span>Switch AI access on first. Then your link stands here.</span>
          </div>
        )}
        {(at || (on && opens)) && (
          <div className="row">
            {on && opens && (
              <a className="btn pri" href={opens.href(link)}>
                <Icon name="plus" />
                <span>{opens.label}</span>
              </a>
            )}
            {at && (
              <a className="btn" href={at} target="_blank" rel="noreferrer">
                <Icon name="arrow-right" />
                <span>Open {name}</span>
              </a>
            )}
          </div>
        )}
        <dl className="kv small">
          <dt>Who can</dt>
          <dd>{plan}</dd>
          {know && (
            <>
              <dt>Good to know</dt>
              <dd>{know}</dd>
            </>
          )}
          {help && (
            <>
              <dt>Its own help</dt>
              <dd>
                <a href={help} target="_blank" rel="noreferrer">
                  {new URL(help).hostname.replace(/^www\./, "")}
                </a>
              </dd>
            </>
          )}
        </dl>
      </div>
    </div>
  );
}
