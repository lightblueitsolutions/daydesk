import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { viewLink } from "@/lib/file-store/store";
import { openShared } from "@/modules/reports/data";
import { BesideBrand, CardFoot, CardHead } from "@/modules/sign-in/card";
import { failed } from "@/modules/sign-in/server";
import { tooManyTries } from "@/modules/sign-in/words";

// Nobody finds it by searching, and the address of the next page never hears it.
export const metadata: Metadata = { title: "Shared report", robots: { index: false }, referrer: "no-referrer" };
export const instant = false;

/** The link in an email about a scheduled report to someone outside the company. It opens the file, for 7 days. A colleague
 * without reports of their own comes to /shared/ended when theirs is over, and whoever exported screenshots to /shared/export. */
export default async function SharedPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let link: string | undefined;
  let waits = token === "later";
  let tooMany: string | undefined;
  try {
    const made = /^[0-9a-f]{64}$/.test(token) && (await openShared(token));
    if (made && "wait_seconds" in made) tooMany = tooManyTries(made.wait_seconds);
    else if (made) link = viewLink(made.path, `${made.report}-${made.made_on}.${made.format}`);
  } catch (error) {
    failed(error, "");
    waits = true;
  }
  if (link) redirect(link);
  if (token === "export")
    return (
      <BesideBrand>
        <CardHead title="Exported screenshots" />
        <div className="cb stack">
          <p>
            This file can&apos;t be opened any more. It stays for 24 hours, and only while you may see these
            screenshots. Make a new one on the <Link href="/mon-shots">Screenshots page</Link>.
          </p>
        </div>
        <CardFoot />
      </BesideBrand>
    );
  return (
    <BesideBrand>
      <CardHead title="Shared report" />
      <div className="cb stack">
        <p>
          {tooMany ??
            (waits
              ? "Couldn't open the report just now. Try the link again in a minute."
              : "This link doesn't open a report any more. It works for 7 days at most. Ask the company that sent it to you.")}
        </p>
      </div>
      <CardFoot />
    </BesideBrand>
  );
}
