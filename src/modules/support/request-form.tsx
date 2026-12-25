"use client";

import { useLayoutEffect, useState } from "react";
import { FormProblem, PageForm, SendButton, TextArea, TextField } from "@/ui/form";
import { StatusMark } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { sendRequest, type RequestAnswer } from "./request-action";

const locked = { background: "var(--surface-sunken)" };

/** Writes to DayDesk's help desk. The two boxes on top only show what the server fills in by itself. */
export function RequestForm({ orgId, email, superAdmin }: { orgId: string; email: string; superAdmin: boolean }) {
  return (
    <PageForm<RequestAnswer> action={sendRequest} first={{}} head={(answer) => <Note {...{ answer, email }} />}>
      {(answer) => (
        <Panel title="Write to DayDesk support">
          <div className="grid g2">
            <TextField
              name="org_id"
              label="Organisation ID"
              value={orgId}
              readOnly
              mono
              hint="Filled in for you. It can't be changed"
              style={locked}
            />
            <TextField
              name="reply_to"
              label="Answer goes to"
              value={email}
              readOnly
              style={locked}
              hint={
                superAdmin
                  ? "Your email address in DayDesk"
                  : "Your email address in DayDesk. If it's wrong, ask your company's Super Admin to change it"
              }
            />
          </div>
          <TextField name="subject" label="Subject" autoComplete="off" />
          <TextArea
            name="content"
            label="Content"
            rows={8}
            hint="What you did, what you expected and what happened. Leave out passwords and codes"
          />
          <p className="note" style={{ marginBottom: 12 }}>
            DayDesk adds your name, User ID, role, company, browser and system (such as Windows), and nothing else.
          </p>
          <FormProblem>
            {answer.problem}
            {answer.problem && answer.signIn && (
              <>
                {" "}
                <a href={answer.signIn}>Sign in</a>
              </>
            )}
            {answer.problem && answer.writeTo && (
              <>
                {" "}
                You can also write to <a href={`mailto:${answer.writeTo}`}>{answer.writeTo}</a> yourself.
              </>
            )}
          </FormProblem>
          <SendButton look="main">Send</SendButton>
        </Panel>
      )}
    </PageForm>
  );
}

function Note({ answer, email }: { answer: RequestAnswer; email: string }) {
  const [seen, setSeen] = useState<RequestAnswer>();
  // Next.js keeps the page out of sight for whoever comes back to it. "Sent" would then stand above a new request.
  useLayoutEffect(() => () => setSeen(answer), [answer]);
  const sent = answer.sent && !answer.problem && answer !== seen;
  return (
    <div className="ban info" role="status">
      {sent && <StatusMark kind="success" />}
      <span className="sp">
        {sent && "Sent to DayDesk support. "}The answer comes to your email inbox, <b>{email}</b>, not inside DayDesk.
      </span>
    </div>
  );
}
