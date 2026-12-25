"use client";

import { Segments } from "@/ui/chips";
import { sinces, sinceWords, type Since } from "./list";

/** From when a change counts. From today on, unless someone asks for more. */
export const SinceChoice = ({ chosen, choose }: { chosen: Since; choose: (since: Since) => void }) => (
  <>
    <Segments
      label="From when it counts"
      options={sinces.map((since) => [since, sinceWords[since][0]] as const)}
      chosen={chosen}
      choose={choose}
    />
    <p className="small muted" style={{ marginTop: 8 }} role="status">
      {sinceWords[chosen][1]}
    </p>
  </>
);
