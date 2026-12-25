"use client";

import { useRouter } from "next/navigation";
import { useId, useOptimistic, useState, type ReactNode } from "react";
import { dayOf } from "@/lib/dates";
import { count, duration } from "@/lib/formats";
import type { ScopeChoices } from "@/modules/scope/picker";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { Figures } from "@/ui/figures";
import { Fresh } from "@/ui/fresh";
import { Icon } from "@/ui/icon";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { markName } from "./actions";
import { Decides } from "./decides";
import {
  aboutKinds,
  countWords,
  listName,
  namesOnAPage,
  newProfile,
  orderWords,
  profileAddress,
  profilesPage,
  scopeWords,
  sinces,
  sinceWords,
  verdicts,
  verdictWords,
  type ProfilesPage,
  type AskedApp,
  type Since,
  type Unlisted,
  type Verdict,
} from "./list";
import { AskedFor } from "./requests";
import { SheetDownload, SheetUpload } from "./sheet-popups";

const AddProfile = () => (
  <ButtonLink look="main" icon="plus" href={newProfile}>
    New profile
  </ButtonLink>
);

export const ProfilesHead = ({ actions }: { actions?: ReactNode }) => {
  const words = useTerms();
  return (
    <PageHead
      title="Productivity Profiles"
      description={`What counts as productive, neutral or unproductive, and for whom. The closest one that names an app decides: ${orderWords(words)}. What no list names is neutral.`}
      actions={actions}
    />
  );
};

/** What those who may change profiles need besides: what was used and isn't marked, and whom they can ask about. */
export type Tools = {
  unlisted: Unlisted;
  find: string;
  page: number;
  people: ScopeChoices["people"];
  devices: NonNullable<ScopeChoices["devices"]>;
};

/** Every profile of the company, its own list first (S59). */
export function Profiles(props: { page: ProfilesPage; requests: AskedApp[]; tools?: Tools; timeZone: string }) {
  const { page, requests, tools, timeZone } = props;
  const { profiles, figures, may_change } = page;
  const words = useTerms();
  const [asking, setAsking] = useState<"download" | "upload">();
  const close = () => setAsking(undefined);
  const uncovered = figures.shared_devices - figures.shared_covered;
  return (
    <>
      <ProfilesHead
        actions={
          may_change && (
            <>
              <Button icon="download" onClick={() => setAsking("download")}>
                Download a sheet
              </Button>
              <Button icon="upload" onClick={() => setAsking("upload")}>
                Upload a sheet
              </Button>
              <AddProfile />
            </>
          )
        }
      />
      <div className="stack">
        <Figures
          figures={[
            { label: "Profiles", value: figures.profiles, icon: "sliders", note: "besides the company list" },
            { label: "Apps and websites marked", value: figures.entries, icon: "tag", note: "on all lists together" },
            ...(figures.unlisted === undefined
              ? []
              : ([
                  {
                    label: "Used, but on no list",
                    value: figures.unlisted,
                    mark: figures.unlisted ? "warning" : "success",
                    note: "in the last 30 days",
                  },
                ] as const)),
            {
              label: "Shared devices without a profile",
              value: uncovered,
              mark: uncovered ? "warning" : "success",
              note: uncovered ? "only the company list counts there" : `of ${figures.shared_devices}`,
            },
          ]}
        />
        {requests.length > 0 && <AskedFor requests={requests} timeZone={timeZone} />}
        <Panel title="Profiles" flush>
          <Table
            rows={profiles}
            rowKey={({ id }) => id ?? "company"}
            href={({ id }) => profileAddress(id)}
            empty="No profile yet."
            columns={[
              {
                head: "Profile",
                wrap: true,
                cell: ({ id, name }) => (
                  <span>
                    <b>{listName(name)}</b>
                    {!id && (
                      <>
                        <br />
                        <span className="small muted">Counts where no profile says something</span>
                      </>
                    )}
                  </span>
                ),
              },
              {
                head: "Applies to",
                wrap: true,
                cell: ({ id, scope }) => (id ? short(scopeWords(scope, words)) : "Everyone"),
              },
              { head: "What is in it", wrap: true, cell: ({ counts, rest }) => countWords(counts, rest) },
              {
                head: "Covers",
                cell: ({ people, devices }) => (
                  <span>
                    {count(people, "person", "people")}
                    <br />
                    <span className="small muted">{count(devices, "device")}</span>
                  </span>
                ),
              },
              {
                head: "Updated",
                cell: ({ updated_at, by }) => (
                  <span className="small">
                    {updated_at ? [dayOf(updated_at, timeZone), by && `by ${by}`].filter(Boolean).join(" ") : "Never"}
                  </span>
                ),
              },
            ]}
          />
        </Panel>
        {tools && (
          // An answer from before a change isn't true any more after it.
          <Fresh>
            <Decides people={tools.people} devices={tools.devices} />
          </Fresh>
        )}
        {tools && <Unmarked tools={tools} profiles={profiles} />}
      </div>
      {asking === "download" && <SheetDownload onClose={close} />}
      {asking === "upload" && <SheetUpload onClose={close} />}
    </>
  );
}

