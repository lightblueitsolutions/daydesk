"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { momentWords, type When } from "@/modules/devices/device";
import { ruleAddress } from "@/modules/rules/rules";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { SidePanel } from "@/ui/dialog";
import { FormPopup, TextArea } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Badge, Tag } from "@/ui/marks";
import { Facts, PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { TabBar } from "@/ui/tabs";
import { addNote, decideDispute, resolveAlert, silenceToday, undoSilence } from "./actions";
import {
  alertRulesPage,
  alertsAddress,
  alertsOnAPage,
  alertTabs,
  alertText,
  disputeWords,
  nameOf,
  roleNames,
  sentWords,
  signOf,
  stateWords,
  type AlertLine,
  type AlertsPage,
  type AlertTab,
  type Dispute,
  type OpenAlert,
} from "./alerts";

const back = "Alerts back on";

export function AlertsHead({ page }: { page?: Pick<AlertsPage, "home" | "silences" | "may_decide"> }) {
  const [saving, save] = useSaving();
  const isSilent = page?.silences.some(({ id }) => id === page.home.id);
  return (
    <PageHead
      title="Alerts"
      description="Urgent alerts arrive at once by email and in the app; the rest go in one daily email. Same alert repeating is grouped, one per 10 minutes."
      actions={
        page && (
          <>
            {page.may_decide &&
              (isSilent ? (
                <Button icon="refresh" disabled={saving} onClick={() => save(() => undoSilence(page.home.id), back)}>
                  Undo silence
                </Button>
              ) : (
                <Button
                  icon="volume-off"
                  disabled={saving}
                  onClick={() =>
                    save(() => silenceToday(page.home.id), "Silenced until midnight · Undo available all day")
                  }
                >
                  {`Silence alerts for today · ${page.home.name}`}
                </Button>
              ))}
            <ButtonLink icon="settings" href={alertRulesPage}>
              Alert rules
            </ButtonLink>
          </>
        )
      }
    />
  );
}

/** Everything that an alert rule raised, the newest first, and the disputes about it. */
export function Alerts(props: AlertsPage & { tab: AlertTab; page: number; when: When; isGone?: boolean }) {
  const { counts, alerts, disputes, silences, may_decide, page, when } = props;
  const router = useRouter();
  const [tab, show] = useOptimistic(props.tab);
  const [, start] = useTransition();
  const [saving, save] = useSaving();
  const here = alertsAddress(props.tab, page);
  return (
    <div className="stack">
      {props.isGone && (
        <div className="ban" role="status">
          <Icon name="bell" />
          <span className="sp">
            This alert is gone. What came later from the device showed that it wasn&apos;t so, or it is about someone
            you don&apos;t see.
          </span>
        </div>
      )}
      {silences.map(({ id, name }) => (
        <div className="ban" key={id}>
          <Icon name="volume-off" />
          <span className="sp">
            Late, missing and long-idle alerts for <b>{name}</b> are silenced until midnight. Logged in the audit trail.
          </span>
          {may_decide && (
            <Button small disabled={saving} onClick={() => save(() => undoSilence(id), back)}>
              Undo
            </Button>
          )}
        </div>
      ))}
      <TabBar<AlertTab>
        id="alerts"
        label="Alerts"
        tabs={alertTabs.map(([key, words]) => [key, words, counts[key]] as const)}
        open={tab}
        choose={(next) =>
          start(() => {
            show(next);
            router.push(alertsAddress(next), { scroll: false });
          })
        }
      />
      <div role="tabpanel" id="alerts-panel" aria-labelledby={`alerts-${tab}`}>
        {props.tab === "disputes" ? (
          <Disputes disputes={disputes} mayDecide={may_decide} />
        ) : (
          <Panel title={`${alertTabs.find(([key]) => key === props.tab)![1]} alerts`} flush>
            {alerts.map((alert) => (
              <Line key={alert.id} alert={alert} when={when} href={alertsAddress(props.tab, page, alert.id)} />
            ))}
            {!alerts.length && (
              <div className="empty">
                {counts.all ? "No alerts here." : "No alerts. Alert rules decide what raises one."}
                {!counts.all && (
                  <p style={{ marginTop: 12 }}>
                    <ButtonLink href={alertRulesPage}>Open alert rules</ButtonLink>
                  </p>
                )}
              </div>
            )}
          </Panel>
        )}
      </div>
      <Pager
        page={page}
        size={alertsOnAPage}
        total={counts[props.tab]}
        address={(next) => alertsAddress(props.tab, next)}
      />
      {props.open && (
        <OneAlert
          key={props.open.id}
          alert={props.open}
          when={when}
          mayDecide={may_decide}
          onClose={() => router.push(here, { scroll: false })}
        />
      )}
    </div>
  );
}

function Line({ alert, when, href }: { alert: AlertLine; when: When; href: string }) {
  const words = useTerms();
  const sign = signOf(alert.type);
  const about = alert.who ?? alert.device ?? alert.project;
  return (
    <div className="li">
      <span className={`ic ${sign.kind}`}>
        <Icon name={sign.icon} size={14} />
      </span>
      <div className="bd">
        <b>
          <Link className="cover" href={href} scroll={false} prefetch={false}>
            {[nameOf(alert, words), about].filter(Boolean).join(" · ")}
          </Link>
        </b>
        <p>{alertText(alert, words)}</p>
      </div>
      <span className="row nw">
        {alert.silenced && <Tag>Silenced</Tag>}
        <Tag>{alert.delivery === "instant" ? "Instant" : "Digest"}</Tag>
        <Badge kind={sign.kind}>{sign.words}</Badge>
        <span className="ts">{momentWords(alert.at, when, true)}</span>
      </span>
    </div>
  );
}

function OneAlert(props: { alert: OpenAlert; when: When; mayDecide: boolean; onClose: () => void }) {
  const { alert, when, mayDecide, onClose } = props;
  const words = useTerms();
  const [writing, write] = useState(false);
  const [saving, save] = useSaving();
  const sign = signOf(alert.type);
  const timeline = alert.number && `/person-${alert.number}?day=${alert.day}`;
  return (
    <SidePanel title={nameOf(alert, words)} onClose={onClose}>
      <div className="stack">
        <div className="row">
          <Badge kind={sign.kind}>{sign.words}</Badge>
          <Tag>{stateWords[alert.state]}</Tag>
          <span className="ts">{momentWords(alert.at, when, true)}</span>
        </div>
        <p>{alertText(alert, words)}</p>
        <Facts
          facts={[
            alert.project
              ? [
                  words.project.One,
                  <Link key="project" href={`/project-${alert.project}`}>
                    {alert.project}
                  </Link>,
                ]
              : [
                  "Person",
                  timeline ? (
                    <span key="person">
                      <Link href={timeline}>{alert.who}</Link> ·{" "}
                      <Tag accent={alert.mode === "interactive"}>
                        {`${alert.mode === "interactive" ? "Interactive" : "Background"}${alert.own_mode ? " · own" : ""}`}
                      </Tag>
                    </span>
                  ) : (
                    "Device only (shared device or unmatched account)"
                  ),
                ],
            ...(alert.device
              ? [
                  [
                    "Device",
                    <span key="device">
                      {alert.may_open_device ? (
                        <Link className="mono" href={`/device-${alert.device}`}>
                          {alert.device}
                        </Link>
                      ) : (
                        <span className="mono">{alert.device}</span>
                      )}
                      {alert.place && ` · ${alert.place}`}
                    </span>,
                  ] as [string, React.ReactNode],
                ]
              : []),
            // Who hears of it is chosen in the rule.
            ...(alert.type === "rule"
              ? ([
                  [
                    "Rule",
                    <Link key="rule" href={ruleAddress(String(alert.detail?.number))}>
                      {String(alert.detail?.number)}
                    </Link>,
                  ],
                  ...(alert.detail?.for_work
                    ? [["This is for work", alert.detail.work_note ?? "Said on the device"]]
                    : []),
                ] as [string, React.ReactNode][])
              : ([
                  ["Sent", sentWords(alert.delivery)],
                  ["Recipients", alert.send_to.map((role) => roleNames[role]).join(", ")],
                ] as [string, React.ReactNode][])),
            ...(alert.resolved_by ? [["Resolved by", alert.resolved_by] as [string, string]] : []),
          ]}
        />
        {alert.mode === "background" && (
          <p className="note">{alert.who} is in Background mode, so they never see this alert and cannot dispute it.</p>
        )}
        {alert.state === "disputed" && (
          <p className="note">{alert.who} says that this alert is wrong. Accept or reject that under Disputes.</p>
        )}
        {mayDecide ? (
          <div className="row">
            {alert.state === "new" && (
              <Button
                look="main"
                disabled={saving}
                onClick={() =>
                  save(async () => {
                    const result = await resolveAlert(alert.id);
                    if (result.ok) onClose();
                    return result;
                  }, "Marked resolved")
                }
              >
                Mark resolved
              </Button>
            )}
            {alert.state === "disputed" && <ButtonLink href={alertsAddress("disputes")}>Open the dispute</ButtonLink>}
            <Button onClick={() => write(true)}>Add a note</Button>
            {timeline && <ButtonLink href={timeline}>Open timeline</ButtonLink>}
          </div>
        ) : (
          <p className="note">You can see alerts but not change them.</p>
        )}
        {alert.notes.length > 0 && (
          <Panel title="Notes" flush>
            {alert.notes.map((note, place) => (
              <div className="li" key={place}>
                <div className="bd">
                  <b>{note.by}</b>
                  <p style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>{note.text}</p>
                </div>
                <span className="ts">{momentWords(note.at, when, true)}</span>
              </div>
            ))}
          </Panel>
        )}
      </div>
      {writing && (
        <FormPopup
          title="Add a note"
          save={(typed) => addNote(alert.id, typed)}
          done="Note added"
          onClose={() => write(false)}
        >
          <TextArea name="note" label="Note" placeholder="What you checked or decided" maxLength={500} />
        </FormPopup>
      )}
    </SidePanel>
  );
}

function Disputes({ disputes, mayDecide }: { disputes: Dispute[]; mayDecide: boolean }) {
  const words = useTerms();
  const [saving, save] = useSaving();
  const decide = ({ id, number, who }: Dispute, accept: boolean) =>
    save(
      () => decideDispute(id, accept),
      `Dispute ${number} ${accept ? "accepted" : "rejected"} · ${who} is told in the app`,
    );
  return (
    <Panel title="Disputes on alerts" flush>
      <Table
        rows={disputes}
        rowKey={({ id }) => id}
        empty="Nothing to show."
        columns={[
          { head: "Dispute", cell: ({ number }) => <span className="mono">{number}</span> },
          { head: "Person", cell: ({ who }) => who },
          { head: "Alert", cell: (dispute) => nameOf(dispute, words) },
          { head: "Their comment", wrap: true, cell: ({ comment }) => comment },
          {
            head: "Status",
            cell: ({ state }) => <Badge kind={disputeWords[state][0]}>{disputeWords[state][1]}</Badge>,
          },
          {
            head: "",
            cell: (dispute) =>
              mayDecide && dispute.state === "waiting" ? (
                <span className="row nw">
                  <Button small disabled={saving} onClick={() => decide(dispute, true)}>
                    Accept
                  </Button>
                  <Button small disabled={saving} onClick={() => decide(dispute, false)}>
                    Reject
                  </Button>
                </span>
              ) : (
                "—"
              ),
          },
        ]}
      />
    </Panel>
  );
}
