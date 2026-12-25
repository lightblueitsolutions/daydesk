import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { dateIn } from "@/modules/activity/day";
import { ActivityList } from "@/modules/ai/activity-list";
import { connectorAddress } from "@/modules/ai/address";
import { getActivity, getAiFigures, getAiSettings } from "@/modules/ai/data";
import { ConnectorHead, ConnectorSettings } from "@/modules/ai/settings";
import type { Me } from "@/modules/me/data";
import { openSettings } from "@/modules/settings/server";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "AI Connector (MCP)" };
export const instant = false;

export default async function ConnectorPage() {
  const me = await openSettings("/set-mcp");
  return (
    <>
      <ConnectorHead />
      <Suspense fallback={<LoadingState />}>
        <Settings me={me} mayChange={me.may("roles.manage")} />
      </Suspense>
    </>
  );
}

async function Settings({ me, mayChange }: { me: Me; mayChange: boolean }) {
  const [settings, activity, figures, sent] = await Promise.all([
    getAiSettings(),
    me.super_admin ? getActivity(true, { show: "all" }) : undefined,
    me.super_admin ? getAiFigures(true) : null,
    headers(),
  ]);
  return (
    <div className="stack">
      <ConnectorSettings
        {...settings}
        figures={figures}
        hasOwn={me.may_have_ai}
        link={connectorAddress(sent)}
        timeZone={me.time_zone}
        mayChange={mayChange}
      />
      {activity && (
        <ActivityList
          everyone
          newest={activity}
          timeZone={me.time_zone}
          today={dateIn(me.time_zone)}
          assistants={(settings.connections ?? []).map(({ id, app, person }) => ({ id, name: `${app} of ${person}` }))}
        />
      )}
    </div>
  );
}
