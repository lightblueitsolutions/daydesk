"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

type BarProps<Key extends string> = {
  label: string;
  /** Each tab's key and words, and how many things are in it. */
  tabs: (readonly [Key, string, number?])[];
  open: Key;
  choose: (key: Key) => void;
  /** Ties the tabs to the panel under them, which is `${id}-panel`. */
  id: string;
};

/** The tabs alone, for a page that keeps the open one in its address. The arrow keys move between them. */
export function TabBar<Key extends string>({ label, tabs, open, choose, id }: BarProps<Key>) {
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const place = (tabs.findIndex(([key]) => key === open) + step + tabs.length) % tabs.length;
    choose(tabs[place]![0]);
    event.currentTarget.querySelectorAll("button")[place]?.focus();
  };
  // On a phone the open tab can be past the edge, when an address opens it.
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const one = bar.current?.querySelector(".on")?.getBoundingClientRect();
    const all = bar.current?.getBoundingClientRect();
    if (one && all && (one.right > all.right || one.left < all.left)) bar.current!.scrollLeft += one.right - all.right;
  }, [open]);
  return (
    <div ref={bar} className="tabs" role="tablist" aria-label={label} onKeyDown={move}>
      {tabs.map(([key, words, count]) => (
        <button
          key={key}
          type="button"
          role="tab"
          id={`${id}-${key}`}
          aria-selected={key === open}
          aria-controls={`${id}-panel`}
          tabIndex={key === open ? 0 : -1}
          className={key === open ? "on" : undefined}
          onClick={() => choose(key)}
        >
          {words}
          {count !== undefined && <span className="cnt">{count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Parts of a panel that take turns. One that was opened stays, out of sight, with what was typed in it. */
export function Tabs<Key extends string>({
  label,
  tabs,
}: {
  label: string;
  tabs: [Key, string, ReactNode, number?][];
}) {
  const id = useId();
  const [open, setOpen] = useState(tabs[0]![0]);
  const [opened, setOpened] = useState([open]);
  return (
    <>
      <TabBar
        id={id}
        label={label}
        tabs={tabs.map(([key, words, , count]) => [key, words, count] as const)}
        open={open}
        choose={(key) => {
          setOpen(key);
          if (!opened.includes(key)) setOpened([...opened, key]);
        }}
      />
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${open}`}>
        {tabs
          .filter(([key]) => opened.includes(key))
          .map(([key, , part]) => (
            <div key={key} hidden={key !== open}>
              {part}
            </div>
          ))}
      </div>
    </>
  );
}
