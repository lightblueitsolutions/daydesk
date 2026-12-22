"use client";

import { useState, type ReactNode } from "react";
import { Button, ButtonLink } from "@/ui/button";
import { FormProblem, PageForm, PasswordField, SendButton, TextField } from "@/ui/form";
import {
  acceptInvitation,
  changePassword,
  resetPassword,
  signIn,
  signInWithCode,
  signOut,
  type CodeAnswer,
} from "./actions";
import type { Site } from "./addresses";
import { CardFoot, CardHead } from "./card";
import type { Invitation } from "./data";
import { UsernameField } from "./username-field";

const stack = "cb stack";
const passwordRule = "At least 8 characters";

const NameField = () => (
  <TextField
    name="name"
    label="Username or email"
    autoComplete="username"
    autoCapitalize="none"
    spellCheck={false}
    enterKeyHint="next"
  />
);

export const CodeField = ({ label = "Code", hint = "6 digits. It works for 10 minutes." }) => (
  <TextField
    name="code"
    label={label}
    mono
    inputMode="numeric"
    autoComplete="one-time-code"
    maxLength={7}
    placeholder="000000"
    hint={hint}
  />
);

const NewPassword = ({ label = "New password", name = "password" }: { label?: string; name?: string }) => (
  <PasswordField name={name} label={label} autoComplete="new-password" placeholder={passwordRule} />
);

export const Kept = ({ name, value }: { name: string; value?: string }) =>
  value ? <input type="hidden" name={name} value={value} /> : null;

export function SignInForm({ at, next, note }: { at: Site; next: string; note?: string }) {
  const [site, setSite] = useState(at);
  const choice = (at: Site, label: string) => (
    <button
      type="button"
      className={site === at ? "on" : undefined}
      aria-pressed={site === at}
      onClick={() => setSite(at)}
    >
      {label}
    </button>
  );
  return (
    <>
      <CardHead title="Sign in to DayDesk">
        <span className="sp" />
        <div className="seg" role="group" aria-label="Open first">
          {choice("monitor", "Monitoring")}
          {choice("work", "Work")}
        </div>
      </CardHead>
      <PageForm action={signIn} first={{}} className={stack}>
        {(answer) => (
          <>
            {note && !answer.problem && !answer.fields && (
              <p className="small" role="status">
                {note}
              </p>
            )}
            <Kept name="next" value={next} />
            <Kept name="site" value={site} />
            <NameField />
            <PasswordField name="password" label="Password" autoComplete="current-password" />
            <FormProblem>{answer.problem}</FormProblem>
            <SendButton look="main">Sign in</SendButton>
            <div className="row">
              <ButtonLink look="quiet" small href="/forgot-password">
                Forgot password?
              </ButtonLink>
              <ButtonLink
                look="quiet"
                small
                href={next !== "/" ? `/sign-in/code?${new URLSearchParams({ next })}` : "/sign-in/code"}
              >
                Sign in another way
              </ButtonLink>
            </div>
          </>
        )}
      </PageForm>
      <CardFoot />
    </>
  );
}

/** One form that first sends a code and then takes it. The name stays in its box, so a new code is one press. */
function CodeForm(props: {
  title: string;
  intro: string;
  sent: string;
  sendLabel: string;
  useLabel: string;
  action: (last: CodeAnswer, typed: FormData) => Promise<CodeAnswer>;
  next?: string;
  children?: ReactNode;
}) {
  return (
    <>
      <CardHead title={props.title} />
      <PageForm<CodeAnswer> action={props.action} first={{}} className={stack}>
        {(answer) => (
          <>
            <p className="small" role="status">
              {answer.sent ? props.sent : props.intro}
            </p>
            <Kept name="next" value={props.next} />
            <NameField />
            {answer.sent && (
              <>
                <CodeField />
                {props.children}
              </>
            )}
            <FormProblem>{answer.problem}</FormProblem>
            {answer.sent && (
              <SendButton look="main" name="step" value="use">
                {props.useLabel}
              </SendButton>
            )}
            <SendButton look={answer.sent ? "quiet" : "main"} small={answer.sent} name="step" value="send">
              {answer.sent ? "Send a new code" : props.sendLabel}
            </SendButton>
            {!answer.sent && (
              <div className="row">
                <ButtonLink look="quiet" small href="/sign-in">
                  Back to sign-in
                </ButtonLink>
              </div>
            )}
          </>
        )}
      </PageForm>
      <CardFoot />
    </>
  );
}

export const ForgotPasswordForm = () => (
  <CodeForm
    title="Forgot password"
    intro="We'll email you a code to choose a new password."
    sent="If this account can reset its password, a code has been sent."
    sendLabel="Send code"
    useLabel="Save password"
    action={resetPassword}
  >
    <NewPassword />
  </CodeForm>
);

export const SignInWithCodeForm = ({ next }: { next?: string }) => (
  <CodeForm
    title="Sign in another way"
    intro="We'll email you a code to sign in with."
    sent="If this account can sign in with a code, it has been sent."
    sendLabel="Email me a code"
    useLabel="Sign in"
    action={signInWithCode}
    next={next}
  />
);

/** Under a step that a person may not be able to finish today. */
export const SignOutFoot = () => (
  <CardFoot>
    <form action={signOut}>
      <Button type="submit" look="quiet" small>
        Sign out
      </Button>
    </form>
  </CardFoot>
);

export function ChangePasswordForm({ next, site }: { next?: string; site?: string }) {
  return (
    <>
      <CardHead title="Choose a new password" />
      <PageForm action={changePassword} first={{}} className={stack}>
        {(answer) => (
          <>
            <p className="small">Choose your own password before you go on. Nothing else opens until then.</p>
            <Kept name="next" value={next} />
            <Kept name="site" value={site} />
            <NewPassword />
            <NewPassword name="again" label="New password again" />
            <FormProblem>{answer.problem}</FormProblem>
            <SendButton look="main">Save password</SendButton>
          </>
        )}
      </PageForm>
      <SignOutFoot />
    </>
  );
}

export function InvitationForm({ link, invitation }: { link: string; invitation: Invitation }) {
  return (
    <>
      <CardHead title="Welcome to DayDesk" />
      <PageForm action={acceptInvitation} first={{}} className={stack}>
        {(answer) => (
          <>
            <p className="small">
              You&apos;ve been invited as <b>{invitation.role}</b> of <b>{invitation.company}</b>. Your User ID is{" "}
              <span className="mono">{invitation.user_number}</span>; it never changes.
            </p>
            <Kept name="link" value={link} />
            <UsernameField
              current={invitation.username}
              link={link}
              taken="That username is taken. Try another."
              hint="Unique across all of DayDesk. You can change it later."
            />
            <NewPassword />
            <FormProblem>{answer.problem}</FormProblem>
            <SendButton look="main">Set password and continue</SendButton>
          </>
        )}
      </PageForm>
      <CardFoot />
    </>
  );
}
