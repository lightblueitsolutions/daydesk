"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { shortMomentOf } from "@/lib/dates";
import { Button } from "@/ui/button";
import { Panel } from "@/ui/page";
import { Avatar } from "@/ui/people";
import { useSaving } from "@/ui/saving";
import { showToast } from "@/ui/toast";
import { addComment } from "./actions";
import type { Comment, Mentionable, Task } from "./work";

export function Comments({ task, timeZone }: { task: Task; timeZone: string }) {
  return (
    <Panel title="Comments" flush>
      {task.comments.map((comment) => (
        <div className="li" key={comment.id}>
          <Avatar name={comment.by} />
          <div className="bd">
            <b>{comment.by}</b>
            <p className="said">{withMentions(comment)}</p>
          </div>
          <span className="ts">{shortMomentOf(comment.at, timeZone)}</span>
        </div>
      ))}
      {task.may_comment && !task.is_archived ? (
        <Write task={task} />
      ) : (
        !task.comments.length && <div className="empty">No comments yet.</div>
      )}
    </Panel>
  );
}

/** The words of a comment, with the people it told standing out. */
function withMentions({ words, mentions }: Comment): ReactNode {
  const names = mentions
    .map(({ said }) => said)
    .sort((a, b) => b.length - a.length)
    .map((said) => said.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!names.length) return words;
  return words
    .split(new RegExp(`(@(?:${names.join("|")}))(?![\\p{L}\\p{N}])`, "iu"))
    .map((part, place) => (place % 2 ? <mark key={place}>{part}</mark> : part));
}

/** What stands before the cursor when it is a name in the making: "@", and up to three words. */
const naming = (text: string) => /(?:^|\s)@([\p{L}\p{N}.'-]*(?: [\p{L}\p{N}.'-]+){0,2})$/u.exec(text)?.[1];

function Write({ task }: { task: Task }) {
  const list = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [id, setId] = useState(() => crypto.randomUUID());
  const [words, setWords] = useState("");
  const [picked, setPicked] = useState<Mentionable[]>([]);
  const [asked, setAsked] = useState<string>();
  const [on, setOn] = useState(0);
  const [saving, save] = useSaving();

  const found =
    asked === undefined
      ? []
      : task.can_be_mentioned
          .filter(({ name, first }) =>
            [name, first, ...name.split(" ")].some((one) => one.toLowerCase().startsWith(asked.toLowerCase())),
          )
          .slice(0, 6);
  const look = () => {
    const { value, selectionStart } = box.current!;
    setAsked(naming(value.slice(0, selectionStart)));
    setOn(0);
  };
  const pick = (person: Mentionable) => {
    const { value, selectionStart } = box.current!;
    const before = value.slice(0, selectionStart - asked!.length);
    // Two people can have the same first name. Then the whole name says who is meant.
    const alone = task.can_be_mentioned.filter(({ first }) => first === person.first).length === 1;
    const start = `${before}${alone ? person.first : person.name} `;
    setWords(start + value.slice(selectionStart));
    setPicked([...picked, person]);
    setAsked(undefined);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(start.length, start.length);
    });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!found.length) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) setOn((on + step + found.length) % found.length);
    else if (event.key === "Enter" || event.key === "Tab") pick(found[on]!);
    else if (event.key === "Escape") setAsked(undefined);
    else return;
    event.preventDefault();
  };
  const send = () => {
    if (!words.trim()) return showToast("Write something first");
    save(
      async () => {
        const answer = await addComment(
          id,
          task,
          words,
          picked.map((person) => person.id),
        );
        if (answer.ok) {
          setWords("");
          setPicked([]);
          setId(crypto.randomUUID());
        }
        return answer;
      },
      /@[\p{L}]/u.test(words) ? "Comment posted · mentioned people are notified" : "Comment posted",
    );
  };
  return (
    <div style={{ padding: 12 }}>
      <textarea
        ref={box}
        className="inp"
        placeholder="Write a comment. Use @name to mention someone."
        aria-label="Comment"
        role={found.length ? "combobox" : undefined}
        aria-expanded={found.length ? true : undefined}
        aria-controls={found.length ? list : undefined}
        aria-activedescendant={found.length ? `${list}-${on}` : undefined}
        maxLength={5000}
        readOnly={saving}
        value={words}
        onChange={(event) => {
          setWords(event.target.value);
          look();
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setAsked(undefined)}
      />
      {found.length > 0 && (
        <div className="emlist" role="listbox" id={list} aria-label="People">
          {found.map((person, place) => (
            <button
              key={person.id}
              type="button"
              role="option"
              id={`${list}-${place}`}
              aria-selected={place === on}
              tabIndex={-1}
              className={place === on ? "emopt on" : "emopt"}
              // Before the box loses the keyboard, which would close this list.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(person)}
            >
              <Avatar name={person.name} />
              <span className="bd">
                <b>{person.name}</b>
                {person.title && <small>{person.title}</small>}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="row" style={{ marginTop: 8 }}>
        <span className="sp" />
        <Button look="main" small disabled={saving} onClick={send}>
          Comment
        </Button>
      </div>
    </div>
  );
}
