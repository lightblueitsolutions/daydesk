"use client";

import Link from "next/link";
import { useId, useRef, useState, type ReactNode } from "react";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { ruleAddress } from "@/modules/rules/rules";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { Switch } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Badge, StatusMark } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { resetWording, saveWording, type Typed } from "./actions";
import type { MessagesPage } from "./data";
import {
  channelNames,
  channelOf,
  messageEvents,
  messageNames,
  ruleEvent,
  ruleSamples,
  sampleValues,
  typeFor,
  type Message,
  type MessageEvent,
  type Wording,
} from "./events";
import { fill, smsSize, templatesBack, unknownIn, type EventSettings, type Values } from "./wording";

type Words = Partial<Record<Message, Wording>>;
type Field = HTMLInputElement | HTMLTextAreaElement;
type Box = `${Message}.${"title" | "body"}`;

const icons = { push: "bell", email: "mail", sms: "message" } as const;
/** On the page of a rule each message says who gets it. */
const readers: Record<Message, string> = {
  push: "Push to the reporting manager and chosen users",
  email: "Email to the reporting manager and chosen people or addresses",
  sms: "SMS to the reporting manager",
  push_employee: "Push to the employee (Interactive mode only)",
};

type Props = { settings: EventSettings; company: string; channels: MessagesPage["channels"] };

/** Every channel of one event on one page. Changes are kept together with Save. */
export function OneMessage(props: Props) {
  const words = useTerms();
  const { key, name } = props.settings;
  const event = name ? ruleEvent({ key, name }) : messageEvents(words).find((one) => one.key === key);
  // Its key: what the server has now fills the boxes again after a reset.
  return event && <Editor key={JSON.stringify(props.settings)} event={event} {...props} />;
}

