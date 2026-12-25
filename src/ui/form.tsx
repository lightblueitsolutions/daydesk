"use client";

import {
  createContext,
  useActionState,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { unstable_rethrow } from "next/navigation";
import type { ComponentProps, FormEvent, ReactNode } from "react";
import { Button } from "./button";
import { Popup } from "./dialog";
import { StatusMark } from "./marks";
import { showToast } from "./toast";

/** What saving answers: done, in words of its own if need be and with what still needs doing, or what to fix, field by
 * field in words that say how. */
export type SaveResult =
  { ok: true; done?: string; unfinished?: string } | { ok: false; problem?: string; fields?: Record<string, string> };

/** What a form's own action answers. `typed` goes back into the boxes; a password never does. */
export type FormAnswer = {
  problem?: string;
  fields?: Record<string, string | undefined>;
  typed?: Record<string, string>;
  /** The short message after saving. */
  done?: string;
};

const Answer = createContext<Pick<FormAnswer, "fields" | "typed"> & { sending?: boolean }>({});

/** What saving said about a part that isn't one of the boxes below. */
export const useMistake = (name: string) => useContext(Answer).fields?.[name];

type FieldProps = {
  name: string;
  label: string;
  hint?: string;
  /** Found while the person types. It stands in for the form's own answer; `null` says that all is well. */
  mistake?: string | null;
};

type Control = {
  id: string;
  name: string;
  className: string;
  readOnly?: boolean;
  "aria-invalid"?: true;
  "aria-describedby": string;
};

function Field({
  name,
  label,
  hint = "",
  mistake,
  children,
}: FieldProps & { children: (control: Control, typed: string | undefined) => ReactNode }) {
  const id = useId();
  const { fields, typed, sending } = useContext(Answer);
  const wrong = mistake === undefined ? fields?.[name] : mistake;
  const control: Control = {
    id,
    name,
    className: "inp",
    // The answer fills the boxes again, so anything typed meanwhile would be lost.
    readOnly: sending,
    "aria-invalid": wrong ? true : undefined,
    "aria-describedby": `${id}-hint`,
  };
  return (
    <div className="fld">
      <label htmlFor={id}>{label}</label>
      {children(control, typed?.[name])}
      <span className={wrong ? "hint bad" : "hint"} id={`${id}-hint`} aria-live="polite">
        {wrong || hint}
      </span>
    </div>
  );
}

type InputProps = Omit<ComponentProps<"input">, "name">;

export function TextField({
  name,
  label,
  hint,
  mistake,
  beside,
  mono,
  defaultValue,
  readOnly,
  ...rest
}: FieldProps & InputProps & { beside?: ReactNode; mono?: boolean }) {
  return (
    <Field {...{ name, label, hint, mistake }}>
      {(control, typed) => {
        const className = mono ? "inp mono" : "inp";
        const input = (
          <input
            type="text"
            // A box that is told its value takes no starting value.
            defaultValue={rest.value === undefined ? (typed ?? defaultValue) : undefined}
            {...rest}
            {...control}
            readOnly={readOnly || control.readOnly}
            className={className}
          />
        );
        return beside ? (
          <div className="inline-edit">
            {input}
            {beside}
          </div>
        ) : (
          input
        );
      }}
    </Field>
  );
}

export function TextArea({
  name,
  label,
  hint,
  defaultValue,
  readOnly,
  ...rest
}: FieldProps & Omit<ComponentProps<"textarea">, "name">) {
  return (
    <Field {...{ name, label, hint }}>
      {(control, typed) => (
        <textarea defaultValue={typed ?? defaultValue} {...rest} {...control} readOnly={readOnly || control.readOnly} />
      )}
    </Field>
  );
}

export function PasswordField({ name, label, hint, ...rest }: FieldProps & Omit<InputProps, "type">) {
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  // Next.js keeps the page a person came from, out of sight. A password must not stay in it.
  useLayoutEffect(() => {
    const input = box.current!;
    return () => {
      input.value = "";
      setShown(false);
    };
  }, []);
  return (
    <Field {...{ name, label, hint }}>
      {(control) => (
        <div className="secret">
          <input
            ref={box}
            type={shown ? "text" : "password"}
            autoCapitalize="none"
            spellCheck={false}
            {...rest}
            {...control}
          />
          <Button
            look="quiet"
            small
            icon="eye-off"
            aria-label="Show password"
            title={shown ? "Hide password" : "Show password"}
            aria-pressed={shown}
            onClick={() => setShown(!shown)}
          />
        </div>
      )}
    </Field>
  );
}

export function SelectField({
  name,
  label,
  hint,
  options,
  ...rest
}: FieldProps & { options: { value: string; label: string }[] } & Omit<ComponentProps<"select">, "children" | "name">) {
  return (
    <Field {...{ name, label, hint }}>
      {({ readOnly: _, ...control }) => (
        <select {...rest} {...control}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** A box to tick. It also sends its name in `boxes`, so that an empty one can be told from one that wasn't asked. */
export function TickBox({ name, label, ...rest }: { name: string; label: string } & Omit<InputProps, "type">) {
  return (
    <label className="row small">
      {!rest.disabled && <input type="hidden" name="boxes" value={name} />}
      <input type="checkbox" name={name} {...rest} /> {label}
    </label>
  );
}

const noConnection = "Couldn't reach DayDesk. Check your connection and try again.";
const withoutSecrets = (typed: FormData) =>
  Object.fromEntries(
    [...typed].filter(
      (box): box is [string, string] => typeof box[1] === "string" && !/^(password|again)$/.test(box[0]),
    ),
  );

/** A form that stands on a page. It works before the page's scripts have loaded, and keeps what was typed. */
export function PageForm<A extends FormAnswer>(props: {
  action: (last: A, typed: FormData) => Promise<A>;
  first: A;
  /** Only with scripts, for something that has to be ready before the form goes. */
  before?: {
    /** Answers whether to send the form. Links on the page work meanwhile. */
    ready: (form: HTMLFormElement) => Promise<boolean>;
    answered: () => void;
  };
  className?: string;
  /** Stands above the form and follows its answer. */
  head?: (answer: A) => ReactNode;
  children: (answer: A) => ReactNode;
}) {
  // Without scripts the browser sends the form itself, which only works with the server's own action. With them, a lost
  // connection must not take the form away.
  const scripts = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [answer, send, sending] = useActionState(
    scripts
      ? (last: Awaited<A>, typed: FormData) =>
          props.action(last, typed).catch((error) => {
            unstable_rethrow(error);
            return {
              ...last,
              fields: undefined,
              done: undefined,
              problem: noConnection,
              typed: withoutSecrets(typed),
            };
          })
      : props.action,
    props.first as Awaited<A>,
  );
  const form = useRef<HTMLFormElement>(null);
  const [waiting, setWaiting] = useState(false);
  const ready = useRef(false);
  // Not inside the action: React holds back every link while one runs.
  const wait = (event: FormEvent<HTMLFormElement>) => {
    if (ready.current || !props.before) return void (ready.current = false);
    event.preventDefault();
    if (waiting) return;
    const sent = event.currentTarget;
    setWaiting(true);
    void props.before.ready(sent).then((send) => {
      setWaiting(false);
      if (!send) return;
      // The browser ignores this until it is done with the first try, which can be a moment later than now.
      setTimeout(() => {
        ready.current = true;
        sent.requestSubmit();
      });
    });
  };
  const answered = useEffectEvent(() => props.before?.answered());
  const told = useRef<A | null>(null);
  useEffect(() => {
    answered();
    // Next.js runs this again when someone comes back to a page that it kept. Nothing was sent then.
    if (answer.done && told.current !== answer) showToast(answer.done);
    told.current = answer;
    form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [answer]);
  return (
    <>
      {props.head?.(answer)}
      <form ref={form} action={send} onSubmit={wait} noValidate className={props.className}>
        <Answer value={{ ...answer, sending: sending || waiting }}>{props.children(answer)}</Answer>
      </form>
    </>
  );
}

/** The line that says what went wrong with the form as a whole. */
export function FormProblem({ children }: { children?: ReactNode }) {
  return (
    <p className="small problem" role="alert">
      {children}
    </p>
  );
}

/** Sends the form. It rests while the form is on its way, so that nothing is sent twice. */
export function SendButton(props: Omit<ComponentProps<typeof Button>, "type">) {
  const { sending } = useContext(Answer);
  return <Button {...props} type="submit" disabled={sending} />;
}

/** A form in a pop-up. It stays open with everything typed until saving works. */
export function FormPopup(props: {
  title: string;
  note?: string;
  save: (typed: FormData) => Promise<SaveResult>;
  saveLabel?: string;
  /** The short message after saving. None when the page itself shows what changed. */
  done?: string | ((typed: FormData) => string);
  danger?: boolean;
  wide?: boolean;
  /** Buttons on the left of the foot. */
  aside?: ReactNode;
  /** To look at only: the boxes rest, and there is nothing to save. */
  readOnly?: boolean;
  onClose: () => void;
  /** After saving, when that isn't the same as closing. */
  onSaved?: (typed: FormData) => void;
  children: ReactNode;
}) {
  const [failure, setFailure] = useState<Extract<SaveResult, { ok: false }>>({ ok: false });
  const [saving, startSaving] = useTransition();
  const [typed, setTyped] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [unfinished, setUnfinished] = useState<{ words: string; data: FormData }>();
  const form = useRef<HTMLFormElement>(null);
  const lastField = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!saving) form.current?.querySelector<HTMLElement>("[aria-invalid=true], .ban[role=alert]")?.focus();
  }, [failure, saving]);

  const close = () => {
    if (saving || leaving) return;
    if (typed) setLeaving(true);
    else props.onClose();
  };

  const keepEditing = () => {
    setLeaving(false);
    lastField.current?.focus();
  };

  const finish = (data: FormData) => (props.onSaved ? props.onSaved(data) : props.onClose());

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setLeaving(false);
    setFailure({ ok: false });
    startSaving(async () => {
      const result = await props.save(data).catch((error): SaveResult => {
        // Moving to another page, such as Sign in, also arrives here. It isn't a failure.
        unstable_rethrow(error);
        return { ok: false, problem: "Couldn't save. Try again." };
      });
      // Shown when the boxes can be used again, not a moment before.
      if (!result.ok) return startSaving(() => setFailure(result));
      // It stays until it is closed, because someone has to do something about it.
      const words = result.unfinished;
      if (words) return startSaving(() => setUnfinished({ words, data }));
      finish(data);
      const done = result.done ?? (typeof props.done === "function" ? props.done(data) : props.done);
      if (done) showToast(done);
    });
  };

  if (unfinished)
    return (
      <Popup key="unfinished" title={props.title} onClose={() => finish(unfinished.data)}>
        <div className="bb">
          <div className="ban" role="alert">
            <StatusMark kind="warning" />
            <span className="sp">{unfinished.words}</span>
          </div>
        </div>
        <div className="bf">
          <Button autoFocus onClick={() => finish(unfinished.data)}>
            Close
          </Button>
        </div>
      </Popup>
    );
  return (
    <Popup title={props.title} note={props.note} wide={props.wide} onClose={close}>
      <form
        ref={form}
        noValidate
        onSubmit={submit}
        onInput={(event) => {
          setTyped(true);
          lastField.current = event.target as HTMLElement;
        }}
      >
        <div className="bb" inert={saving}>
          {failure.problem && (
            <div className="ban danger" role="alert" tabIndex={-1} style={{ marginBottom: 16 }}>
              <StatusMark kind="danger" />
              <span className="sp">{failure.problem}</span>
            </div>
          )}
          <fieldset disabled={props.readOnly} className="plain">
            <Answer value={failure}>{props.children}</Answer>
          </fieldset>
        </div>
        {leaving ? (
          <div key="leaving" className="bf" role="alert">
            <span className="sp">You haven&apos;t saved what you typed.</span>
            <Button autoFocus onClick={keepEditing}>
              Keep editing
            </Button>
            {/* The second half of a double-click on Cancel can land here, so it doesn't count. */}
            <Button look="danger" onClick={(event) => event.detail < 2 && props.onClose()}>
              Leave without saving
            </Button>
          </div>
        ) : (
          // Its own key: otherwise Keep editing turns into Save while it is being pressed, and the form is sent.
          <div key="saving" className="bf">
            {props.aside}
            {props.aside && <span className="sp" />}
            <Button onClick={close} disabled={saving}>
              {props.readOnly ? "Close" : "Cancel"}
            </Button>
            {!props.readOnly && (
              <Button type="submit" look={props.danger ? "danger" : "main"} disabled={saving}>
                {saving ? "Saving…" : (props.saveLabel ?? "Save")}
              </Button>
            )}
          </div>
        )}
      </form>
    </Popup>
  );
}

export function Switch({ label, ...rest }: { label: string } & Omit<ComponentProps<"input">, "type">) {
  return (
    <label className="sw" title={label}>
      <input type="checkbox" role="switch" aria-label={label} {...rest} />
      <i />
    </label>
  );
}

export function SettingRow({ title, detail, children }: { title: string; detail?: string; children: ReactNode }) {
  return (
    <div className="setrow">
      <div className="tx">
        <b>{title}</b>
        <span>{detail}</span>
      </div>
      {children}
    </div>
  );
}
