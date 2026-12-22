import "server-only";

import { box, type Answers } from "./boxes";
import { html } from "./html";
import { go, notFound } from "./page";
import { change, folded, inside, otherPages, pageNumber, read, table, type SignedIn } from "./pages";
import { day, today } from "./words";

type Row = {
  id: string;
  message: string;
  customers: string | null;
  starts_on: string;
  ends_on: string;
  state: "later" | "showing" | "ended";
};

const address = "/banners";
const states = { later: "Starts later", showing: "Showing", ended: "Ended" };
const doneWords: Record<string, string> = { publish: "Banner published.", end: "Banner ended." };

const bannerBoxes = (answers: Answers) => [
  box({ name: "message", label: "Message", hint: "3 to 300 characters. Every employee sees it." }, answers),
  box(
    {
      name: "to",
      label: "Show to",
      options: [
        ["all", "All customers"],
        ["chosen", "Chosen customers"],
      ],
    },
    answers,
  ),
  box(
    {
      name: "customers",
      label: "Organisation IDs",
      hint: "For chosen customers only, with commas between. Copy them from the Customers page.",
      optional: true,
    },
    answers,
  ),
  box({ name: "starts_on", label: "From", type: "date", value: today() }, answers),
  box({ name: "ends_on", label: "Until", type: "date", value: today(7), hint: "The last day it shows." }, answers),
];

export async function bannersPage(visit: SignedIn, answers: Answers = {}) {
  const { total, rows } = await read<{ total: number; rows: Row[] }>(visit, "console_banners", {
    page: pageNumber(visit.query),
  });
  return inside(visit, {
    title: "Banners",
    done: !answers.problem && doneWords[visit.query.get("done") ?? ""],
    problem: answers.problem,
    body: html`<p>
        A banner stands at the top of every page until its last day, or until the person closes it. The newest is on
        top.
      </p>
      ${folded(visit, answers, address, { does: "publish", words: "New banner", button: "Publish", boxes: bannerBoxes })}
      ${
        rows.length === 0
          ? html`<p>No banners.</p>`
          : table(
              "Banners",
              ["Message", "Customers", "From", "Until", "Status", "End"],
              rows.map((row) => [
                row.message,
                row.customers ?? "All customers",
                day(row.starts_on),
                day(row.ends_on),
                states[row.state],
                row.state !== "ended" &&
                  folded(visit, answers, address, { does: "end", on: row.id, words: "End it", button: "End now" }),
              ]),
            )
      }
      ${otherPages(visit.query, address, total)}`,
  });
}

const aboutMonitoring = "message_about_monitoring";

export function changeBanners(visit: SignedIn) {
  const { does = "", on, request, message, to, customers = "", starts_on, ends_on } = visit.typed;
  if (!Object.hasOwn(doneWords, does)) return notFound();
  return change(
    visit,
    async () => {
      if (does === "end") await read(visit, "banner_end", { banner: on });
      else
        await read(visit, "banner_publish", {
          request_id: request,
          typed: {
            message,
            starts_on,
            ends_on,
            everyone: to === "all",
            customers: customers.split(/[\s,]+/).filter(Boolean),
          },
        });
      return go(`${address}?done=${does}`);
    },
    ({ problems, ...answers }) =>
      bannersPage(visit, {
        ...answers,
        problems: problems?.[aboutMonitoring] ? { message: problems[aboutMonitoring] } : problems,
      }),
    {
      problems: {
        message: "Enter 3 to 300 characters.",
        [aboutMonitoring]: "Leave out monitoring, capture and watching. Employees see banners too.",
        customers: "Enter Organisation IDs that exist, with commas between.",
        starts_on: "Enter a date.",
        ends_on: "Enter a date that is today or later, and not before the first day.",
      },
    },
  );
}
