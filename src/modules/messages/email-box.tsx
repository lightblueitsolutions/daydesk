"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "@/ui/icon";
import { Avatar } from "@/ui/people";
import { findPeople, type FoundPerson } from "./email-people";
import { addAddress, isAddress, type Recipients } from "./recipients";

const fullAddress = "Type a full email address, for example name@company.com.";
const pickOne = "Pick a person, or type a full email address.";

type Props = {
  value: Recipients;
  onChange: (value: Recipients) => void;
  /** What is typed and not chosen yet. The form keeps it, for when it is saved. */
  text: string;
  onText: (text: string) => void;
  /** Said when something goes to an address outside the company. */
  outside?: string;
};

/** Who gets an email: the company's own people by any part of their name, or any full address (03-screens.md section 9.2). */
export function EmailBox({ value, onChange, text, onText, outside }: Props) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [found, setFound] = useState<{ typed: string; people: FoundPerson[]; more: number }>();
  const [isOpen, open] = useState(false);
  const [at, setAt] = useState(0);
  const [problem, setProblem] = useState("");
  const typed = text.trim();
  const chosen = JSON.stringify(value.users.map((one) => one.id));

  useEffect(() => {
    if (!typed) return;
    let late = false;
    const wait = setTimeout(async () => {
      const answer = await findPeople(typed, JSON.parse(chosen)).catch(() => undefined);
      if (late) return;
      setFound({ typed, people: answer?.people ?? [], more: answer?.more ?? 0 });
      setAt(0);
    }, 120);
    return () => {
      late = true;
      clearTimeout(wait);
    };
  }, [typed, chosen]);

  const change = (next: Recipients) => {
    onChange(next);
    onText("");
    setProblem("");
  };
  const addPerson = ({ id, name, email }: FoundPerson) =>
    change({ ...value, users: [...value.users, { id, name, email }] });
  /** Someone who signs in here is a person, however they were typed. */
  const addAddresses = async (addresses: string[], left = "") => {
    let next = value;
    for (const address of addresses) {
      const same = (await findPeople(address, []).catch(() => undefined))?.people.find(
        ({ email }) => email.toLowerCase() === address.toLowerCase(),
      );
      if (!same) next = addAddress(next, address);
      else if (!next.users.some((one) => one.id === same.id))
        next = { ...next, users: [...next.users, { id: same.id, name: same.name, email: same.email }] };
    }
    onChange(next);
    onText(left);
    setProblem(left && fullAddress);
  };

  const ready = found?.typed === typed ? found : undefined;
  const people = ready?.people ?? [];
  const isAdded = [...value.addresses, ...value.users.map(({ email }) => email)].some(
    (one) => one.toLowerCase() === typed.toLowerCase(),
  );
  const own =
    ready && isAddress(typed) && !isAdded && !people.some(({ email }) => email.toLowerCase() === typed.toLowerCase());
  const choices = [
    ...people.map((person) => () => addPerson(person)),
    ...(own ? [() => void addAddresses([typed])] : []),
  ];
  const isShown = isOpen && !!ready && !!typed;

  const press = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && choices.length) {
      event.preventDefault();
      const next = (at + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
      setAt(next);
      list.current?.querySelectorAll(".emopt")[next]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      // It would send the form around it.
      event.preventDefault();
      if (isShown && choices[at]) choices[at]();
      else if (isAddress(typed) && !isAdded) void addAddresses([typed]);
      else if (typed) setProblem(pickOne);
    } else if (event.key === "Escape" && isShown) {
      event.preventDefault();
      event.stopPropagation();
      open(false);
    } else if (event.key === "Backspace" && !text) {
      if (value.addresses.length) onChange({ ...value, addresses: value.addresses.slice(0, -1) });
      else onChange({ ...value, users: value.users.slice(0, -1) });
    }
  };

  return (
    <div
      className="empick"
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && open(false)}
    >
      <div className="emchips">
        {value.users.map(({ id, name, email }) => (
          <span className="sc-chip inc" title={email} key={id}>
            <Icon name="user" size={12} />
            <span>{name}</span>
            <button
              type="button"
              aria-label={`Remove ${name}`}
              onClick={() => onChange({ ...value, users: value.users.filter((one) => one.id !== id) })}
            >
              <Icon name="close" size={12} />
            </button>
          </span>
        ))}
        {value.addresses.map((address) => (
          <span className="sc-chip inc" title={address} key={address}>
            <Icon name="mail" size={12} />
            <span>{address}</span>
            <small className="subtle">outside address</small>
            <button
              type="button"
              aria-label={`Remove ${address}`}
              onClick={() => onChange({ ...value, addresses: value.addresses.filter((one) => one !== address) })}
            >
              <Icon name="close" size={12} />
            </button>
          </span>
        ))}
      </div>
      <input
        className="inp"
        type="text"
        inputMode="email"
        autoComplete="off"
        role="combobox"
        aria-expanded={isShown}
        aria-controls={`${id}-list`}
        aria-activedescendant={isShown && choices.length ? `${id}-${at}` : undefined}
        aria-invalid={problem ? true : undefined}
        aria-describedby={`${id}-problem`}
        aria-label="Search people or type an email address"
        placeholder="Search people, or type an email address"
        value={text}
        onKeyDown={press}
        onFocus={() => open(true)}
        onChange={(event) => {
          const now = event.target.value;
          setProblem("");
          open(true);
          if (!/[,;\n]/.test(now)) return onText(now);
          const parts = now.split(/[,;\s]*[,;\n][,;\s]*/).filter((part) => part.trim());
          void addAddresses(
            parts.map((part) => part.trim()).filter(isAddress),
            parts.filter((part) => !isAddress(part.trim())).join(" "),
          );
        }}
      />
      <div
        className="emlist"
        id={`${id}-list`}
        role="listbox"
        aria-label="People and addresses"
        hidden={!isShown}
        ref={list}
      >
        {people.map((person, place) => (
          <button
            key={person.id}
            id={`${id}-${place}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={place === at}
            className={place === at ? "emopt on" : "emopt"}
            onClick={() => addPerson(person)}
          >
            <Avatar name={person.name} />
            <span className="bd">
              <b>
                <Marked text={person.name} typed={typed} />
              </b>
              <small>
                <Marked text={[person.email, person.title].filter(Boolean).join(" · ")} typed={typed} />
              </small>
            </span>
          </button>
        ))}
        {own && (
          <button
            id={`${id}-${people.length}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={at === people.length}
            className={at === people.length ? "emopt on" : "emopt"}
            onClick={() => void addAddresses([typed])}
          >
            <Icon name="mail" />
            <span className="bd">
              <b>Use {typed}</b>
              <small>Not one of your users</small>
            </span>
          </button>
        )}
      </div>
      <div role="status">
        {isShown && (ready.more > 0 || !choices.length) && (
          <p className="small muted emnote">
            {ready.more
              ? `${ready.more} more. Keep typing to narrow it.`
              : isAdded
                ? "Already added."
                : "No user matches. Type the full email address to use it."}
          </p>
        )}
      </div>
      {outside && value.addresses.length > 0 && <p className="small emwarn">{outside}</p>}
      <span className={problem ? "hint bad" : "hint"} id={`${id}-problem`} aria-live="polite">
        {problem}
      </span>
    </div>
  );
}

/** The letters that fit what was typed stand out. */
function Marked({ text, typed }: { text: string; typed: string }) {
  const parts = typed.split(/\s+/).filter(Boolean);
  if (!parts.length) return text;
  const fits = new RegExp(`(${parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return text.split(fits).map((part, place) => (place % 2 ? <mark key={place}>{part}</mark> : part));
}
