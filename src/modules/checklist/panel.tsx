"use client";

import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { Icon } from "@/ui/icon";
import { Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { tickStep } from "./actions";
import { progressWords, stepsIn, type Done } from "./steps";

/** The first things to do in a new company. Most of them tick themselves. */
export function Checklist({ done }: { done: Done }) {
  const words = useTerms();
  const [saving, save] = useSaving();
  const steps = stepsIn(done);
  const share = steps.filter(({ step }) => done[step]).length / steps.length;
  return (
    <Panel title={progressWords(done)}>
      <div className="bar" style={{ marginBottom: 12 }}>
        <span style={{ width: `${share * 100}%`, background: "var(--success)" }} />
      </div>
      {steps.map(({ step, says, href }) => (
        <div className={done[step] ? "check done" : "check"} key={step}>
          <span className="cb">{done[step] && <Icon name="check" size={12} />}</span>
          <span className="sp">
            {says(words)}
            {done[step] && <span className="sr">, done</span>}
          </span>
          {!done[step] && (
            <>
              {href && (
                <ButtonLink small href={href}>
                  Open
                </ButtonLink>
              )}
              <Button small disabled={saving} onClick={() => save(() => tickStep(step), "Ticked")}>
                Mark done
              </Button>
            </>
          )}
        </div>
      ))}
    </Panel>
  );
}
