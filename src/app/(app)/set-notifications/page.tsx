import type { Metadata } from "next";
import Link from "next/link";
import { getNotifications } from "@/modules/messages/data";
import { AlertDeliveries, OtherNotifications } from "@/modules/messages/delivery";
import { openSettings } from "@/modules/settings/server";
import { PageHead } from "@/ui/page";

export const metadata: Metadata = { title: "Notifications" };
export const instant = false;

export default async function NotificationsPage() {
  await openSettings("/set-notifications");
  const page = await getNotifications();
  return (
    <>
      <PageHead
        title="Notifications"
        description={
          <>
            Email (sent through the email service) and in-app with a bell count. Urgent alerts instant, the rest in one
            daily email at 18:00. Background-mode people never receive any monitoring email, notification or pop-up. The
            wording of every message and the push, email and SMS switches are in{" "}
            <Link href="/set-templates">Template Master</Link>.
          </>
        }
      />
      <div className="split">
        <AlertDeliveries alerts={page.alerts} />
        <OtherNotifications workPush={page.work_push} />
      </div>
    </>
  );
}
