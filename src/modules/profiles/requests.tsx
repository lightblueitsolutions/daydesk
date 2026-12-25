"use client";

import { useId, useState, type ReactNode } from "react";
import { momentOf } from "@/lib/dates";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { Icon } from "@/ui/icon";
import { Badge } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { answerRequest } from "./actions";
import { aboutKinds, listName, verdictWords, type AskedApp, type Verdict } from "./list";

const allowing: Verdict[] = ["productive", "neutral"];

/** What people asked for from the window at their device (03-screens.md section 12). Those that wait come first. */
export function AskedFor({ requests, timeZone }: { requests: AskedApp[]; timeZone: string }) {
  const [saving, save] = useSaving();
  const [allowed, setAllowed] = useState<AskedApp>();
  const waiting = requests.filter(({ state }) => state === "waiting").length;
  const when = (at: string) => momentOf(at, timeZone).replace(/ \d{4},/, "");
  return (
    <Panel title={waiting ? `Asked for · ${waiting} waiting` : "Asked for"} flush>
      <Table
        rows={requests}
        rowKey={({ id }) => id}
        empty="Nobody asked for anything."
        columns={[
          {
            head: "App or website",
            wrap: true,
            cell: ({ kind, name, note }) => (
              <span>
                <Icon name={aboutKinds[kind][1]} size={14} /> <b>{name}</b>
                {note && (
                  <>
                    <br />
                    <span className="small muted">&quot;{note}&quot;</span>
                  </>
                )}
              </span>
            ),
          },
          {
            head: "By",
            wrap: true,
            cell: ({ who, device }) => (
              <span>
                {who ?? "Someone at a shared device"}
                <br />
                <span className="small muted">{device}</span>
              </span>
            ),
          },
          {
            head: "Asked",
            cell: ({ asked_at, times }) => (
              <span className="small">
                {when(asked_at)}
                {times > 1 && ` · ${times} times`}
              </span>
            ),
          },
          {
            head: "Answer",
            cell: (request) =>
              request.state === "waiting" ? (
                request.lists ? (
                  <span className="row nw">
                    <Button small disabled={saving} onClick={() => setAllowed(request)}>
                      Allow
                    </Button>
                    <Button
                      small
                      look="quiet"
                      disabled={saving}
                      onClick={() => save(() => answerRequest(request.id, { allow: false }), "Declined")}
                    >
                      Decline
                    </Button>
                  </span>
                ) : (
                  <Badge kind="warning">Waiting</Badge>
                )
              ) : (
                <span className="small">
                  {request.state === "allowed" ? "Allowed" : "Declined"} by {request.decided_by ?? "someone"}
                  {request.decided_at && ` · ${when(request.decided_at)}`}
                </span>
              ),
          },
        ]}
      />
      {allowed && <Allow request={allowed} onClose={() => setAllowed(undefined)} />}
    </Panel>
  );
}

/** Where it goes and with which mark. */
function Allow({ request, onClose }: { request: AskedApp; onClose: () => void }) {
  const { id, name, takes_off } = request;
  const lists = request.lists ?? [];
  const [saving, save] = useSaving();
  const [list, setList] = useState(lists[0]?.id ?? "company");
  const [verdict, setVerdict] = useState<Verdict>("productive");
  return (
    <Popup title={`Allow ${name}?`} onClose={onClose}>
      <div className="bb stack">
        <p>
          {takes_off
            ? "It goes off the profile that this rule keeps people away from, for everyone whom the rule covers. Older reports stay as they are."
            : "It goes on the profile you choose, for everyone whom that profile is for. It counts from today on."}
        </p>
        <Choice label={takes_off ? "Take it off" : "Put it on"} value={list} choose={setList}>
          {lists.map((one) => (
            <option key={one.id ?? "company"} value={one.id ?? "company"}>
              {listName(one.name)}
            </option>
          ))}
        </Choice>
        {!takes_off && (
          <Choice label="As" value={verdict} choose={(value) => setVerdict(value as Verdict)}>
            {allowing.map((one) => (
              <option key={one} value={one}>
                {verdictWords[one]}
              </option>
            ))}
          </Choice>
        )}
      </div>
      <div className="bf">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          look="main"
          disabled={saving}
          onClick={() => {
            save(() => answerRequest(id, { allow: true, list: list === "company" ? null : list, verdict }), "Allowed");
            onClose();
          }}
        >
          Allow
        </Button>
      </div>
    </Popup>
  );
}

function Choice(props: { label: string; value: string; choose: (value: string) => void; children: ReactNode }) {
  const box = useId();
  return (
    <div className="fld" style={{ margin: 0 }}>
      <label htmlFor={box}>{props.label}</label>
      <select className="inp" id={box} value={props.value} onChange={(event) => props.choose(event.target.value)}>
        {props.children}
      </select>
    </div>
  );
}
