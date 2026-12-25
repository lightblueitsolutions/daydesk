import type { Words } from "@/modules/words/words";
import { cleanName } from "./export";
import type { ListAbout } from "./steps";

type Column = ListAbout["columns"][number];
const wide = (head: string): Column => ({ head, width: 50 });
const name = (head: string): Column => ({ head, width: 26 });
const code = (head: string): Column => ({ head, code: true });

/** Everything that no report has, list by list. The columns are in the order of the database's `app.export_list`. */
export function exportLists({ location, area, team, project, task }: Words): ListAbout[] {
  const list = (key: string, file: string, columns: (string | Column)[]): ListAbout => ({
    list: key,
    file,
    columns: columns.map((column) => (typeof column === "string" ? { head: column } : column)),
  });
  const work = "Work data/";
  const records = "Records/";
  return [
    list("people", `${records}People`, [
      ...["User ID", name("First name"), name("Last name"), "Employee ID", name("Job title"), "Username"],
      ...[
        name("Email"),
        "Mobile",
        name("Role"),
        name(location.One),
        name(area.One),
        name("Reports to"),
        code("Status"),
      ],
    ]),
    list("places", `${records}Places`, [
      ...[name(location.One), name(area.One), "City", wide("Address"), "Phone", "Time zone", "In use"],
    ]),
    list("teams", `${records}${cleanName(team.Many)}`, [
      name(team.One),
      wide("About"),
      name("Manager"),
      name("Member"),
    ]),
    list("clients", `${work}Clients`, [
      ...["Client code", name("Client"), "Country", "City", "Currency", "Payment terms", "Tax ID"],
      ...[name("Contact"), "Phone", name("Email"), "Archived"],
    ]),
    list("projects", `${work}${cleanName(project.Many)}`, [
      ...[`${project.One} code`, name(project.One), "Part of", name("Client"), name(team.One), name("Owner")],
      ...[code("Status"), "Starts", "Due", "Billable", "Archived"],
    ]),
    list("tasks", `${work}${cleanName(task.Many)}`, [
      ...[`${task.One} code`, wide(task.One), `${project.One} code`, "Part of", wide("Description"), code("Status")],
      ...[code("Priority"), name("Assigned to"), name("Added by"), "Starts", "Due", "Estimate (minutes)", "Billable"],
      ...["Completed", "Archived"],
    ]),
    list("fields", `${work}Custom fields`, [`${task.One} code`, name("Field"), wide("Value")]),
    list("checklists", `${work}Checklists`, [`${task.One} code`, wide("Step"), "Done"]),
    list("comments", `${work}Comments`, ["When", `${task.One} code`, name("Who"), wide("Comment")]),
    list("history", `${work}History`, [
      ...["When", `${task.One} code`, name("Who"), code("What changed"), wide("Before"), wide("After")],
    ]),
    list("timers", `${work}Timers`, [
      ...[name("Person"), `${task.One} code`, "Started", "Ended", code("Stopped by"), wide("Reason for a change")],
    ]),
    list("timesheets", `${work}Timesheets`, [
      ...[name("Person"), "Week from", code("Status"), "Sent", name("Approver"), "Decided", wide("Note")],
    ]),
    list("timesheet_days", `${work}Timesheet days`, [
      ...[name("Person"), "Day", wide("What for"), "Active on the device (minutes)", "Timers (minutes)"],
      ...["Typed in (minutes)", code("Typed in as"), "Confirmed (minutes)"],
    ]),
    list("checks", `${work}Checks on ${cleanName(task.many)}`, [
      ...["Day", name("Person"), `${task.One} code`, name("App or site"), "Minutes", code("Limit"), code("Status")],
      name("Decided by"),
    ]),
    list("self_reports", `${work}End-of-day reports`, [
      ...["Day", name("Person"), wide("Finished"), wide("Blocked"), wide("Plan")],
    ]),
    list("rates", `${work}Rates`, [
      ...[code("Level"), name("Person"), name("Job title"), `${project.One} code`, name("Client"), "Rate", "Currency"],
      "From",
    ]),
    list("budgets", `${work}Budgets`, [`${project.One} code`, name(project.One), "Hours", "Amount", "Currency"]),
    list("disputes", `${records}Disputes`, [
      ...["Dispute", "When", name("Person"), code("Alert"), "Day of the alert", wide("Comment"), code("Status")],
      ...[name("Decided by"), "Decided"],
    ]),
    list("rules", `${records}Rules`, [
      ...["Rule", name("Name"), code("Kind"), wide("Watches for"), wide("Does"), "On", "Added", "Removed"],
    ]),
    list("notices", `${records}Monitoring notice`, ["Read on", "Device", name("Person"), name("Account"), "Version"]),
    list("live_views", `${records}Live views`, [
      ...["Started", "Ended", name("Watched by"), "Device", name("Person"), code("Kind"), "With sound"],
    ]),
    list("patterns", `${records}Patterns to look at`, [
      ...["Day", name("Person"), "Device", code("Pattern"), "From", "To", name("App or site"), wide("Details")],
    ]),
    list("clipboard", `${records}Clipboard`, ["When", name("Person"), "Device", wide("Copied text")]),
    list("network", `${records}Network history`, [
      "From",
      "To",
      name("Person"),
      "Device",
      code("Kind"),
      name("Network"),
    ]),
    list("signins", `${records}Failed sign-ins`, ["When", "Device", name("Account"), name("Person")]),
    list("places_seen", `${records}Location snapshots`, ["When", "Device", name("Person"), wide("Place")]), // words-ok: where a device is
    list("ai_activity", `${records}AI activity`, [
      ...["When", name("Who"), name("AI app"), code("What it did"), code("Kind"), wide("About"), code("Result")],
    ]),
    list("audit", `${records}Audit trail`, [
      "When",
      name("Who"),
      name("Action"),
      wide("Details"),
      wide("Before and after"),
    ]),
  ];
}
