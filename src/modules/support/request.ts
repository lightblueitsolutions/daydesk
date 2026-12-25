import type { Email } from "@/lib/email";
import type { Me } from "@/modules/me/data";

export const supportPage = "/me-support";

export type Request = { subject: string; content: string };

const longest = 5000;

/** What to correct, box by box. Nothing when the request can go. */
export function mistakesIn({ subject, content }: Request) {
  const mistakes = {
    ...((subject.length < 3 || subject.length > 120) && { subject: "Enter a subject of 3 to 120 letters." }),
    ...(content.length < 10 && { content: "Tell us what happened, in a sentence or more." }),
    ...(content.length > longest && {
      content: `Use at most ${longest.toLocaleString("en-IN")} letters. This has ${content.length.toLocaleString("en-IN")}.`,
    }),
  };
  return Object.keys(mistakes).length ? mistakes : undefined;
}

const oneLine = (words: string) => words.replace(/[\s\p{Cc}]+/gu, " ").trim();

/**
 * The email that becomes a ticket at DayDesk's help desk, always in this layout. The help desk serves other products too,
 * so the subject names this one. What DayDesk knows stands above what the person wrote.
 */
export function supportEmail(
  me: Pick<Me, "name" | "email" | "user_number" | "role" | "company" | "org_id">,
  from: { device: string; browser: string },
  { subject, content }: Request,
): Omit<Email, "to"> {
  const about = oneLine(subject);
  const facts = {
    Product: "DayDesk",
    "Organisation ID": me.org_id,
    Company: me.company,
    Name: me.name,
    "User ID": me.user_number,
    Role: me.role,
    Email: me.email,
    Browser: `${from.browser} on ${from.device}`,
  };
  return {
    subject: `[DayDesk] ${about}`,
    text: [
      "SUPPORT REQUEST",
      // For whoever answers: a help desk that doesn't go by Reply-To shows DayDesk's own address as the customer's.
      `Send the answer to ${oneLine(me.email)}, never to a no-reply address.`,
      Object.entries(facts)
        .map(([name, fact]) => `${name}: ${oneLine(fact)}`)
        .join("\n"),
      `Subject: ${about}`,
      `Content:\n${content}`,
    ].join("\n\n"),
    // DayDesk's own address takes no answers.
    replyTo: { email: me.email, name: oneLine(me.name) },
  };
}
