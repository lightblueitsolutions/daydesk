import { Badge, Neutral } from "@/ui/marks";
import { verdictWords, type Verdict } from "./list";

export function GroupMark({ verdict }: { verdict: Verdict }) {
  const words = verdictWords[verdict];
  if (verdict === "neutral") return <Neutral>{words}</Neutral>;
  return <Badge kind={verdict === "productive" ? "success" : "danger"}>{words}</Badge>;
}
