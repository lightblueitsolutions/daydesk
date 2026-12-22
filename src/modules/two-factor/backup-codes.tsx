"use client";

import { Button } from "@/ui/button";
import { showToast } from "@/ui/toast";

/** Two halves are easier to copy by hand. */
const inHalves = (code: string) => `${code.slice(0, 5)}-${code.slice(5)}`;

/** The codes, the one time they show. */
export function BackupCodes({ codes }: { codes: string[] }) {
  const shown = codes.map(inHalves);
  const copy = () =>
    navigator.clipboard.writeText(shown.join("\n")).then(
      () => showToast("Codes copied"),
      () => showToast("Couldn't copy. Write them down or download them."),
    );
  const download = () => {
    const text = ["DayDesk backup codes", "Each one works once, in place of your two-factor code.", "", ...shown, ""];
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text.join("\r\n")], { type: "text/plain" }));
    link.download = "daydesk-backup-codes.txt";
    link.click();
    URL.revokeObjectURL(link.href);
  };
  return (
    <>
      <p className="small muted" style={{ marginBottom: 12 }}>
        Each works once. Keep them somewhere safe. They show only now, and you need one if you lose your phone.
      </p>
      <div className="grid g2 mono">
        {shown.map((code) => (
          <span className="tag" key={code}>
            {code}
          </span>
        ))}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <Button small onClick={copy}>
          Copy
        </Button>
        <Button small icon="download" onClick={download}>
          Download
        </Button>
      </div>
      <label className="row small" style={{ marginTop: 12 }}>
        <input type="checkbox" name="saved" value="yes" />
        I&apos;ve saved them
      </label>
    </>
  );
}
