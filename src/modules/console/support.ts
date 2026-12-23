import "server-only";

import type { Answers } from "./boxes";
import { html } from "./html";
import { change, inside, otherPages, pageNumber, read, table, type SignedIn } from "./pages";
import { moment } from "./words";

export async function supportPage(visit: SignedIn) {
  const { total, rows } = await read<{ total: number; rows: { id: string; name: string; ends_at: string | null }[] }>(
    visit,
    "console_support",
    { page: pageNumber(visit.query) },
  );
  return inside(visit, {
    title: "Support access",
    body: html`<p>
        A customer's Super Admin switches this on for 24 hours. While it is on, you can open that customer's screenshots
        and recordings from its own page. Live view is never available here.
      </p>
      ${table(
        "Support access",
        ["Customer", "Support access"],
        rows.map((row) => [
          html`<a href="/customers/${row.id}">${row.name}</a>`,
          row.ends_at ? `On until ${moment(row.ends_at)}` : "Off",
        ]),
      )}
      ${otherPages(visit.query, "/support-access", total)}`,
  });
}

/** The database decides whether it opens, and writes it in the customer's own audit trail. */
export const openMedia = (
  visit: SignedIn,
  customer: string,
  again: (answers: Answers) => Promise<Response> | Response,
) =>
  change(
    visit,
    async () => {
      const media = await read<{ customer: string; ends_at: string }>(visit, "console_media", { customer });
      return inside(visit, {
        title: `Media of ${media.customer}`,
        body: html`<p>
            Support access is on until ${moment(media.ends_at)}. This opening is in the customer's audit trail.
          </p>
          <p>Screenshots and recordings can't be opened here yet.</p>
          <p><a href="/customers/${customer}">Back to ${media.customer}</a></p>`,
      });
    },
    again,
    {
      refusals: { media_locked: "Media is locked. Ask the customer's Super Admin to switch on support access." },
    },
  );
