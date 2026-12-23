import { duration } from "@/lib/formats";
import { Badge, Tag } from "@/ui/marks";
import {
  isLate,
  isThisWeek,
  nearDay,
  priorities,
  projectStatuses,
  statuses,
  type Priority,
  type ProjectStatus,
  type Status,
  type TaskLine,
} from "./work";

/** The time that was logged on a task. */
export const loggedWords = (minutes: number | null) => (minutes === null ? "—" : duration(minutes));

export const PriorityMark = ({ priority }: { priority: Priority }) =>
  priority === "urgent" || priority === "high" ? (
    <Badge kind={priority === "urgent" ? "danger" : "warning"}>{priorities[priority]}</Badge>
  ) : (
    <Tag>{priorities[priority]}</Tag>
  );

export function StatusBadge({ status }: { status: Status }) {
  const [words, kind] = statuses[status];
  return <Badge kind={kind}>{words}</Badge>;
}

export function ProjectBadge({ status }: { status: ProjectStatus }) {
  const [words, kind] = projectStatuses[status];
  return <Badge kind={kind}>{words}</Badge>;
}

/** The due date, and whether it needs attention. */
export function Due({ task, today }: { task: Pick<TaskLine, "due_on" | "status">; today: string }) {
  const late = isLate(task, today);
  const soon = isThisWeek(task, today);
  return (
    <span>
      <span className="mono">{nearDay(task.due_on, today)}</span>
      {(late || soon) && " "}
      {late && <Badge kind="danger">Overdue</Badge>}
      {soon && <Tag>This week</Tag>}
    </span>
  );
}
