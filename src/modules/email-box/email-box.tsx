"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useMistake } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Avatar } from "@/ui/people";
import { findPeople } from "./actions";
import {
  isAddress,
  isChosen,
  isOutside,
  matched,
  splitTyped,
  withChosen,
  type Chosen,
  type FoundPeople,
} from "./chosen";

type Props = {
  name: string;
  label: string;
  /** Who is in it at first. */
  first?: Chosen[];
  /** Said as soon as someone outside the company is chosen. */
  outside?: string;
};

const wholeAddress = "Type a full email address, for example name@company.com.";
const pickOne = "Pick a person, or type a full email address.";

/** Chooses who gets an email (03-screens.md section 9.2). Its form reads it with recipientsFrom. */
export function EmailBox({ name, label, first = [], outside }: Props) {
  const id = useId();
  const refused = useMistake(name);
  const [chosen, setChosen] = useState(first);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(0);
  const [found, setFound] = useState<{ typed: string; answer: FoundPeople | null }>();
  // Said here while the person types. The answer of the form stands until then.
  const [mistake, setMistake] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const asked = typed.trim();

  const ids = chosen.flatMap((one) => ("user" in one ? [one.user] : [])).join(" ");
  useEffect(() => {
    if (!asked) return;
    let late = false;
    const timer = setTimeout(async () => {
      const answer = await findPeople(asked, ids.split(" ").filter(Boolean)).catch(() => null);
      if (!late) setFound({ typed: asked, answer });
    }, 150);
    return () => {
      late = true;
      clearTimeout(timer);
    };
  }, [asked, ids]);

  useEffect(() => {
    const form = box.current?.closest("form");
    const close = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    // What the form answers next has the last word.
    const send = () => setMistake(undefined);
    document.addEventListener("click", close);
    form?.addEventListener("submit", send);
    return () => {
      document.removeEventListener("click", close);
      form?.removeEventListener("submit", send);
    };
  }, []);

  const known = found?.typed === asked;
  const people = asked && found?.answer ? found.answer.people.filter(({ email }) => !isChosen(chosen, email)) : [];
  const isUser = people.some(({ email }) => email.toLowerCase() === asked.toLowerCase());
  const own = isAddress(asked) && !isChosen(chosen, asked) && !isUser;
  const options: Chosen[] = [
    ...people.map((one) => ({ user: one.id, name: one.name, email: one.email })),
    ...(own ? [{ email: asked }] : []),
  ];
  const at = Math.min(on, options.length - 1);
  const isOpen = open && Boolean(asked);

  const change = (next: Chosen[]) => {
    setChosen(next);
    setMistake("");
  };
  const add = (one: Chosen) => {
    change(withChosen(chosen, one));
    setTyped("");
    setOn(0);
    input.current?.focus();
  };
  const type = (text: string) => {
    setOpen(true);
    setOn(0);
    if (!/[,;]/.test(text)) {
      setTyped(text);
      setMistake("");
      return;
    }
    const { addresses, rest } = splitTyped(text);
    change(addresses.reduce<Chosen[]>((all, email) => withChosen(all, { email }), chosen));
    setTyped(rest);
    if (rest) setMistake(wholeAddress);
  };
  const press = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (options.length) setOn((at + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (event.key === "Enter") {
      // It chooses here, and doesn't send the form.
      event.preventDefault();
      if (isOpen && options[at]) add(options[at]);
      else if (asked) setMistake(pickOne);
    } else if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Backspace" && !typed) change(chosen.slice(0, -1));
  };

  const says = mistake ?? refused;
  return (
    <div className="fld">
      <label htmlFor={id}>{label}</label>
      <div className="empick" ref={box}>
        <div className="emchips">
          {chosen.map((one) => {
            const called = "user" in one ? one.name : one.email;
            return (
              <span className="sc-chip inc" title={one.email} key={one.email}>
                <Icon name={isOutside(one) ? "mail" : "user"} size={12} />
                <span>{called}</span>
                {isOutside(one) && <small className="subtle">outside address</small>}
                <button
                  type="button"
                  aria-label={`Remove ${called}`}
                  onClick={() => change(chosen.filter((other) => other !== one))}
                >
                  <Icon name="close" size={12} />
                </button>
              </span>
            );
          })}
        </div>
        <input type="hidden" name={name} value={JSON.stringify(chosen)} />
        <input
          ref={input}
          id={id}
          name={`${name}_typed`}
          className="inp"
          type="text"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={isOpen && options[at] ? `${id}-${at}` : undefined}
          aria-invalid={says ? true : undefined}
          aria-describedby={`${id}-hint`}
          placeholder="Search people, or type an email address"
          value={typed}
          onChange={(event) => type(event.target.value)}
          onKeyDown={press}
        />
        <div className="emlist" hidden={!isOpen}>
          <div role="listbox" id={`${id}-list`} aria-label={label}>
            {options.map((one, place) => (
              <button
                type="button"
                role="option"
                id={`${id}-${place}`}
                key={one.email}
                aria-selected={place === at}
                tabIndex={-1}
                className={place === at ? "emopt on" : "emopt"}
                ref={place === at ? (option) => option?.scrollIntoView({ block: "nearest" }) : undefined}
                onClick={() => add(one)}
              >
                {"user" in one ? (
                  <>
                    <Avatar name={one.name} />
                    <span className="bd">
                      <b>
                        <Matched text={one.name} typed={asked} />
                      </b>
                      <small>
                        <Matched text={[one.email, people[place]!.title].filter(Boolean).join(" · ")} typed={asked} />
                      </small>
                    </span>
                  </>
                ) : (
                  <>
                    <Icon name="mail" size={16} />
                    <span className="bd">
                      <b>Use {one.email}</b>
                      <small>Not one of your users</small>
                    </span>
                  </>
                )}
              </button>
            ))}
          </div>
          <p className="small muted emnote" role="status" hidden={!note()}>
            {note()}
          </p>
        </div>
        {outside && (
          <p className="small emwarn" role="status" hidden={!chosen.some(isOutside)}>
            {outside}
          </p>
        )}
        <span className={says ? "hint bad" : "hint"} id={`${id}-hint`} aria-live="polite">
          {says}
        </span>
      </div>
    </div>
  );

  function note() {
    if (!isOpen) return "";
    if (isChosen(chosen, asked)) return "Already added.";
    if (!known) return options.length ? "" : "Searching…";
    if (!found.answer) return "Couldn't search just now. Type the full email address to use it.";
    if (found.answer.more) return `${found.answer.more} more. Keep typing to narrow it.`;
    return options.length ? "" : "No user matches. Type the full email address to use it.";
  }
}

const Matched = ({ text, typed }: { text: string; typed: string }) =>
  matched(text, typed).map((part, place) => (part.is ? <mark key={place}>{part.text}</mark> : part.text));
