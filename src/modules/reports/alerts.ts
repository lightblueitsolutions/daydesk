import type { Words } from "@/modules/words/words";

/** The kinds of alert that DayDesk raises, in the words of 03-screens.md. */
export const alertNames = ({ task, project }: Words): Record<string, string> => ({
  tamper: "Tampering",
  unmatched_account: "Unmatched Windows account",
  seat_waiting: "PC waiting for a seat",
  uninstall: "Uninstall attempt",
  over_break: "Over break",
  over_estimate: `${task.One} over its estimate`,
  over_budget: `${project.One} over its budget`,
  failed_signins: "Failed PC sign-ins",
  over_private: "Private time over the limit",
});
