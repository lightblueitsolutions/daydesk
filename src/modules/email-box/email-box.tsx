"use client";

import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent } from "react";
import { useMistake } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Avatar } from "@/ui/people";
import { findPeople } from "./actions";
import {
  isChosen,
  isOutside,
  isSame,
  matched,
  optionsFor,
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
  /** Without its label above it, where a tick box beside it says what it is. */
  isBare?: boolean;
  /** Told of who is chosen and what is still typed, for a page that shows it elsewhere too. */
  onChange?: (chosen: Chosen[], typed: string) => void;
};

const wholeAddress = "Type a full email address, for example name@company.com.";
const pickOne = "Pick a person, or type a full email address.";

/** Chooses who gets an email (03-screens.md section 9.2). Its form reads it with recipientsFrom. */
export function EmailBox({ name, label, first = [], outside, isBare, onChange }: Props) {
  const id = useId();
  const refused = useMistake(name);
  const [chosen, setChosen] = useState(first);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(0);
  const [found, setFound] = useState<{ typed: string; answer: FoundPeople | null }>();
  // Said here while the person types. The answer of the form stands until then.
  const [mistake, setMistake] = useState<string>();
  // Addresses of which it isn't known yet whether they are a colleague's.
  const [unsure, setUnsure] = useState<string[]>([]);
  // What stood here when Enter was pressed before its answer had come.
  const entered = useRef<string>(undefined);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const asked = typed.trim();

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

  const tell = useEffectEvent(() => onChange?.(chosen, typed));
  useEffect(() => tell(), [chosen, typed]);

  const known = found?.typed === asked;
  const people = (asked && found?.answer?.people) || [];
  const options = optionsFor(asked, people, chosen);
  const at = Math.min(on, options.length - 1);
  const isOpen = open && Boolean(asked);
  // An address that is left in the box goes with the form, so it counts already.
  const leaves =
    chosen.some((one) => isOutside(one) && !unsure.includes(one.email)) ||
    (known && options.some((one) => isOutside(one)));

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
  const choose = (one?: Chosen) => {
    entered.current = undefined;
    if (one) add(one);
    else setMistake(pickOne);
  };
  // Several addresses at once can be colleagues' too. A colleague is kept as the person.
  const lookUp = async (addresses: string[]) => {
    setUnsure((all) => [...all, ...addresses]);
    for (const address of addresses) {
      const answer = await findPeople(address, []).catch(() => null);
      const one = answer?.people.find(({ email }) => isSame(email, address));
      if (one)
        setChosen((all) =>
          all.map((other) => (other.email === address ? { user: one.id, name: one.name, email: one.email } : other)),
        );
      setUnsure((all) => all.filter((other) => other !== address));
    }
  };

  const ids = chosen.flatMap((one) => ("user" in one ? [one.user] : [])).join(" ");
  const arrive = useEffectEvent((answer: FoundPeople | null) => {
    setFound({ typed: asked, answer });
    if (entered.current === asked) choose(optionsFor(asked, answer?.people ?? [], chosen)[0]);
  });
  useEffect(() => {
    if (!asked) return;
    let late = false;
    const timer = setTimeout(async () => {
      const answer = await findPeople(asked, ids.split(" ").filter(Boolean)).catch(() => null);
      if (!late) arrive(answer);
    }, 150);
    return () => {
      late = true;
      clearTimeout(timer);
    };
  }, [asked, ids]);

  const type = (text: string) => {
    setOpen(true);
    setOn(0);
    entered.current = undefined;
    if (!/[,;]/.test(text)) {
      setTyped(text);
      setMistake("");
      return;
    }
    const { addresses, rest } = splitTyped(text);
    change(addresses.reduce<Chosen[]>((all, email) => withChosen(all, { email }), chosen));
    void lookUp(addresses.filter((email) => !isChosen(chosen, email)));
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
      // The list can still be that of the letters before. Then the choice waits for the right one.
      if (asked && !known && !on) entered.current = asked;
      else if (asked) choose(isOpen ? options[at] : undefined);
    } else if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Backspace" && !typed) change(chosen.slice(0, -1));
  };

  const says = mistake ?? refused;
  const inside = (
    <div className="empick" ref={box}>
      <div className="emchips">
        {chosen.map((one) => {
          const called = "user" in one ? one.name : one.email;
          return (
            <span className="sc-chip inc" title={one.email} key={one.email}>
              <Icon name={isOutside(one) ? "mail" : "user"} size={12} />
              <span>{called}</span>
              {isOutside(one) && !unsure.includes(one.email) && <small className="subtle">outside address</small>}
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
        aria-label={isBare ? label : undefined}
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
                      <Matched
                        text={[one.email, people.find(({ id }) => id === one.user)?.title].filter(Boolean).join(" · ")}
                        typed={asked}
                      />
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
        <p className="small emwarn" role="status" hidden={!leaves}>
          {outside}
        </p>
      )}
      <span className={says ? "hint bad" : "hint"} id={`${id}-hint`} aria-live="polite">
        {says}
      </span>
    </div>
  );
  if (isBare) return inside;
  return (
    <div className="fld">
      <label htmlFor={id}>{label}</label>
      {inside}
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
