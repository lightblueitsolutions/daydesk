"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon, type IconName } from "@/ui/icon";
import { PageHead } from "@/ui/page";

type Entry = { href: string; label: string; icon: IconName; about: string };
type Group = { label: string; icon: IconName; about: string; pages: Entry[] };

/** One card for each group of settings, and a box that finds one. */
export function AllSettings({ company, groups }: { company: string; groups: Group[] }) {
  const [asked, setAsked] = useState("");
  const find = asked.trim().toLowerCase();
  const has = (...texts: string[]) => texts.join(" ").toLowerCase().includes(find);
  const shown = groups
    .map((group) => ({
      ...group,
      pages: has(group.label) ? group.pages : group.pages.filter((page) => has(page.label, page.about)),
    }))
    .filter((group) => group.pages.length);
  return (
    <>
      <PageHead
        title="Settings"
        description={`Everything that sets up how DayDesk works for ${company}. You only see what your role allows.`}
        actions={
          <label
            className="hsearch"
            style={{
              background: "var(--surface)",
              borderColor: "var(--line-strong)",
              width: 280,
              maxWidth: "100%",
            }}
          >
            <Icon name="search" size={14} />
            <input
              placeholder="Find a setting"
              aria-label="Find a setting"
              style={{ color: "var(--ink)" }}
              value={asked}
              onChange={(event) => setAsked(event.target.value)}
            />
          </label>
        }
      />
      <div className="setgrid">
        {shown.map((group) => (
          <section className="card setcard" key={group.label}>
            <div className="ch">
              <h2 className="card-title">
                <Icon name={group.icon} size={14} /> {group.label}
              </h2>
            </div>
            <p className="small muted setdesc">{group.about}</p>
            <div className="cb flush">
              {group.pages.map((page) => (
                <Link className="li setitem" href={page.href} key={page.href}>
                  <span className="ic">
                    <Icon name={page.icon} size={14} />
                  </span>
                  <div className="bd">
                    <b>{page.label}</b>
                    <p>{page.about}</p>
                  </div>
                  <Icon name="chevron-right" size={14} />
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
      <p className="empty" role="status" hidden={shown.length > 0}>
        No setting matches.
      </p>
    </>
  );
}
