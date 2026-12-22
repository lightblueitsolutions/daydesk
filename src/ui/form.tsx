"use client";

import { createContext, useContext, useEffect, useId, useRef, useState, useTransition } from "react";
import type { ComponentProps, FormEvent, ReactNode } from "react";
import { Button } from "./button";
import { Popup } from "./dialog";
import { StatusMark } from "./marks";
import { showToast } from "./toast";

/** What saving answers: done, or what to fix, field by field in words that say how. */
export type SaveResult = { ok: true } | { ok: false; problem?: string; fields?: Record<string, string> };

const FieldMistakes = createContext<Record<string, string>>({});

type FieldProps = { name: string; label: string; hint?: string };

function useField({ name, hint = "" }: FieldProps) {
  const id = useId();
  const mistake = useContext(FieldMistakes)[name];
  return {
    id,
    control: {
      id,
      name,
      className: "inp",
      "aria-invalid": mistake ? true : undefined,
      "aria-describedby": `${id}-hint`,
    },
    hint: (
      <span className={mistake ? "hint bad" : "hint"} id={`${id}-hint`}>
        {mistake ?? hint}
      </span>
    ),
  };
}

export function TextField({ name, label, hint, ...rest }: FieldProps & ComponentProps<"input">) {
  const field = useField({ name, label, hint });
  return (
    <div className="fld">
      <label htmlFor={field.id}>{label}</label>
      <input type="text" {...rest} {...field.control} />
      {field.hint}
    </div>
  );
}

export function SelectField({
  name,
  label,
  hint,
  options,
  ...rest
}: FieldProps & { options: { value: string; label: string }[] } & Omit<ComponentProps<"select">, "children">) {
  const field = useField({ name, label, hint });
  return (
    <div className="fld">
      <label htmlFor={field.id}>{label}</label>
      <select {...rest} {...field.control}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {field.hint}
    </div>
  );
}

/** A form in a pop-up. It stays open with everything typed until saving works. */
export function FormPopup(props: {
  title: string;
  note?: string;
  save: (typed: FormData) => Promise<SaveResult>;
  saveLabel?: string;
  /** The short message after saving. */
  done: string;
  danger?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const [failure, setFailure] = useState<Extract<SaveResult, { ok: false }>>({ ok: false });
  const [saving, startSaving] = useTransition();
  const [typed, setTyped] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const lastField = useRef<HTMLElement>(null);

  useEffect(() => {
    form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [failure]);

  const close = () => {
    if (saving) return;
    if (typed && !leaving) setLeaving(true);
    else props.onClose();
  };

  const keepEditing = () => {
    setLeaving(false);
    lastField.current?.focus();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setLeaving(false);
    startSaving(async () => {
      const result = await props
        .save(data)
        .catch((): SaveResult => ({ ok: false, problem: "Couldn't save. Try again." }));
      if (!result.ok) return setFailure(result);
      props.onClose();
      showToast(props.done);
    });
  };

  return (
    <Popup title={props.title} note={props.note} onClose={close}>
      <form
        ref={form}
        noValidate
        onSubmit={submit}
        onInput={(event) => {
          setTyped(true);
          lastField.current = event.target as HTMLElement;
        }}
      >
        <div className="bb">
          {failure.problem && (
            <div className="ban danger" role="alert" style={{ marginBottom: 16 }}>
              <StatusMark kind="danger" />
              <span className="sp">{failure.problem}</span>
            </div>
          )}
          <FieldMistakes value={failure.fields ?? {}}>{props.children}</FieldMistakes>
        </div>
        {leaving ? (
          <div key="leaving" className="bf" role="alert">
            <span className="sp">You haven&apos;t saved what you typed.</span>
            <Button onClick={keepEditing}>Keep editing</Button>
            <Button look="danger" onClick={props.onClose}>
              Leave without saving
            </Button>
          </div>
        ) : (
          // Its own key: otherwise Keep editing turns into Save while it is being pressed, and the form is sent.
          <div key="saving" className="bf">
            <Button onClick={close} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" look={props.danger ? "danger" : "main"} disabled={saving}>
              {saving ? "Saving…" : (props.saveLabel ?? "Save")}
            </Button>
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

export function SettingRow({ title, detail, children }: { title: string; detail: string; children: ReactNode }) {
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
