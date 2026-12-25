"use client";

import type { ReactNode } from "react";
import { useTerms } from "@/modules/words/context";
import { Icon } from "@/ui/icon";
import { ideasFor, mixed, type Allowed } from "./abilities";
import { CopyLink } from "./copy";
import { copyQuestion, Said, toBegin } from "./ideas";

type Props = {
  /** As it was saved, and as it is being saved. */
  isOn: boolean;
  on: boolean;
  link: string;
  allowed: Allowed;
  /** The switch. */
  children: ReactNode;
};

/** The dark band at the top: the switch and the link, beside questions to begin with. */
export function Start({ isOn, on, link, allowed, children }: Props) {
  const first = mixed(ideasFor(useTerms(), allowed)).slice(0, toBegin);
  return (
    <section className="ai-start" aria-labelledby="ai-start">
      <div>
        <h2 className="title" id="ai-start">
          Ask your own AI app about your work day
        </h2>
        <p>
          Claude, ChatGPT, Cursor and other apps can look things up in DayDesk for you. They sign in as you, so they see
          what you see and nothing more.
        </p>
        <div className="setrow">
          <div className="tx">
            <b>Let my AI assistant use DayDesk</b>
            <span>
              {on
                ? "On. It stays connected when you sign out of DayDesk. Switch off to disconnect every assistant at once."
                : "Off. Nothing can connect until you switch it on."}
            </span>
          </div>
          {children}
        </div>
        {on && isOn && (
          <div className="ai-link">
            <code>{link}</code>
            <CopyLink link={link} />
          </div>
        )}
      </div>
      {first.length > 0 && (
        <div>
          <h3 className="card-title">Questions to begin with</h3>
          {first.map(({ id, say }) => (
            <button key={id} type="button" className="ai-ask" onClick={() => copyQuestion(say)}>
              <span>
                <Said>{say}</Said>
              </span>
              <span className="ai-copy">
                <Icon name="layers" size={14} /> Copy
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
