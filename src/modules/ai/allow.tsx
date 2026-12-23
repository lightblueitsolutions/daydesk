"use client";

import { useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { CardFoot, CardHead } from "@/modules/sign-in/card";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { FormProblem } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Facts } from "@/ui/page";
import { allow } from "./actions";
import { assistantPage } from "./address";

type Props = {
  app: string;
  person: string;
  role: string;
  company: string;
  refused: "role" | "switch" | null;
  /** Which app it is, where it goes back to and what it has to prove. */
  asked: { app: string; back: string; challenge: string; state: string | null };
  /** Back to the app with a No. */
  no: string;
};

/** Where the app gets its answer, in words. Its name is only what it calls itself; this is where the key really goes. */
export function whereTo(back: string) {
  const { protocol, hostname } = new URL(back);
  if (["localhost", "127.0.0.1", "[::1]"].includes(hostname)) return "An app on this computer";
  return protocol === "https:" ? hostname : `An app on this computer (${protocol.slice(0, -1)})`;
}

/** Its name can be one long word. */
const anyName = { overflowWrap: "anywhere" } as const;

/** "Connect ... to DayDesk": the one page where a person lets an assistant in. */
export function AllowCard({ app, person, role, company, refused, asked, no }: Props) {
  const { task } = useTerms();
  const [problem, setProblem] = useState<string>();
  const [connected, setConnected] = useState(false);
  const [busy, start] = useTransition();
  const press = () =>
    start(async () => {
      setProblem(undefined);
      const made = await allow(asked.app, asked.back, asked.challenge, asked.state).catch((error) => {
        unstable_rethrow(error);
        return { ok: false as const, problem: "Couldn't connect. Try again." };
      });
      if (!made.ok) return setProblem(made.problem);
      setConnected(true);
      location.assign(made.answer);
    });
  if (connected)
    return (
      <>
        <CardHead title={`${app} is connected`} />
        <div className="cb stack" style={anyName}>
          <p>Go back to {app}. You can close this page.</p>
          <p className="small muted">You can end it at any time on your AI Assistant page.</p>
          <div className="row">
            <ButtonLink href={assistantPage}>Open AI Assistant</ButtonLink>
          </div>
        </div>
        <CardFoot />
      </>
    );
  if (refused)
    return (
      <>
        <CardHead title={`Can't connect ${app}`} />
        <div className="cb stack" style={anyName}>
          <p>
            {refused === "role"
              ? `Your role, ${role}, doesn't include AI assistants. Ask your Super Admin.`
              : `Your AI access is off. Switch it on, then start again in ${app}.`}
          </p>
          <div className="row">
            {refused === "switch" && (
              <ButtonLink look="main" href={assistantPage}>
                Open AI Assistant
              </ButtonLink>
            )}
            <Button onClick={() => location.assign(no)}>Go back to {app}</Button>
          </div>
        </div>
        <CardFoot />
      </>
    );
  return (
    <>
      <CardHead title={`Connect ${app} to DayDesk`} />
      <div className="cb stack" style={anyName}>
        <p>
          <b>{app}</b> wants to connect to your account.
        </p>
        <Facts
          facts={[
            ["You", person],
            ["Company", company],
            ["Goes back to", whereTo(asked.back), true],
          ]}
        />
        <ul className="small" style={{ margin: 0, paddingLeft: 20, lineHeight: "22px" }}>
          <li>It sees what you can see in DayDesk, and nothing more.</li>
          <li>It can add and change {task.many}, comment and use your timer, in your name.</li>
          <li>It can&apos;t delete, change settings, or see screenshots, recordings or live view.</li>
          <li>Everything it does is written down. You and your Super Admin can see it.</li>
        </ul>
        <p className="small muted">
          <Icon name="warning" size={14} /> Allow it only if you started this yourself just now. An app chooses its own
          name, and DayDesk can&apos;t check it.
        </p>
        <FormProblem>{problem}</FormProblem>
        <div className="row">
          <Button look="main" disabled={busy} onClick={press}>
            Allow
          </Button>
          <Button disabled={busy} onClick={() => location.assign(no)}>
            Cancel
          </Button>
        </div>
      </div>
      <CardFoot />
    </>
  );
}
