import type { Words } from "@/modules/words/words";
import { channelNames, channels, type Channel, type Message, type MessageEvent, type Wording } from "./events";

const placeholder = /\{\{([^{}]*)\}\}/g;

export type Values = Record<string, string>;

/** The words with their values. What is in a value is never read as a placeholder. An empty value takes its paragraph along. */
export const fill = (text: string, values: Values) =>
  text
    .replace(placeholder, (whole, name: string) => values[name.trim()] ?? whole)
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** The placeholders that this event doesn't have, each once. */
export const unknownIn = ({ placeholders }: Pick<MessageEvent, "placeholders">, { title, body }: Wording) => [
  ...new Set(
    [...`${title} ${body}`.matchAll(placeholder)]
      .map(([, name]) => name!.trim())
      .filter((name) => !placeholders.includes(name)),
  ),
];

/** Outside the letters of a plain SMS each one holds less. */
const plainSms = /^[\n\r -~£¥èéùìòÇØøÅåΔΦΓΛΩΠΨΣΘΞÆæßÉ¤¡ÄÖÑÜ§¿äöñüà€]*$/;
export function smsSize(text: string) {
  const [one, more] = plainSms.test(text) ? [160, 153] : [70, 67];
  const messages = text.length <= one! ? 1 : Math.ceil(text.length / more!);
  return `${text.length} characters · ${messages} SMS`;
}

type Switches = Partial<Record<Message, boolean>>;
/** An event as the company has set it. */
export type EventSettings = {
  key: string;
  on: Switches;
  wording: Partial<Record<Message, Wording & { dlt_id: string | null }>>;
  /** Of a rule: its name, and whether nobody has saved its words yet. */
  name?: string;
  is_new?: boolean;
};

/** How many events use each channel. */
export const listed = (events: Pick<EventSettings, "on">[]) =>
  Object.fromEntries(
    channels.map((channel) => [
      channel,
      events.filter(({ on }) => on[channel] || (channel === "push" && on.push_employee)).length,
    ]),
  ) as Record<Channel, number>;

const service: Record<Channel, string> = {
  email: "The email service",
  push: "The browser's service",
  sms: "The SMS service",
};
const reasons: Record<string, string> = {
  no_mobile: "No mobile number in User Master",
  no_template: "No approved DLT template ID",
  too_late: "It waited for 2 days",
  made_up: "Made-up address",
  unknown: "DayDesk couldn't write it",
  no_browser: "No browser takes messages any more",
  no_reader: "The person left or has no email address any more",
};

/** Why a message didn't arrive, for the delivery log. */
export function reasonWords(reason: string | null, channel: Channel) {
  if (!reason) return undefined;
  if (reason === "not_set_up") return `${channelNames[channel]} isn't set up yet`;
  if (reason === "no_answer") return `${service[channel]} didn't answer`;
  const [, status] = reason.match(/^answered_(\d+)$/) ?? [];
  return status ? `${service[channel]} answered ${status}` : (reasons[reason] ?? reason);
}

export const templatesBack = { href: "/set-templates", label: "Template Master" };
export const templateTabs = ["messages", "channels", "templates", "log"] as const;
export type TemplateTab = (typeof templateTabs)[number];

export const aboutTemplates = ({ task, project }: Words, hasWork: boolean) =>
  `Every message DayDesk sends, by event. Each event has one template per channel, with placeholders, a preview and reset to default.${hasWork ? ` ${task.One} and ${project.one} templates are here too.` : ""}`;
