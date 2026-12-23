import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asServer, run } from "@/lib/database/clients";
import { emailIsSetUp, sendEmail } from "@/lib/email";
import { queuedEmail, type Queued } from "./emails";

/**
 * Sends the emails that the database asked for. One that isn't sent is handed out again 10 minutes later, 3 times in all.
 * While the email account isn't set up, they all stay where they are.
 */
export async function sendWaitingEmails() {
  if (!emailIsSetUp()) return;
  const server = asServer();
  const waiting = await run<Queued[]>(server, "emails_take");
  await Promise.all(
    waiting.map(async (one) => {
      try {
        await sendEmail(queuedEmail(one));
        await run(server, "email_sent", { email: one.id });
      } catch (error) {
        Sentry.captureException(error, { tags: { email: one.event }, fingerprint: ["waiting-email", one.event] });
      }
    }),
  );
}
