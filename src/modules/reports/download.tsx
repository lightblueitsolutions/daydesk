"use client";

import { useRef, useState } from "react";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, type SaveResult } from "@/ui/form";
import { makeReport } from "./actions";
import {
  fileAddress,
  formatOf,
  formats,
  tooLarge,
  type Filters,
  type Format,
  type PageFile,
  type ReportName,
} from "./reports";

type Props = {
  /** The name on the pop-up. */
  title: string;
  label?: string;
  /** The one that is chosen at first. */
  format?: Format;
  look?: "main";
} & (
  | { name: PageFile; asked: Record<string, string | undefined> }
  | { name: ReportName; asked: Filters; large: boolean | undefined }
);

/** Asks for the kind of file, and fetches it. A large report is made in the background instead. */
export function DownloadButton({ title, label = "Download", format = "xlsx", look, ...of }: Props) {
  const [open, setOpen] = useState(false);
  // Pressing again after a lost answer asks for the same file, and doesn't have it made twice.
  const id = useRef("");
  const report = "large" in of && of.large ? of : undefined;
  return (
    <>
      <Button
        icon="download"
        look={look}
        onClick={() => {
          id.current = crypto.randomUUID();
          setOpen(true);
        }}
      >
        {label}
      </Button>
      {open && (
        <FormPopup
          title="Download"
          saveLabel={report ? "Email it to me" : "Download"}
          onClose={() => setOpen(false)}
          save={async (typed) => {
            if (report) return makeReport(id.current, report.name, report.asked);
            return fetchFile(fileAddress(of.name, formatOf(typed.get("format")) ?? format, of.asked));
          }}
        >
          <p style={{ marginBottom: 12 }}>{title}</p>
          {report ? (
            <p>{`${tooLarge} It comes as an Excel file, and its link works for 24 hours.`}</p>
          ) : (
            <SelectField name="format" label="Format" defaultValue={format} options={[...formats]} />
          )}
        </FormPopup>
      )}
    </>
  );
}

const lost = "Couldn't make the file. Try again.";
const refusals: Record<number, string> = {
  404: "This isn't there any more, or you may no longer see it. Reload the page.",
  413: "This report has become large. Reload the page, then press the button again.",
};

/** Fetches the file and has the browser save it. When it can't be made, the pop-up says so. */
async function fetchFile(address: string): Promise<SaveResult> {
  try {
    const answer = await fetch(address, { cache: "no-store" });
    if (!answer.ok || answer.redirected) return { ok: false, problem: refusals[answer.status] ?? lost };
    const file = URL.createObjectURL(await answer.blob());
    const link = document.createElement("a");
    link.href = file;
    link.download = /filename="([^"]+)"/.exec(answer.headers.get("content-disposition") ?? "")?.[1] ?? "report";
    document.body.append(link);
    link.click();
    link.remove();
    // The browser has begun to save it by then.
    setTimeout(() => URL.revokeObjectURL(file), 60_000);
    return { ok: true };
  } catch {
    return { ok: false, problem: lost };
  }
}
