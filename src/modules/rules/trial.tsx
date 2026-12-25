"use client";

import { momentOf } from "@/lib/dates";
import { count } from "@/lib/formats";
import { aboutKinds, profilesPage } from "@/modules/profiles/list";
import { ButtonLink } from "@/ui/button";
import { Icon } from "@/ui/icon";
import { Panel } from "@/ui/page";
import { Table } from "@/ui/table";
import type { RulePage } from "./rules";

type Trial = NonNullable<RulePage["trial"]>;

/** What a rule on trial would have stopped, so that whoever made it sees what is missing on the profile. */
export const TrialList = ({ trial, timeZone }: { trial: Trial; timeZone: string }) => (
  <div style={{ marginBottom: 16 }}>
    <Panel title="On trial: what it would have stopped in the last 7 days" flush>
      <Table
        rows={trial.names}
        rowKey={({ kind, name }) => `${kind} ${name}`}
        empty="Nothing yet. Devices send what was used every few minutes."
        columns={[
          {
            head: "App or website",
            wrap: true,
            cell: ({ kind, name }) => (
              <span>
                <Icon name={aboutKinds[kind][1]} size={14} /> {name}
              </span>
            ),
          },
          { head: "Times", number: true, cell: ({ times }) => times },
          {
            head: "By",
            cell: ({ people, devices }) =>
              [people > 0 && count(people, "person", "people"), count(devices, "device")].filter(Boolean).join(" on "),
          },
          { head: "Last", cell: ({ last_at }) => momentOf(last_at, timeZone).replace(/ \d{4},/, "") },
        ]}
      />
      <div className="stack" style={{ padding: "0 16px 12px" }}>
        <p className="note">
          {trial.count > trial.names.length && `The first ${trial.names.length} of ${trial.count}. `}
          Is something here that people need? Add it to the profile, then choose &quot;For real&quot; in block 5.
        </p>
        <div className="row">
          <ButtonLink href={profilesPage}>Productivity Profiles</ButtonLink>
        </div>
      </div>
    </Panel>
  </div>
);
