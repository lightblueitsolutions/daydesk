import "server-only";

import { html, type Html, type Part } from "./html";

/** What a form gets back when something was wrong. What was typed stays, except passwords and codes. */
export type Answers = {
  typed?: Record<string, string>;
  problem?: string;
  problems?: Record<string, string>;
};

type Box = {
  name: string;
  label: string;
  type?: "text" | "email" | "password" | "date" | "tel";
  /** Only when two boxes on a page have the same name. */
  id?: string;
  value?: string | number | null;
  hint?: string;
  options?: readonly (readonly [string, string])[];
  digits?: boolean;
  optional?: boolean;
  autocomplete?: string;
};

export function box(of: Box, answers: Answers = {}): Html {
  const { name, label, type = "text", id = name, options, hint } = of;
  const problem = answers.problems?.[name];
  const value = type === "password" ? "" : (answers.typed?.[name] ?? of.value ?? "");
  const notes = [hint && `${id}-hint`, problem && `${id}-problem`].filter(Boolean).join(" ");
  const about = html`id="${id}" name="${name}" ${notes && html`aria-describedby="${notes}"`}
  ${problem && html`aria-invalid="true"`} ${!of.optional && html`required`}`;
  return html`<p>
    <label for="${id}">${label}</label>
    ${
      options
        ? html`<select ${about}>
            ${options.map(
              ([key, words]) =>
                html`<option value="${key}" ${key === String(value) && html`selected`}>${words}</option>`,
            )}
          </select>`
        : html`<input
            ${about}
            type="${type}"
            value="${value}"
            autocomplete="${of.autocomplete ?? "off"}"
            ${of.digits && html`inputmode="decimal"`}
          />`
    }
    ${type === "password" && html`<button type="button" data-shows="${id}">Show</button>`}
    ${hint && html`<span class="hint" id="${id}-hint">${hint}</span>`}
    ${problem && html`<span class="problem" id="${id}-problem">${problem}</span>`}
  </p>`;
}

export const authenticatorBox = (id = "code") =>
  box({
    name: "code",
    id,
    label: "Authenticator code",
    hint: "The 6 digits in your authenticator app. Without your phone, use one of your backup codes.",
    autocomplete: "one-time-code",
  });

export const form = (action: string, button: string, boxes: Part, hidden: Record<string, string> = {}) =>
  html`<form method="post" action="${action}">
    ${Object.entries(hidden).map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}" />`)}
    ${boxes}
    <button>${button}</button>
  </form>`;
