import "server-only";

import type { Answers } from "./boxes";
import { html } from "./html";
import { go, notFound } from "./page";
import { change, folded, inside, otherPages, pageNumber, read, table, type SignedIn } from "./pages";
import { alreadyDone, moment } from "./words";

type Row = {
  id: string;
  number: string;
  customer_id: string;
  customer: string;
  device_seats: number;
  /** Not told in the minutes before the database knows seats for shared devices. */
  shared_seats?: number;
  work_seats: number;
  paid_device_seats: number | null;
  paid_shared_seats?: number | null;
  paid_work_seats: number | null;
  state: "waiting" | "approved" | "declined";
  asked_at: string;
};

const address = "/seat-requests";
const states = { waiting: "Waiting", approved: "Approved", declined: "Declined" };
const doneWords: Record<string, string> = {
  approve: "Approved. The seats count from now. Make the invoice.",
  decline: "Declined. The customer's Super Admin gets an email.",
};

export async function seatRequestsPage(visit: SignedIn, answers: Answers = {}) {
  const { total, rows } = await read<{ total: number; rows: Row[] }>(visit, "console_seat_requests", {
    page: pageNumber(visit.query),
  });
  return inside(visit, {
    title: "Seat requests",
    done: !answers.problem && doneWords[visit.query.get("done") ?? ""],
    problem: answers.problem,
    body: html`<p>
        A device without a paid seat waits and records nothing. When you approve, waiting devices start by themselves.
      </p>
      ${
        rows.length === 0
          ? html`<p>No seat requests.</p>`
          : table(
              "Seat requests",
              [
                "Request",
                "Customer",
                "When",
                "Monitored device seats",
                "Shared device seats",
                "Work seats",
                "Status",
                "Decide",
              ],
              rows.map((row) => {
                const waits = row.state === "waiting";
                const seats = (asked = 0, paid: number | null = 0) =>
                  `${asked}${waits ? `, has ${paid ?? 0} now` : ""}`;
                return [
                  row.number,
                  html`<a href="/customers/${row.customer_id}">${row.customer}</a>`,
                  moment(row.asked_at),
                  seats(row.device_seats, row.paid_device_seats),
                  seats(row.shared_seats, row.paid_shared_seats),
                  seats(row.work_seats, row.paid_work_seats),
                  states[row.state],
                  waits && [
                    folded(visit, answers, address, { does: "approve", on: row.id, words: "Approve" }),
                    folded(visit, answers, address, { does: "decline", on: row.id, words: "Decline" }),
                  ],
                ];
              }),
            )
      }
      ${otherPages(visit.query, address, total)}`,
  });
}

export function decideSeats(visit: SignedIn) {
  const { does = "", on } = visit.typed;
  if (!Object.hasOwn(doneWords, does)) return notFound();
  return change(
    visit,
    async () => {
      await read(visit, "seats_decide", { request: on, approve: does === "approve" });
      return go(`${address}?done=${does}`);
    },
    (answers) => seatRequestsPage(visit, answers),
    { refusals: { in_use: alreadyDone } },
  );
}
