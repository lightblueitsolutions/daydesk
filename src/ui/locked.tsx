import { sensitiveRows } from "@/modules/roles/rights";
import { ButtonLink } from "./button";
import { Icon } from "./icon";

/** In the place of a page whose sensitive right the person's role doesn't have. */
export function RightMissing({ right, roleMaster }: { right: string; roleMaster: boolean }) {
  const name = sensitiveRows.find((row) => row.right === right)!.name;
  return (
    <div className="card">
      <div className="empty">
        <Icon name="lock" size={20} />
        <p style={{ margin: "8px 0 4px" }}>
          <b>Your role doesn&apos;t have this right</b>
        </p>
        <p className="small">
          {name} is a sensitive right. It starts off for every role except Super Admin. A Super Admin can switch it on
          for a role in Role Master.
        </p>
        {roleMaster && (
          <div style={{ marginTop: 12 }}>
            <ButtonLink small href="/set-roles">
              Open Role Master
            </ButtonLink>
          </div>
        )}
      </div>
    </div>
  );
}
