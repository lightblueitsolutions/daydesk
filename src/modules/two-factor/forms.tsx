"use client";

import { useState, type ReactNode } from "react";
import { stepPage, steps } from "@/modules/sign-in/addresses";
import { CardHead } from "@/modules/sign-in/card";
import { CodeField, Kept, SignOutFoot } from "@/modules/sign-in/forms";
import { ButtonLink } from "@/ui/button";
import { FormProblem, PageForm, SendButton, TextField } from "@/ui/form";
import { setUpStep, verifyStep, type StepAnswer } from "./actions";
import { BackupCodes } from "./backup-codes";

export type Going = { next?: string; site?: string; then?: string };

const KeptWay = ({ next, site, then, by }: Going & { by?: string }) => (
  <>
    <Kept name="next" value={next} />
    <Kept name="site" value={site} />
    <Kept name="then" value={then} />
    <Kept name="by" value={by} />
  </>
);

/** A quiet link to the same step, done another way. */
const OtherWay = ({ href, children }: { href: string; children: string }) => (
  <ButtonLink look="quiet" small href={href}>
    {children}
  </ButtonLink>
);

const Step = ({
  title,
  action,
  sent,
  children,
}: {
  title: string;
  action: (last: StepAnswer, typed: FormData) => Promise<StepAnswer>;
  sent?: boolean;
  children: (answer: StepAnswer) => ReactNode;
}) => (
  <>
    <PageForm<StepAnswer>
      action={action}
      first={{ sent }}
      className="cb stack"
      head={(answer) => <CardHead title={answer.codes ? "Backup codes" : title} />}
    >
      {children}
    </PageForm>
    <SignOutFoot />
  </>
);

export function VerifyForm(props: {
  by: "app" | "email";
  username: string;
  address: string;
  /** The code went out right after the password. */
  sent: boolean;
  rememberDays: number;
  hasBackupCodes: boolean;
  going: Going;
}) {
  const { by, going } = props;
  return (
    <Step title="Two-factor code" action={verifyStep} sent={by === "app" || props.sent}>
      {(answer) => (
        <>
          <p className="small" role="status">
            {by === "app" ? (
              <>
                Enter the 6-digit code from your authenticator app for <b>{props.username}</b>.
              </>
            ) : answer.sent ? (
              <>
                Enter the 6-digit code we emailed to <b>{props.address}</b>.
              </>
            ) : (
              <>
                We&apos;ll email a 6-digit code to <b>{props.address}</b>.
              </>
            )}
          </p>
          <KeptWay {...going} />
          {answer.sent && (
            <>
              <CodeField hint={by === "app" ? "A new one every 30 seconds." : undefined} />
              {props.rememberDays > 0 && (
                <label className="row small">
                  <input type="checkbox" name="remember" value="yes" />
                  Remember this computer for {props.rememberDays} {props.rememberDays === 1 ? "day" : "days"}
                </label>
              )}
            </>
          )}
          <FormProblem>{answer.problem}</FormProblem>
          {answer.sent && <SendButton look="main">Verify</SendButton>}
          {by === "email" && (
            <SendButton look={answer.sent ? "quiet" : "main"} small={answer.sent} name="step" value="send">
              {answer.sent ? "Send a new code" : "Email me a code"}
            </SendButton>
          )}
          {props.hasBackupCodes ? (
            <OtherWay href={stepPage(steps.code, { ...going, by: "backup" })}>Use a backup code</OtherWay>
          ) : (
            <p className="small muted">Lost your phone? Ask an Admin to reset two-factor.</p>
          )}
        </>
      )}
    </Step>
  );
}

export const BackupCodeForm = ({ going }: { going: Going }) => (
  <Step title="Backup code" action={verifyStep}>
    {(answer) => (
      <>
        <p className="small">Enter one of your backup codes. Each one works once.</p>
        <KeptWay {...going} by="backup" />
        <TextField name="code" label="Backup code" mono autoComplete="off" autoCapitalize="none" spellCheck={false} />
        <FormProblem>{answer.problem}</FormProblem>
        <SendButton look="main">Verify</SendButton>
        <OtherWay href={stepPage(steps.code, going)}>Use my two-factor code</OtherWay>
      </>
    )}
  </Step>
);

