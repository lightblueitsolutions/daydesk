"use client";

import { useId, useState, type ReactNode } from "react";
import { momentOf } from "@/lib/dates";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { Icon } from "@/ui/icon";
import { Badge } from "@/ui/marks";
import { useSaving } from "@/ui/saving";
import { answerRequest } from "./actions";
import { listName, verdictWords, type AskedApp, type Verdict } from "./list";

const allowing: Verdict[] = ["productive", "neutral"];

/** What people asked for from the window at their device (03-screens.md section 12). What waits has a line of its own, and what was
 * answered in the last 7 days folds away below. */
export function Requests({ requests, timeZone }: { requests: AskedApp[]; timeZone: string }) {
  const [saving, save] = useSaving();
  const [allowed, setAllowed] = useState<AskedApp>();
  const waiting = requests.filter(({ state }) => state === "waiting");
  const answered = requests.filter(({ state }) => state !== "waiting");
  const when = (at: string) => momentOf(at, timeZone).replace(/ \d{4},/, "");
  const said = ({ who, name, device, note, times, asked_at }: AskedApp) => (
    <>
      <b>
        {who ?? "Someone at a shared computer"} asks to use {name}
      </b>{" "}
      on {device}
      {note && `: "${note}"`} · {when(asked_at)}
      {times > 1 && ` · ${times} times`}
    </>
  );
  return (
    <>
      {waiting.map((request) => (
        <div className="ban" key={request.id}>
          <Icon name="message" />
          <span className="sp" style={{ overflowWrap: "anywhere" }}>
            {said(request)}
          </span>
          {request.lists ? (
            <>
              <Button small disabled={saving} aria-label={`Allow ${request.name}`} onClick={() => setAllowed(request)}>
                Allow
              </Button>
              <Button
                small
                look="quiet"
                disabled={saving}
                aria-label={`Decline ${request.name}`}
                onClick={() => save(() => answerRequest(request.id, { allow: false }), "Declined")}
              >
                Decline
              </Button>
            </>
          ) : (
            <Badge kind="warning">Waiting</Badge>
          )}
        </div>
      ))}
      {answered.length > 0 && (
        <details className="pf-more">
          <summary>Answered in the last 7 days ({answered.length})</summary>
          <div>
            {answered.map((request) => (
              <p className="small" key={request.id} style={{ marginTop: 8, overflowWrap: "anywhere" }}>
                {said(request)}. {request.state === "allowed" ? "Allowed" : "Declined"} by{" "}
                {request.decided_by ?? "someone"}
                {request.decided_at && ` · ${when(request.decided_at)}`}
              </p>
            ))}
          </div>
        </details>
      )}
      {allowed && <Allow request={allowed} onClose={() => setAllowed(undefined)} />}
    </>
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
