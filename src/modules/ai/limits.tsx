"use client";

import { useTerms } from "@/modules/words/context";
import { Icon } from "@/ui/icon";
import { StatusMark, type Mark } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { abilities, never, toolsOf, type Allowed } from "./abilities";

/** What an assistant can look up and change for this person, and what none ever can. */
export function CanDo({ allowed }: { allowed: Allowed }) {
  const words = useTerms();
  const mine = toolsOf(words, allowed);
  const about = abilities(words, allowed.reports.length);
  const listed = (changes: boolean) =>
    mine
      .filter((tool) => !!tool.changes === changes)
      .map(({ name, title }) => (
        <li key={name}>
          <b>{title}</b>
          <span>{about[name]}</span>
        </li>
      ));
  const changing = listed(true);
  return (
    <Panel title="What it can do for you" flush>
      <div className="ai-can">
        <section>
          <h3>
            <Icon name="search" /> Look up
          </h3>
          <ul className="ai-looks">{listed(false)}</ul>
        </section>
        {changing.length > 0 && (
          <section>
            <h3>
              <Icon name="checkbox" /> Change, in your name
            </h3>
            <ul>{changing}</ul>
          </section>
        )}
        <section>
          <h3>
            <Icon name="lock" /> Never
          </h3>
          <ul>
            {never(allowed.has).map((said) => (
              <li key={said}>
                <span>{said}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Panel>
  );
}

const lasts: [Mark, string, string[]][] = [
  [
    "success",
    "It stays connected when",
    [
      "You sign out of DayDesk, or your sign-in ends by itself",
      "You close the browser or restart your computer",
      "You sign in somewhere else too",
    ],
  ],
  [
    "danger",
    "It ends when",
    [
      "You don't use it for 30 days",
      "You or your Super Admin disconnect it, or AI access is switched off",
      "Your password is changed or has to be, or your two-factor sign-in is reset",
      "Your role loses AI assistants, or your account is deactivated",
    ],
  ],
];

/** How long a connection lasts. Signing out has nothing to do with it. */
export const Lasting = () => (
  <Panel title="Signing out doesn't disconnect it">
    <div className="grid g2">
      {lasts.map(([kind, title, when]) => (
        <section className="ai-lasts" key={title}>
          <h3>{title}</h3>
          <ul>
            {when.map((said) => (
              <li key={said}>
                <StatusMark kind={kind} />
                <span>{said}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
    <p className="note" style={{ marginTop: 12 }}>
      It also stops while your company&apos;s DayDesk is locked. And when you or your role start to use a second step at
      sign-in, an assistant that was connected without it has to be connected once more.
    </p>
  </Panel>
);
