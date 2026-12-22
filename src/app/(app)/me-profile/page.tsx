import type { Metadata } from "next";
import { getMe } from "@/modules/me/data";
import { UsernameForm } from "@/modules/me/username";
import { PageHead, Panel } from "@/ui/page";

export const metadata: Metadata = { title: "My profile" };
export const instant = false;

export default async function MyProfilePage() {
  const me = await getMe();
  const facts: [string, string | null, boolean?][] = [
    ["User ID", me.user_number, true],
    ["Organisation ID", me.org_id, true],
    ["Role", me.role],
    ["Reports to", me.reports_to],
    ["Mobile", me.mobile, true],
    ["Home", `${me.location} › ${me.area}`],
    ["Email", me.email],
  ];
  return (
    <>
      <PageHead
        title="My profile"
        description="Your User ID never changes. Your username is product-wide and you can change it. You can't change your own monitoring settings."
      />
      <div className="grid g2">
        <Panel title="Account">
          <dl className="kv" style={{ marginBottom: 12 }}>
            {facts.map(([name, value, mono]) => (
              <div key={name} style={{ display: "contents" }}>
                <dt>{name}</dt>
                <dd className={mono ? "mono" : undefined}>{value ?? "—"}</dd>
              </div>
            ))}
          </dl>
          <UsernameForm username={me.username} />
        </Panel>
      </div>
    </>
  );
}
