"use client";

import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

/** Parts of a panel that take turns. The arrow keys move between them. */
export function Tabs<Key extends string>({ label, tabs }: { label: string; tabs: [Key, string, ReactNode][] }) {
  const id = useId();
  const [open, setOpen] = useState(tabs[0]![0]);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const place = (tabs.findIndex(([key]) => key === open) + step + tabs.length) % tabs.length;
    setOpen(tabs[place]![0]);
    event.currentTarget.querySelectorAll("button")[place]?.focus();
  };
  return (
    <>
      <div className="tabs" role="tablist" aria-label={label} onKeyDown={move}>
        {tabs.map(([key, words]) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`${id}-${key}`}
            aria-selected={key === open}
            aria-controls={`${id}-panel`}
            tabIndex={key === open ? 0 : -1}
            className={key === open ? "on" : undefined}
            onClick={() => setOpen(key)}
          >
            {words}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${open}`}>
        {tabs.find(([key]) => key === open)![2]}
      </div>
    </>
  );
}
