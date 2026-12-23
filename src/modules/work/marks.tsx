import { Badge, Tag } from "@/ui/marks";
import { isLate, isThisWeek, nearDay, priorities, statuses, type Priority, type Status, type TaskLine } from "./work";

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

/** The due date, and whether it needs attention. */
export const Due = ({ task, today }: { task: Pick<TaskLine, "due_on" | "status">; today: string }) => (
  <>
    <span className="mono">{nearDay(task.due_on, today)}</span>
    {isLate(task, today) ? (
      <>
        {" "}
        <Badge kind="danger">Overdue</Badge>
      </>
    ) : (
      isThisWeek(task, today) && (
        <>
          {" "}
          <Tag>This week</Tag>
        </>
      )
    )}
  </>
);