type SetUpProps = {
  /** Why this page opened, in one line. */
  reason: string;
  going: Going;
  /** The other way, where the role and the sign-in allow it. */
  otherWay: boolean;
};

/** What the page shows once two-factor is on: for a Super Admin the backup codes, before anything else opens. */
function SetUp({
  going,
  by,
  sent,
  children,
}: Pick<SetUpProps, "going"> & { by: "app" | "email"; sent?: boolean; children: (answer: StepAnswer) => ReactNode }) {
  return (
    <Step title="Set up two-factor" action={setUpStep} sent={sent}>
      {(answer) => (
        <>
          <KeptWay {...going} by={by} />
          {answer.codes ? (
            <>
              <BackupCodes codes={answer.codes} />
              <FormProblem>{answer.problem}</FormProblem>
              <SendButton look="main" name="step" value="finish">
                Continue
              </SendButton>
            </>
          ) : (
            children(answer)
          )}
        </>
      )}
    </Step>
  );
}

export function SetUpAppForm(
  props: SetUpProps & { secret: string; typedKey: string; qr: { size: number; path: string } },
) {
  // Saving can draw the page again with a new secret. The one on the person's phone stays the one that counts.
  const [{ secret, typedKey, qr }] = useState(props);
  return (
    <SetUp going={props.going} by="app">
      {(answer) => (
        <>
          <p className="small">{props.reason}</p>
          <p className="small">
            Scan this picture with an authenticator app on your phone, such as Google Authenticator or Microsoft
            Authenticator.
          </p>
          <svg
            role="img"
            aria-label="QR code for your authenticator app"
            viewBox={`0 0 ${qr.size} ${qr.size}`}
            width={176}
            height={176}
            shapeRendering="crispEdges"
            // A phone reads it only as dark on light, also when the page is dark.
            data-theme="light"
            style={{ alignSelf: "center", background: "var(--surface)" }}
          >
            <path d={qr.path} fill="var(--ink)" />
          </svg>
          <p className="small">
            No camera? Type this key into the app: <code className="mono">{typedKey}</code>
          </p>
          <Kept name="secret" value={secret} />
          <CodeField label="Code" hint="The 6 digits that the app shows now." />
          <FormProblem>{answer.problem}</FormProblem>
          <SendButton look="main">Turn on</SendButton>
          {props.otherWay && (
            <OtherWay href={stepPage(steps.setUp, { ...props.going, by: "email" })}>
              Use an emailed code instead
            </OtherWay>
          )}
        </>
      )}
    </SetUp>
  );
}

export const SetUpEmailForm = (props: SetUpProps & { address: string }) => (
  <SetUp going={props.going} by="email">
    {(answer) => (
      <>
        <p className="small">{props.reason}</p>
        <p className="small" role="status">
          {answer.sent ? "Enter the 6-digit code we emailed to " : "At each sign-in we'll email a 6-digit code to "}
          <b>{props.address}</b>.
        </p>
        {answer.sent && <CodeField />}
        <FormProblem>{answer.problem}</FormProblem>
        {answer.sent && <SendButton look="main">Turn on</SendButton>}
        <SendButton look={answer.sent ? "quiet" : "main"} small={answer.sent} name="step" value="send">
          {answer.sent ? "Send a new code" : "Email me a code"}
        </SendButton>
        {props.otherWay && (
          <OtherWay href={stepPage(steps.setUp, props.going)}>Use an authenticator app instead</OtherWay>
        )}
      </>
    )}
  </SetUp>
);

/** When the role takes emailed codes only, one mailbox would be both steps. */
export const UsePassword = () => (
  <>
    <CardHead title="Sign in with your password" />
    <div className="cb stack">
      <p>Your second step is an emailed code, so the first one has to be your password. Sign out and start again.</p>
    </div>
    <SignOutFoot />
  </>
);
