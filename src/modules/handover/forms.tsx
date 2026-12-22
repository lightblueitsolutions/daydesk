"use client";

import { useState } from "react";
import { momentOf } from "@/lib/dates";
import { CodeField, Kept } from "@/modules/sign-in/forms";
import { Button } from "@/ui/button";
import { FormPopup, FormProblem, PageForm, SelectField, SendButton, type FormAnswer } from "@/ui/form";
import { Panel } from "@/ui/page";
import { showToast } from "@/ui/toast";
import { cancelHandover, confirmHandover, startHandover } from "./actions";
import type { Choice, Handover } from "./data";

export function StartHandover({ people, roles }: { people: Choice[]; roles: Choice[] }) {
  const [owner, setOwner] = useState(people[0]?.value ?? "");
  const [role, setRole] = useState(roles[0]?.value ?? "");
  const [asking, setAsking] = useState(false);
  return (
    <Panel title="Hand over">
      {people.length === 0 ? (
        <div className="empty">Nobody else can sign in yet. Add a person first.</div>
      ) : (
        <>
          <SelectField
            name="owner"
            label="New Super Admin"
            options={people}
            value={owner}
            onChange={(event) => setOwner(event.target.value)}
          />
          <SelectField
            name="role"
            label="Your next role"
            options={roles}
            value={role}
            hint="You get it when the hand-over is finished."
            onChange={(event) => setRole(event.target.value)}
          />
          <Button look="main" icon="swap" onClick={() => setAsking(true)}>
            Hand over
          </Button>
          {asking && (
            <FormPopup
              title="Confirm hand-over"
              save={() => startHandover(owner, role)}
              saveLabel="Send codes"
              done="Codes sent to both people"
              onClose={() => setAsking(false)}
            >
              <p>We email a code to you and to the new Super Admin. Both must confirm within 24 hours.</p>
            </FormPopup>
          )}
        </>
      )}
    </Panel>
  );
}

/** The form goes away with the hand-over, so its short message can't wait for the form. */
const andSay =
  (action: (last: FormAnswer, typed: FormData) => Promise<FormAnswer>) => async (last: FormAnswer, typed: FormData) => {
    const { done, ...answer } = await action(last, typed);
    if (done) showToast(done);
    return answer;
  };
const confirm = andSay(confirmHandover);
const cancel = andSay(cancelHandover);

export function ConfirmHandover({ handover, timeZone }: { handover: Handover; timeZone: string }) {
  const { from, to, i_am, i_confirmed, they_confirmed, next_role } = handover;
  const other = i_am === "from" ? to : from;
  return (
    <Panel title="Hand over">
      <div className="stack">
        <p>
          {i_am === "from"
            ? `You are handing Super Admin over to ${to}. Your next role is ${next_role}.`
            : `${from} is handing Super Admin over to you.`}
        </p>
        <p className="small muted">
          Nothing changes until both of you have confirmed, before {momentOf(handover.expires_at, timeZone)}.
        </p>
        {i_confirmed ? (
          <p role="status">{`You have confirmed. ${other} still has to enter their code.`}</p>
        ) : (
          <PageForm action={confirm} first={{}}>
            {(answer) => (
              <>
                {they_confirmed && <p className="small">{`${other} has confirmed.`}</p>}
                <Kept name="i_am" value={i_am} />
                <CodeField label="Your code" hint="6 digits, from the email we sent you." />
                <FormProblem>{answer.problem}</FormProblem>
                <SendButton look="main">Confirm</SendButton>
              </>
            )}
          </PageForm>
        )}
        <PageForm action={cancel} first={{}}>
          {(answer) => (
            <>
              <FormProblem>{answer.problem}</FormProblem>
              <SendButton small>Cancel the hand-over</SendButton>
            </>
          )}
        </PageForm>
      </div>
    </Panel>
  );
}
