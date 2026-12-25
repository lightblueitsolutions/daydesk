import type { UninstallRequest, UninstallRequests } from "@/modules/uninstall/uninstall";

const request = (number: number, at: string, device: string, more: Partial<UninstallRequest>): UninstallRequest => ({
  id: `request-${number}`,
  number: `UN-${number}`,
  device,
  at: `2026-12-${at}:00+05:30`,
  typed: "40128338",
  tries: 1,
  state: "refused",
  reason: null,
  approver: null,
  mine: false,
  open: false,
  late: false,
  unsent: false,
  ...more,
});
const sent = request(12, "22T10:12", "DEV-020", { state: "waiting", approver: "Divya Nair", open: true });
const unknown = request(11, "18T17:40", "DEV-021", { typed: "40128999", tries: 3, reason: "unknown" });

/** The prototype's uninstall requests, for someone else and for the approver. */
export const demoUninstalls: UninstallRequests = { found: 2, requests: [sent, unknown] };
export const myUninstalls: UninstallRequests = { found: 2, requests: [{ ...sent, mine: true }, unknown] };
/** What the prototype doesn't show: every other way that a request can end, and a second page. */
export const oddUninstalls: UninstallRequests = {
  found: 60,
  requests: [
    request(19, "22T11:02", "DEV-020", { state: "approved", approver: "Divya Nair" }),
    request(18, "22T09:30", "DEV-004", { state: "removed", approver: "Divya Nair" }),
    request(17, "21T16:00", "DEV-007", { typed: "", tries: 6, reason: "unknown" }),
    request(16, "21T12:00", "DEV-007", { reason: "no_right" }),
    request(15, "20T08:00", "DEV-012", { reason: "offline" }),
    request(14, "19T08:05", "DEV-012", { reason: "replaced" }),
    request(13, "19T08:00", "DEV-012", { state: "waiting", approver: "Divya Nair", late: true }),
    request(10, "18T08:00", "DEV-012", { state: "waiting", approver: "Divya Nair", open: true, unsent: true }),
    request(9, "17T08:00", "DEV-012", { state: "waiting", approver: "Divya Nair" }),
  ],
};
export const noUninstalls: UninstallRequests = { found: 0, requests: [] };
