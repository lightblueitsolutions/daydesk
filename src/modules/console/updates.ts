import "server-only";

import { box, type Answers } from "./boxes";
import { html } from "./html";
import { go, notFound } from "./page";
import { change, folded, inside, read, table, type SignedIn } from "./pages";
import { alreadyDone, moment } from "./words";

type Rollout = {
  version: string;
  share: 5 | 100;
  state: "running" | "paused" | "stopped";
  clean_since: string | null;
  chosen: number;
  given: number;
  arrived: number;
  bad: number;
  versions: { version: string; devices: number }[];
};

const address = "/program-updates";
const states = { running: "Running", paused: "Paused by a Product Admin", stopped: "Stopped by DayDesk" };
const doneWords: Record<string, string> = {
  start: "Started. The first 5% of the devices get it when they next check in.",
  pause: "Paused. No more devices get it.",
  resume: "Resumed on 5%. A new clean day starts now.",
  all: "Sent to all devices.",
};

const percent = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : "None yet");
const dayAfter = (time: string) => new Date(new Date(time).getTime() + 86_400_000).toISOString();

const versionBoxes = (answers: Answers) => [
  box({ name: "version", label: "Version", hint: "Newer than every one before it, such as 1.4.3." }, answers),
  box(
    {
      name: "file_hash",
      label: "Fingerprint",
      hint: "The SHA-256 of the installer, 64 letters and digits. A device installs nothing else.",
    },
    answers,
  ),
];

export async function updatesPage(visit: SignedIn, answers: Answers = {}) {
  const rollout = await read<Rollout | null>(visit, "console_rollout");
  const part = (does: string, words: string, button: string, about: string) =>
    folded(visit, answers, address, { does, words, button, boxes: () => html`<p>${about}</p>` });
  const stopped = rollout?.state === "stopped";
  return inside(visit, {
    title: "Program updates",
    done: !answers.problem && !stopped && doneWords[visit.query.get("done") ?? ""],
    problem: answers.problem ?? (stopped && "Rollout paused: crash rate above limit."),
    status: answers.problem ? 422 : 200,
    body: html`<p>
        Each new version goes to 5% of the devices first, and to all of them after a clean day. It stops by itself when
        more than 2% of the updated devices stop or go silent.
      </p>
      ${
        rollout
          ? html`<dl>
                <dt>Version</dt>
                <dd>${rollout.version}</dd>
                <dt>Status</dt>
                <dd>${states[rollout.state]}</dd>
                <dt>Share of devices</dt>
                <dd>${rollout.share}%</dd>
                <dt>Devices told to update</dt>
                <dd>${rollout.given}${rollout.share < 100 && ` of ${rollout.chosen} chosen`}</dd>
                <dt>Devices on it</dt>
                <dd>${rollout.arrived}</dd>
                <dt>Stopped or silent</dt>
                <dd>${rollout.bad}, ${percent(rollout.bad, rollout.given)}</dd>
                ${
                  rollout.state === "running" &&
                  rollout.share < 100 &&
                  html`<dt>Clean day ends</dt>
                    <dd>
                      ${rollout.clean_since ? moment(dayAfter(rollout.clean_since)) : "24 hours after the first device has it"}
                    </dd>`
                }
              </dl>
              ${rollout.state === "running" && rollout.share < 100 && part("all", "Send to all devices now", "Send to all devices", "This skips the rest of the clean day.")}
              ${rollout.state === "running" && part("pause", "Pause", "Pause", "No more devices get this version. Those that have it keep it.")}
              ${rollout.state !== "running" && part("resume", "Resume on 5%", "Resume", "The clean day starts again.")}`
          : html`<p>No version has been sent yet.</p>`
      }
      ${folded(visit, answers, address, {
        does: "start",
        words: "Start a new version",
        button: "Send to 5% of the devices",
        boxes: versionBoxes,
      })}
      ${
        rollout &&
        html`<h2>Versions in use</h2>
          ${table(
            "Versions in use",
            ["Version", "Devices"],
            rollout.versions.map((row) => [row.version, row.devices]),
          )}`
      }`,
  });
}

export function changeUpdate(visit: SignedIn) {
  const { does = "", request, version = "", file_hash = "" } = visit.typed;
  if (!Object.hasOwn(doneWords, does)) return notFound();
  return change(
    visit,
    async () => {
      if (does === "start") await read(visit, "rollout_start", { request_id: request, typed: { version, file_hash } });
      else await read(visit, `rollout_${does}`);
      return go(`${address}?done=${does}`);
    },
    (answers) => updatesPage(visit, answers),
    {
      problems: {
        version: "Enter three numbers with dots, such as 1.4.3.",
        file_hash: "Enter the 64 letters and digits of the SHA-256.",
      },
      refusals: {
        "duplicate: version": "That version isn't newer than the last one. Nothing was changed.",
        in_use: alreadyDone,
      },
    },
  );
}
