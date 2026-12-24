import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asServer, run } from "@/lib/database/clients";
import { dayOf, timeOf } from "@/lib/dates";
import { emailIsSetUp, isMadeUp, NotSent, sendEmail, type Email } from "@/lib/email";
import { ownWords, type OwnWord } from "@/modules/words/words";
import { messageEvents, type Wording } from "./events";
import { pushIsSetUp, sendPush } from "./push";
import type { Values } from "./wording";
import { adminEmail, emailFrom, pushFrom, written, type Waiting } from "./written";

/** Half a minute is left of the scheduler's minute for its other work. */
const longest = 20_000;

/**
 * Sends what the database asked for, on the channels that are set up. A message that doesn't leave is handed out once
 * more 10 minutes later. The others stay where they are.
 */
export async function sendWaitingMessages(origin: string) {
  const channels = [emailIsSetUp() && "email", pushIsSetUp() && "push"].filter(Boolean);
  if (!channels.length) return;
  const server = asServer();
  const end = Date.now() + longest;
  while (Date.now() < end) {
    const waiting = await run<Waiting[]>(server, "messages_take", { channels });
    if (!waiting.length) return;
    const done = await Promise.allSettled(
      waiting.map(async (one) => {
        const result = await (one.channel === "push" ? pushOne(one, origin) : emailOne(one, origin)).catch((error) => {
          Sentry.captureException(error, { tags: { message: one.event }, fingerprint: ["message", one.event] });
          return { problem: error instanceof NotSent ? error.reason : "unknown" };
        });
        // It may have left, and would go out twice if this weren't written down.
        const note = () => run(server, "message_done", { message: one.id, ...result });
        await note().catch(note);
      }),
    );
    for (const one of done) if (one.status === "rejected") throw one.reason;
  }
}

async function emailOne(one: Waiting, origin: string) {
  if (isMadeUp(one.email!)) return { problem: "made_up" };
  await sendEmail(one.message ? emailFrom(one, origin) : adminEmail(one), { once: true });
  return {};
}

/** One browser that takes it is enough: the others would tell the same person the same. */
async function pushOne(one: Waiting, origin: string) {
  const told = pushFrom(one, origin);
  const browsers = one.browsers ?? [];
  const results = await Promise.all(browsers.map((browser) => sendPush(browser, told)));
  const gone = browsers.filter((_browser, place) => results[place] === "gone").map(({ id }) => id);
  if (results.includes("sent")) return { gone };
  return { problem: results.find((result) => result !== "gone") ?? "no_browser", gone };
}

type Direct = {
  event: string;
  to: Email["to"];
  /** What this event's placeholders say. The rest is filled in here. */
  values: Values;
  /** DayDesk's words for it when they aren't those of Template Master. */
  standard?: Wording;
};
type Company = { is_on: boolean; company: string; zone: string; words: OwnWord[]; wording: Wording | null };

/** Sends an email that someone waits for, such as a code, in the company's own words. An error says that it didn't leave. */
export async function sendDirect({ event, to, values, standard }: Direct) {
  const server = asServer();
  // A code has to arrive, also when the company's words for it can't be read.
  const company = await run<Company | null>(server, "message_direct", { event, address: to.email }).catch((error) => {
    Sentry.captureException(error);
    return null;
  });
  if (company && !company.is_on) return;
  const now = new Date().toISOString();
  const zone = company?.zone ?? "Asia/Kolkata";
  const wording =
    company?.wording ??
    standard ??
    messageEvents(ownWords(company?.words ?? [])).find(({ key }) => key === event)!.wording.email!;
  const { title, body } = written(wording, {
    user_name: to.name,
    company_name: company?.company ?? "",
    link: "https://monitor.daydesk.in",
    date: dayOf(now, zone),
    time: timeOf(now, zone),
    ...values,
  });
  const note = (problem?: string) =>
    run(server, "message_note", { event, address: to.email, ...(problem && { problem }) }).catch(
      (error) => void Sentry.captureException(error),
    );
  if (isMadeUp(to.email)) return void (await note("made_up"));
  try {
    await sendEmail({ to, subject: title, text: body });
  } catch (error) {
    await note(error instanceof NotSent ? error.reason : "not_set_up");
    throw error;
  }
  await note();
}

/** Sends an email in DayDesk's own words that no company can change. It counts towards the day's limit, as the others do. */
export async function sendNow(email: Email) {
  await sendEmail(email);
  if (isMadeUp(email.to.email)) return;
  await run(asServer(), "email_sent", {}).catch((error) => void Sentry.captureException(error));
}