const short = (text: string) => (text.length > 120 ? `${text.slice(0, 117)}…` : text);
const unlistedAddress = (find: string, page = 1) => {
  const asked = new URLSearchParams({ ...(find && { find }), ...(page > 1 && { page: `${page}` }) });
  return asked.size ? `${profilesPage}?${asked}` : profilesPage;
};

/** What people used that no list names, the longest used first. */
function Unmarked({ tools, profiles }: { tools: Tools; profiles: ProfilesPage["profiles"] }) {
  const { unlisted, find, page } = tools;
  const router = useRouter();
  const [list, setList] = useState("company");
  const [since, setSince] = useState<Since>("today");
  const target = profiles.some(({ id }) => id === list) ? list : "company";
  return (
    <Panel title="Used, but on no list" flush>
      <div className="row" style={{ padding: "12px 16px", gap: 12, alignItems: "flex-end" }}>
        <Choice label="Mark them on" value={target} choose={setList}>
          {profiles.map(({ id, name }) => (
            <option key={id ?? "company"} value={id ?? "company"}>
              {listName(name)}
            </option>
          ))}
        </Choice>
        <Choice label="Counts" value={since} choose={(value) => setSince(value as Since)}>
          {sinces.map((one) => (
            <option key={one} value={one}>
              {sinceWords[one][0]}
            </option>
          ))}
        </Choice>
        <form
          className="fld"
          style={{ flex: 1, minWidth: 180, margin: 0 }}
          onSubmit={(event) => {
            event.preventDefault();
            const typed = String(new FormData(event.currentTarget).get("find")).trim();
            router.replace(unlistedAddress(typed), { scroll: false });
          }}
        >
          <label htmlFor="find-used">Search</label>
          <input
            className="inp"
            id="find-used"
            name="find"
            type="search"
            key={find}
            defaultValue={find}
            maxLength={80}
            placeholder="App or website, then Enter"
          />
        </form>
      </div>
      <Table
        rows={unlisted.rows}
        rowKey={({ kind, name }) => `${kind} ${name}`}
        empty={
          unlisted.found
            ? "Nothing is left on this page. The page before has more."
            : find
              ? "Nothing with this name."
              : "Everything that was used in the last 30 days is on a list, or nothing was used yet."
        }
        columns={[
          {
            head: "App or website",
            wrap: true,
            cell: ({ kind, name }) => (
              // One part, so that a phone keeps the icon beside the name.
              <span>
                <Icon name={aboutKinds[kind][1]} size={14} /> {name}
              </span>
            ),
          },
          { head: "Used for", number: true, cell: ({ minutes }) => duration(minutes) },
          {
            head: "By",
            cell: ({ people, devices }) =>
              [people && count(people, "person", "people"), devices && count(devices, "shared device")]
                .filter(Boolean)
                .join(", "),
          },
          {
            head: "Group",
            cell: ({ kind, name }) => <Marker list={target} since={since} kind={kind} name={name} />,
          },
        ]}
      />
      <Pager page={page} size={namesOnAPage} total={unlisted.found} address={(other) => unlistedAddress(find, other)} />
    </Panel>
  );
}

function Choice(props: { label: string; value: string; choose: (value: string) => void; children: ReactNode }) {
  const id = useId();
  return (
    <div className="fld" style={{ width: 200, maxWidth: "100%", margin: 0 }}>
      <label htmlFor={id}>{props.label}</label>
      <select className="inp" id={id} value={props.value} onChange={(event) => props.choose(event.target.value)}>
        {props.children}
      </select>
    </div>
  );
}

function Marker({ list, since, kind, name }: { list: string; since: Since; kind: "app" | "site"; name: string }) {
  const [saving, save] = useSaving();
  const [shown, show] = useOptimistic<Verdict | "">("");
  return (
    <select
      className="inp"
      style={{ width: 150, height: 26 }}
      aria-label={`Group for ${name}`}
      value={shown}
      disabled={saving}
      onChange={(event) => {
        const verdict = event.target.value as Verdict;
        save(
          () => markName(list, { kind, name, verdict }, since),
          "Saved",
          () => show(verdict),
        );
      }}
    >
      <option value="" disabled>
        Choose a group
      </option>
      {verdicts.map((verdict) => (
        <option key={verdict} value={verdict}>
          {verdictWords[verdict]}
        </option>
      ))}
    </select>
  );
}
