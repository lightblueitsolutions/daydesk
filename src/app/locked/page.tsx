import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ThemeButton } from "@/frame/theme";
import { asPerson, run } from "@/lib/database/clients";
import { siteHost } from "@/lib/database/visitor";
import { day, money } from "@/lib/formats";
import { getExport } from "@/modules/export/data";
import { ExportState } from "@/modules/export/state";
import { StartExport } from "@/modules/export/start";
import { signOut } from "@/modules/sign-in/actions";
import { BesideBrand } from "@/modules/sign-in/card";
import { Button, ButtonLink } from "@/ui/button";
import { Icon } from "@/ui/icon";

export const metadata: Metadata = { title: "Account locked" };
export const instant = false;

type Notice = {
  company: string;
  /** The rest is for the Super Admin only. */
  contact?: string;
  records_until?: string;
  invoice?: { number: string; amount: number; currency: string; due_on: string } | null;
};

export default async function LockedPage() {
  const [notice, host] = await Promise.all([run<Notice | null>(await asPerson(), "lock_notice"), siteHost()]);
  // Unlocked in the meantime, or signed out. The first page knows which.
  if (!notice) redirect("/");
  const page = notice.contact ? await getExport() : undefined;
  const { company, contact, records_until, invoice } = notice;
  return (
    <BesideBrand
      title={<h1 className="title">Your account is locked{contact && !invoice ? "" : " for non-payment"}.</h1>}
      words={
        contact
          ? `${invoice ? "Pay the overdue invoice to unlock at once. " : ""}Devices keep capturing until ${day(records_until!)}, then stop.`
          : "Ask your company's DayDesk administrator to contact DayDesk."
      }
      foot={<span className="small mono">{host.startsWith("work.") ? "work.daydesk.in" : "monitor.daydesk.in"}</span>}
    >
      <div className="ch">
        <h2 className="card-title">
          <Icon name="lock" size={14} /> Account locked
        </h2>
      </div>
      <div className="cb stack">
        {contact ? (
          <>
            {invoice && (
              <p>
                Invoice <span className="mono">{invoice.number}</span> ·{" "}
                <span className="mono">{money(invoice.amount, invoice.currency)}</span> · due {day(invoice.due_on)}
              </p>
            )}
            <p className="small muted">
              Contact DayDesk to {invoice ? "pay" : "unlock"}. Data export stays available to the Super Admin.
            </p>
            <div className="row">
              <ButtonLink
                look="main"
                href={`mailto:${contact}?subject=${encodeURIComponent(`${invoice ? "Payment" : "Locked account"} for ${company}`)}`}
              >
                Contact DayDesk
              </ButtonLink>
              {!page?.running && <StartExport />}
            </div>
            {page && <ExportState page={page} />}
          </>
        ) : (
          // words-ok: a locked company's own words are closed too
          <p>DayDesk is paused for {company}. Your tasks and data are safe.</p>
        )}
        <div className="row" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
          <form action={signOut}>
            <Button type="submit" small>
              Sign out
            </Button>
          </form>
          <ThemeButton small />
        </div>
      </div>
    </BesideBrand>
  );
}
