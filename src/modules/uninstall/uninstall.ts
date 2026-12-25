import type { Mark } from "@/ui/marks";

export type UninstallRequest = {
  id: string;
  /** UN-12. */
  number: string;
  device: string;
  at: string;
  /** The User ID that was typed at the device. */
  typed: string;
  tries: number;
  state: "waiting" | "refused" | "approved" | "removed";
  reason: "unknown" | "no_right" | "offline" | "replaced" | "key_cancelled" | null;
  /** Who got the code, or nothing. */
  approver: string | null;
  /** The reader is that approver. */
  mine: boolean;
  /** It can still be approved. */
  open: boolean;
  /** It was asked more than a day ago. */
  late: boolean;
  /** The email with the code could not be sent. */
  unsent: boolean;
};
export type UninstallRequests = { found: number; requests: UninstallRequest[] };

export const uninstallPage = "/mon-uninstall";
export const requestsOnAPage = 50;

/** Uninstall requests are a part of Monitor, for those who may change how devices are set up. */
export const mayOpenUninstall = (rights: string[]) =>
  rights.includes("monitoring.view") && rights.includes("devices.manage");

const why = {
  unknown: "unknown User ID",
  no_right: "this person can't approve",
  offline: "the device was offline",
  replaced: "asked again",
  key_cancelled: "the device's key was cancelled",
};

export function statusOf({ state, reason, approver, open, late, unsent }: UninstallRequest): [Mark, string] {
  if (state === "removed") return ["success", "Approved · uninstall ran"];
  if (state === "approved") return ["success", "Approved · waiting for the device"];
  if (state === "waiting" && open) return ["warning", `Code ${unsent ? "not sent" : "sent"} to ${approver}`];
  return [
    "danger",
    `Not approved (${reason ? why[reason] : late ? "not answered in time" : "the approver can't approve any more"})`,
  ];
}
