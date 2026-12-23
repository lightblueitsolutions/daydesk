import { ButtonLink } from "@/ui/button";
import { Panel } from "@/ui/page";
import { progressWords, type Step } from "./steps";

/** On the first page until every step is done. */
export function ChecklistReminder({ done }: { done: Record<Step, boolean> }) {
  if (Object.values(done).every(Boolean)) return null;
  return (
    <Panel
      title="Set-up checklist"
      actions={
        <ButtonLink small href="/set-checklist">
          Open
        </ButtonLink>
      }
    >
      <p className="small muted">{progressWords(done)}. It stays here until every item is done.</p>
    </Panel>
  );
}
