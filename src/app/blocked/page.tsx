import type { Metadata } from "next";
import { BesideBrand, CardFoot, CardHead } from "@/modules/sign-in/card";

export const metadata: Metadata = { title: "Site blocked", robots: { index: false }, referrer: "no-referrer" };

export const instant = false;

/** Where the Windows program sends the browser when a rule blocks a site, in Interactive mode only (DC-6). It keeps nothing. */
export default async function BlockedPage({ searchParams }: { searchParams: Promise<{ site?: string | string[] }> }) {
  const { site } = await searchParams;
  // Anyone can write such an address, so nothing but the name of a site is repeated here.
  const named = typeof site === "string" && site.length <= 253 && /^([a-z0-9-]+\.)+[a-z0-9-]{2,}$/i.test(site);
  return (
    <BesideBrand words="DayDesk runs on this computer for your company.">
      <CardHead title="This site is blocked by your company." />
      <div className="cb stack">
        <p style={{ overflowWrap: "anywhere" }}>
          DayDesk runs on this computer for your company, and didn&apos;t open {named ? <b>{site}</b> : "this site"}.
        </p>
        <p>If you need it for your work, ask your manager.</p>
      </div>
      <CardFoot />
    </BesideBrand>
  );
}