function Editor({ event, settings, company, channels }: Props & { event: MessageEvent }) {
  const terms = useTerms();
  const has = useModules();
  const start: Words = { ...event.wording };
  for (const channel of event.channels) start[channel] = settings.wording[channel] ?? start[channel];
  const [words, setWords] = useState(start);
  const [on, setOn] = useState(settings.on);
  const [dlt, setDlt] = useState(settings.wording.sms?.dlt_id ?? "");
  const [problems, setProblems] = useState<string[]>();
  const [saving, save] = useSaving();
  const last = useRef<{ box: Box; field: Field }>(null);
  const samples = settings.name ? ruleSamples(terms, settings.name) : sampleValues(terms, has);
  const values: Values = { ...samples, company_name: company };

  const type = (box: Box, text: string) => {
    const [channel, part] = box.split(".") as [Message, keyof Wording];
    setWords((now) => ({ ...now, [channel]: { ...now[channel]!, [part]: text } }));
  };
  const hold = (box: Box, field: Field) => {
    last.current = { box, field };
  };
  const put = (placeholder: string) => {
    const { box, field } = last.current ?? {};
    if (!box || !field) return;
    const from = field.selectionStart ?? field.value.length;
    const text = `{{${placeholder}}}`;
    type(box, field.value.slice(0, from) + text + field.value.slice(field.selectionEnd ?? from));
    // After React has written the new text into the box.
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(from + text.length, from + text.length);
    });
  };

  const submit = () => {
    const found = problemsIn(event, words);
    if (found.length) return setProblems(found);
    const typed: Typed = { wording: {}, is_on: {} };
    for (const channel of event.channels) {
      if (on[channel] !== settings.on[channel]) typed.is_on[channel] = on[channel];
      const own = settings.wording[channel];
      const now = words[channel]!;
      const before = own ?? event.wording[channel]!;
      const number = channel === "sms" ? dlt.trim() : "";
      if (now.title === before.title && now.body === before.body && number === (own?.dlt_id ?? "")) continue;
      const standard = event.wording[channel]!;
      const isStandard = now.title === standard.title && now.body === standard.body && !number;
      typed.wording[channel] = isStandard ? null : { ...now, ...(channel === "sms" && { dlt_id: number }) };
    }
    save(() => saveWording(event.key, typed), event.rule ? "Saved · the rule uses this wording from now on" : "Saved");
  };

  return (
    <>
      <PageHead
        back={templatesBack}
        over={event.rule ? "From a rule" : typeFor(event, has)}
        title={event.name}
        description={
          event.rule ? (
            <>
              {event.about} <Link href={ruleAddress(event.rule)}>Open the rule</Link>
            </>
          ) : (
            event.about
          )
        }
      />
      <div className="rgrid">
        <div className="stack">
          {event.channels.map((channel) => {
            const locked = channel === "email" && event.locked;
            const now = words[channel]!;
            const by = channelOf(channel);
            const box = (part: "title" | "body") => ({
              box: `${channel}.${part}` as const,
              value: now[part],
              onType: (text: string) => type(`${channel}.${part}`, text),
            });
            return (
              <section key={channel} className="card">
                <div className="ch">
                  <h2 className="card-title">
                    <Icon name={icons[by]} size={14} /> {event.rule ? readers[channel] : channelNames[by]}
                  </h2>
                  {event.rule ? (
                    on[channel] ? (
                      <Badge kind="success">Used by this rule</Badge>
                    ) : (
                      <span className="small muted">Not used by this rule</span>
                    )
                  ) : locked ? (
                    <Badge kind="success">{event.type === "Security" ? "Always on (security)" : "Always on"}</Badge>
                  ) : (
                    <Switch
                      label={channelNames[by]}
                      checked={on[channel] ?? false}
                      onChange={(change) => setOn({ ...on, [channel]: change.target.checked })}
                    />
                  )}
                </div>
                <div className="cb">
                  {!channels[by] && !locked && (
                    <div className="ban" style={{ marginBottom: 10 }}>
                      <StatusMark kind="offline" />
                      <span className="small">
                        {channelNames[by]} is off for the company, so this won&apos;t send.{" "}
                        <Link href="/set-templates?tab=channels">Channels</Link>
                      </span>
                    </div>
                  )}
                  {by === "push" && <TextBox label="Title" most={50} {...box("title")} onHold={hold} />}
                  {channel === "email" && <TextBox label="Subject" {...box("title")} onHold={hold} />}
                  <TextBox
                    label="Message"
                    rows={channel === "email" ? 6 : 3}
                    most={by === "push" ? 160 : undefined}
                    {...box("body")}
                    onHold={hold}
                  />
                  {channel === "sms" && (
                    <>
                      <div className="small muted mono">{smsSize(fill(now.body, values))}</div>
                      <div className="row" style={{ gap: 12, alignItems: "flex-end", marginTop: 8 }}>
                        <TextBox label="Approved DLT template ID" value={dlt} onType={setDlt} />
                        {dlt.trim() ? (
                          <Badge kind="success">Approved</Badge>
                        ) : (
                          <Badge kind="warning">Not registered yet</Badge>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </section>
            );
          })}
        </div>
        <aside style={{ position: "sticky", top: 64 }}>
          <Panel title="Placeholders">
            <p className="small muted" style={{ marginBottom: 8 }}>
              Click one to put it where your cursor is.
            </p>
            <div className="row" style={{ gap: 6 }}>
              {event.placeholders.map((placeholder) => (
                <button
                  key={placeholder}
                  type="button"
                  className="chip"
                  title={`Example: ${values[placeholder]}`}
                  // The box keeps its cursor.
                  onPointerDown={(press) => press.preventDefault()}
                  onClick={() => put(placeholder)}
                >{`{{${placeholder}}}`}</button>
              ))}
            </div>
          </Panel>
          <section className="card" style={{ marginTop: 12 }}>
            <div className="ch">
              <h2 className="card-title">Preview with sample values</h2>
            </div>
            <div className="cb">
              <Previews event={event} words={words} on={on} values={values} />
            </div>
            <div
              className="bf"
              style={{ display: "flex", gap: 8, padding: "12px 16px", borderTop: "1px solid var(--line)" }}
            >
              <Button
                disabled={saving}
                onClick={() => {
                  // Also what was typed and not saved.
                  setWords({ ...event.wording });
                  setDlt("");
                  save(() => resetWording(event.key), "Back to the default wording");
                }}
              >
                Reset to default
              </Button>
              <span className="sp" />
              <Button look="main" disabled={saving} onClick={submit}>
                Save
              </Button>
            </div>
          </section>
        </aside>
      </div>
      {problems && (
        <Popup title="Can't save yet" onClose={() => setProblems(undefined)}>
          <div className="bb">
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
          <div className="bf">
            <Button look="main" onClick={() => setProblems(undefined)}>
              OK
            </Button>
          </div>
        </Popup>
      )}
    </>
  );
}

/** Also of a channel that is off: its words are kept, and it can be switched on later. */
function problemsIn(event: MessageEvent, words: Words) {
  const unknown = event.channels.flatMap((channel) => unknownIn(event, words[channel]!));
  const needs = event.needs;
  return [
    ...[...new Set(unknown)].map((name) => `{{${name}}} is not a placeholder for this event. Use one from the list.`),
    ...event.channels.flatMap((channel) => {
      const { title, body } = words[channel]!;
      if (!body.trim()) return [`${messageNames[channel]}: the message is empty.`];
      if (channel !== "sms" && !title.trim())
        return [`${messageNames[channel]}: the ${channel === "email" ? "subject" : "title"} is empty.`];
      if (channel === "email" && needs && !new RegExp(`\\{\\{\\s*${needs}\\s*\\}\\}`).test(body))
        return [`Email: the message needs {{${needs}}}, or nobody can use it.`];
      return [];
    }),
  ];
}

function TextBox(props: {
  label: string;
  value: string;
  most?: number;
  /** Makes it a box of several lines. */
  rows?: number;
  onType: (text: string) => void;
  /** Tells which box a placeholder goes into. */
  box?: Box;
  onHold?: (box: Box, field: Field) => void;
}) {
  const { label, value, most, rows, onType, box: held, onHold } = props;
  const id = useId();
  const box = {
    id,
    className: "inp",
    value,
    maxLength: most,
    onFocus: (event: { currentTarget: Field }) => held && onHold?.(held, event.currentTarget),
    onChange: (event: { currentTarget: Field }) => onType(event.currentTarget.value),
  };
  return (
    <div className="fld">
      <label htmlFor={id}>
        {label}
        {most && (
          <>
            {" "}
            <span className="small muted mono">
              {value.length} / {most}
            </span>
          </>
        )}
      </label>
      {rows ? <textarea rows={rows} {...box} /> : <input type="text" {...box} />}
    </div>
  );
}

function Previews(props: { event: MessageEvent; words: Words; on: EventSettings["on"]; values: Values }) {
  const { event, words, on, values } = props;
  const shown = event.channels.filter((channel) => on[channel]);
  if (!shown.length) return <p className="small muted">No channel is on for this event.</p>;
  return shown.map((channel) => {
    const { title, body } = words[channel]!;
    const text = fill(body, values);
    const push = (
      <div className="row nw" style={{ gap: 8, alignItems: "flex-start" }}>
        <span className="ic accent">
          <Icon name="bell" size={14} />
        </span>
        <div>
          <b className="small">{fill(title, values)}</b>
          <div className="small">{text}</div>
        </div>
      </div>
    );
    const looks: Record<Message, ReactNode> = {
      email: (
        <>
          <div className="small muted">Subject</div>
          <div>
            <b>{fill(title, values)}</b>
          </div>
          <div className="small" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", marginTop: 6 }}>
            {text}
          </div>
        </>
      ),
      sms: (
        <>
          <div className="small" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {text}
          </div>
          <div className="small muted mono" style={{ marginTop: 4 }}>
            {smsSize(text)}
          </div>
        </>
      ),
      push,
      push_employee: push,
    };
    return (
      <div key={channel} style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
        <div className="overline" style={{ marginBottom: 4 }}>
          {messageNames[channel]}
        </div>
        {looks[channel]}
      </div>
    );
  });
}
