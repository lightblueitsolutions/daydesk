"use client";

import { useState } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { Icon } from "@/ui/icon";
import { Tag } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { ideaGroups, ideasFor, mixed, type Allowed, type IdeaGroup } from "./abilities";
import { copyText } from "./copy";

/** A question, with the parts to fill in standing out. */
export const Said = ({ children }: { children: string }) =>
  children
    .split(/(\[[^\]]+\])/)
    .map((part, place) => (part.startsWith("[") ? <mark key={place}>{part.slice(1, -1)}</mark> : part));

export const copyQuestion = (say: string) =>
  copyText(say, say.includes("[") ? "Copied. Fill in the part in brackets." : "Question copied");

const few = 9;
/** So many stand in the band at the top already. In the list of all they come last. */
export const toBegin = 4;

/** Questions to try. Only those that this person's role, modules and logins can answer. */
export function Ideas({ allowed }: { allowed: Allowed }) {
  const ideas = ideasFor(useTerms(), allowed);
  const [group, choose] = useState<IdeaGroup | "all">("all");
  const [all, showAll] = useState(false);
  if (!ideas.length) return null;
  const groups = ideaGroups.filter(([id]) => ideas.some((idea) => idea.group === id));
  const found =
    group === "all"
      ? [...mixed(ideas).slice(toBegin), ...mixed(ideas).slice(0, toBegin)]
      : ideas.filter((idea) => idea.group === group);
  const shown = group === "all" && !all ? found.slice(0, few) : found;
  return (
    <Panel title="What you can ask" actions={<span className="small muted">Copy one into your AI app</span>}>
      <Chips
        label="Kinds of questions"
        options={[["all", `All ${ideas.length}`], ...groups]}
        chosen={group}
        choose={choose}
      />
      <ul className="ai-ideas">
        {shown.map(({ id, icon, title, say, with: tools }) => (
          <li key={id}>
            <div className="row nw">
              <Icon name={icon} />
              <h3 className="sp">{title}</h3>
              <Button small aria-label={`Copy: ${title}`} onClick={() => copyQuestion(say)}>
                Copy
              </Button>
            </div>
            <p>
              <Said>{say}</Said>
            </p>
            <div className="row ai-tools">
              {tools.map((tool) => (
                <Tag key={tool}>{tool}</Tag>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {found.length > shown.length && (
        <div className="row ai-more">
          <Button onClick={() => showAll(true)}>{`Show all ${found.length} questions`}</Button>
        </div>
      )}
    </Panel>
  );
}
