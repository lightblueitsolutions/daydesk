"use client";

import type { ReactNode } from "react";
import { count } from "@/lib/formats";
import type { ScopeChoices } from "@/modules/scope/picker";
import { useTerms } from "@/modules/words/context";
import type { Words } from "@/modules/words/words";
import { ButtonLink } from "@/ui/button";
import { Fresh } from "@/ui/fresh";
import { Badge } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { ShareBar } from "./answers";
import { CheckOne } from "./check-one";
import {
  allOf,
  linesOf,
  listName,
  named,
  newProfile,
  pickName,
  picksOn,
  placeName,
  profileAddress,
  setUpAddress,
  shareOf,
  sheetAddress,
  type AskedApp,
  type Line,
  type ListedProfile,
  type ProfilesPage,
} from "./list";
import { Requests } from "./requests";

export const ProfilesHead = ({ actions }: { actions?: ReactNode }) => {
  const { area } = useTerms();
  return (
    <PageHead
      title="Productivity Profiles"
      description={`Decide what is work and what isn't, ${area.one} by ${area.one}. Whatever nobody has decided counts as neutral.`}
      actions={actions}
    />
  );
};

/** Whom someone who may change profiles can ask about, besides the counters and teams. */
export type Asking = { people: ScopeChoices["people"]; devices: NonNullable<ScopeChoices["devices"]> };

/** Every counter and team, and what is still to answer there (S59). */
export function Profiles(props: { page: ProfilesPage; requests: AskedApp[]; asking?: Asking; timeZone: string }) {
  const { page, requests, asking, timeZone } = props;
  const words = useTerms();
  const { area, team } = words;
  const lines = linesOf(page);
  const missing = lines.filter((line) => "place" in line && line.place.kind === "area").length;
  return (
    <>
      <ProfilesHead
        actions={
          page.may_change && (
            <>
              <ButtonLink icon="table" href={sheetAddress("all")}>
                One sheet for all {area.many}
              </ButtonLink>
              <ButtonLink look="main" icon="plus" href={newProfile}>
                Set up a profile
              </ButtonLink>
            </>
          )
        }
      />
      <div className="stack">
        {requests.length > 0 && <Requests requests={requests} timeZone={timeZone} />}
        <Panel
          title={`${area.Many} and ${team.many}`}
          flush
          actions={
            <span className="small muted">
              {missing > 0 &&
                `${count(missing, area.one, area.many)} with shared computers ${missing === 1 ? "isn't" : "aren't"} set up. `}
              Shares are of the last 30 days
            </span>
          }
        >
          {lines.map((line) => (
            <PlaceLine key={line.key} line={line} words={words} mayChange={page.may_change} />
          ))}
        </Panel>
        {asking && (
          // An answer from before a change isn't true any more after it.
          <Fresh>
            <CheckOne places={page.places} {...asking} />
          </Fresh>
        )}
      </div>
    </>
  );
}

const sized = (people: number, devices: number) =>
  [people > 0 && count(people, "person", "people"), devices > 0 && count(devices, "computer")]
    .filter(Boolean)
    .join(", ");

function PlaceLine({ line, words, mayChange }: { line: Line; words: Words; mayChange: boolean }) {
  if ("place" in line) {
    const { place } = line;
    const isTeam = place.kind === "team";
    return (
      <div className="pf-place">
        <div>
          <b>{placeName(place)}</b>
          <small>
            {isTeam
              ? `${words.team.One}, ${count(place.people, "person", "people")}`
              : count(place.devices, "shared computer")}
          </small>
        </div>
        <div>
          <Badge kind="warning">Not set up</Badge>
          <small style={{ marginTop: 4 }}>Follows the whole company</small>
        </div>
        <div>
          {mayChange && (
            <ButtonLink
              look={isTeam ? undefined : "main"}
              href={setUpAddress(place)}
              aria-label={`Set up ${placeName(place)}`}
            >
              Set up
            </ButtonLink>
          )}
        </div>
      </div>
    );
  }
  const { profile } = line;
  const { title, about } = profileWords(profile, words);
  const { minutes, open } = profile;
  const share = shareOf(minutes, "open");
  return (
    <div className="pf-place">
      <div>
        <b>{title}</b>
        <small>{about}</small>
      </div>
      <div>
        {allOf(minutes) ? (
          <>
            <ShareBar minutes={minutes} />
            <small>
              {shareOf(minutes, "productive")}% productive, {shareOf(minutes, "unproductive")}% unproductive
              {open > 0 && `, ${share || "under 1"}% without an answer`}
            </small>
          </>
        ) : (
          <small>Nothing was used there in the last 30 days</small>
        )}
      </div>
      <div>
        <ButtonLink
          href={profileAddress(profile.id)}
          aria-label={`${mayChange && open > 0 ? `Answer ${open} new for` : "Open"} ${listName(profile.name)}`}
        >
          {mayChange && open > 0 ? `Answer ${open} new` : "Open"}
        </ButtonLink>
      </div>
    </div>
  );
}

/** A profile goes by whom it is for, because that is what people look for. Its own name stands below when it is another one. */
export function profileWords({ id, name, scope, people, devices }: ListedProfile, words: Words) {
  if (id === null) return { title: listName(null), about: "Counts wherever nothing closer has an answer" };
  const picks = picksOn(scope, "include").map((item) => pickName(item, words));
  const title = named(picks, 2) || listName(name);
  const own = `Profile "${name}"`;
  const about = [
    picks.length ? sized(people, devices) || "Nobody is there yet" : "For nobody yet",
    name !== title && own,
  ];
  return { title, about: about.filter(Boolean).join(". ") };
}
