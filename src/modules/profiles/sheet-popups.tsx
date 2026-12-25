"use client";

import { useState } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { FormPopup, TextField } from "@/ui/form";
import { StatusMark } from "@/ui/marks";
import { uploadSheet } from "./actions";
import { readList } from "./file";
import { problemLines, profilesPage, type Problem, type Since } from "./list";
import { SinceChoice } from "./since";
import { templates } from "./templates";

/** The sheet to fill in: empty, or with one of the templates in it. */
export function SheetDownload({ onClose }: { onClose: () => void }) {
  const [id, setId] = useState("");
  const about = templates.find((template) => template.id === id)?.about;
  return (
    <Popup title="Download a sheet" onClose={onClose}>
      <div className="bb">
        <div className="fld">
          <label htmlFor="sheet-start">Start with</label>
          <select className="inp" id="sheet-start" value={id} onChange={(event) => setId(event.target.value)}>
            <option value="">An empty sheet</option>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
          <span className="hint">{about ?? "Only the columns, for you to fill in."}</span>
        </div>
        <p className="note">
          One sheet can hold many profiles. It explains each column, and lists the names that you can write under
          &quot;Applies to&quot;.
        </p>
      </div>
      <div className="bf">
        <Button onClick={onClose}>Cancel</Button>
        {/* A plain link: this is a file, not a page. */}
        <a
          className="btn pri"
          href={`${profilesPage}/sheet${id && `?template=${id}`}`}
          download
          onClick={() => setTimeout(onClose)}
        >
          <span>Download</span>
        </a>
      </div>
    </Popup>
  );
}

/** Takes in a filled sheet, and then says what was saved and what couldn't be read. */
export function SheetUpload({ onClose }: { onClose: () => void }) {
  const words = useTerms();
  const [since, setSince] = useState<Since>("today");
  const [done, setDone] = useState<{ saved: string[]; problems: Problem[] }>();
  if (done) {
    const { rows, covers } = problemLines(done.problems, words);
    return (
      <Popup title="Upload a sheet" onClose={onClose}>
        <div className="bb">
          {done.saved.length > 0 && (
            <div className="ban info" role="status">
              <StatusMark kind="success" />
              <div className="sp">
                <b>Saved</b>
                {done.saved.map((line) => (
                  <div key={line}>{line}</div>
                ))}
              </div>
            </div>
          )}
          <Lines title={done.saved.length ? "Not saved from these rows" : "Nothing was saved"} lines={rows} />
          <Lines
            title={
              done.saved.length
                ? 'What is in it was saved. "Applies to" couldn\'t be read in these rows'
                : '"Applies to" couldn\'t be read in these rows'
            }
            lines={covers}
          />
          {done.problems.length > 0 && (
            <p className="note" style={{ marginTop: 12 }}>
              Correct these rows in your sheet and upload it again. What is saved already stays as it is.
            </p>
          )}
        </div>
        <div className="bf">
          <Button autoFocus onClick={onClose}>
            Close
          </Button>
        </div>
      </Popup>
    );
  }
  return (
    <FormPopup
      title="Upload a sheet"
      save={async (typed) => {
        const file = typed.get("file");
        const read = file instanceof File ? await readList(file, words) : { problem: "Choose a spreadsheet." };
        if ("problem" in read) return { ok: false, fields: { file: read.problem } };
        const answer = await uploadSheet(read.rows, since);
        if (!answer.ok) return answer;
        setDone(answer);
        return { ok: true };
      }}
      saveLabel="Upload"
      onClose={onClose}
      onSaved={() => {}}
    >
      <TextField
        type="file"
        name="file"
        label="Spreadsheet (.xlsx or .csv)"
        hint="The sheet from Download a sheet. A sheet without any profile in it goes on the company list."
        accept=".xlsx,.csv"
        style={{ padding: 4 }}
      />
      <div className="fld">
        <span className="small">
          <b>From when it counts</b>
        </span>
        <SinceChoice chosen={since} choose={setSince} />
      </div>
      <p className="note">Uploading adds and changes. It never takes anything off a list.</p>
    </FormPopup>
  );
}

/** Rows that need another look. There can be many, so they scroll. */
const Lines = ({ title, lines }: { title: string; lines: string[] }) =>
  lines.length > 0 && (
    <div className="ban" role="alert" style={{ marginTop: 12 }}>
      <StatusMark kind="warning" />
      <div className="sp">
        <b>{title}</b>
        <div className="scopebox" tabIndex={0} role="group" aria-label={title}>
          {lines.map((line, place) => (
            <div key={place}>{line}</div>
          ))}
        </div>
      </div>
    </div>
  );
