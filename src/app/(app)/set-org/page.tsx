import type { Metadata } from "next";
import type { ReactNode } from "react";
import { dayOf } from "@/lib/dates";
import { phoneText } from "@/lib/phone";
import { getCompany } from "@/modules/company/data";
import { EditCompany } from "@/modules/company/edit";
import { exportPage } from "@/modules/export/export";
import { openSettings } from "@/modules/settings/server";
import { getWords } from "@/modules/company/mine";
import { ButtonLink } from "@/ui/button";
import { SettingRow } from "@/ui/form";
import { Badge } from "@/ui/marks";
import { Facts, PageHead, Panel } from "@/ui/page";

export const metadata: Metadata = { title: "Organisation Profile" };
export const instant = false;

export default async function OrganisationProfilePage() {
  const me = await openSettings("/set-org");
  const [{ company, office }, words] = await Promise.all([getCompany(), getWords()]);
  const { monitoring, work } = me.modules;
  const sites: [string, string, boolean][] = [
    ...(monitoring ? [["Monitor", "monitor.daydesk.in", true] as [string, string, boolean]] : []),
    ...(work ? [["Work", "work.daydesk.in", true] as [string, string, boolean]] : []),
  ];
  const details: [string, ReactNode, boolean?][] = [
    ["Legal name", company.name],
    ["Short name", company.short_name],
    ["Organisation ID", company.org_id, true],
    ["GSTIN", company.gstin, true],
    ["Registered address", office?.address],
    ["Phone", office?.phone && phoneText(office.phone), true],
    ["Default time zone", `${company.time_zone} (each ${words.location.one} can differ)`],
    ["Customer since", dayOf(company.created_at, company.time_zone), true],
  ];
  return (
    <>
      <PageHead
        title="Organisation Profile"
        description="Your organisation's details. The Organisation ID never changes."
        actions={me.may("company.manage") && <EditCompany company={company} />}
      />
      <div className="grid g2">
        <Panel title="Details">
          <Facts facts={details} />
        </Panel>
        <Panel title="Sites">
          <Facts facts={sites} />
          {monitoring && work && (
            <p className="small muted" style={{ marginTop: 8 }}>
              One sign-in works on both sites.
            </p>
          )}
        </Panel>
        <Panel title="Whole-organisation actions">
          {me.super_admin && (
            <SettingRow
              title="Export all data"
              detail={`One zip with every record${monitoring ? " and a Screenshots folder" : ""}`}
            >
              <ButtonLink href={exportPage}>Open</ButtonLink>
            </SettingRow>
          )}
          <SettingRow
            title="Hand over Super Admin"
            detail={me.super_admin ? "Move the top role to another person" : "Only the Super Admin can do this"}
          >
            {me.super_admin ? (
              <ButtonLink href="/set-handover">Open</ButtonLink>
            ) : (
              <Badge kind="offline">Super Admin only</Badge>
            )}
          </SettingRow>
        </Panel>
      </div>
    </>
  );
}
