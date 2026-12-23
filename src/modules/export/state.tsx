import { momentOf } from "@/lib/dates";
import { count } from "@/lib/formats";
import { Icon } from "@/ui/icon";
import { StatusMark } from "@/ui/marks";
import { bytesWords, partAddress, partName, type ExportPage } from "./export";

/** How far the export is, and its files while they are there. Nothing when there is none. */
export function ExportState({ page: { short_name, time_zone, running, ready } }: { page: ExportPage }) {
  return (
    <>
      {running?.failing && (
        <div className="ban danger" role="alert">
          <StatusMark kind="danger" />
          <span className="sp">The export failed. We&apos;ve been told and will retry within an hour.</span>
        </div>
      )}
      {running && !running.failing && (
        <div className="ban info">
          <Icon name="clock" />
          <span className="sp">
            Export running since {momentOf(running.started_at, time_zone)}
            {running.parts > 0 && ` · ${count(running.parts, "part")} ready`}
          </span>
        </div>
      )}
      {ready && (
        <div>
          <p className="small muted">You can save these files until {momentOf(ready.ends_at, time_zone)}.</p>
          {ready.parts.map(({ part, bytes }) => (
            <div key={part} className="setrow">
              <div className="tx">
                <b style={{ overflowWrap: "anywhere" }}>{partName(short_name, ready.made_on, part)}</b>
                <span>{bytesWords(bytes)}</span>
              </div>
              {/* A plain link: the browser saves what it leads to and stays on this page. */}
              <a className="btn" href={partAddress(ready.id, part)} aria-label={`Save part ${part}`}>
                <Icon name="download" />
                <span>Save</span>
              </a>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
