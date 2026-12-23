"use client";

import { useRef } from "react";
import { dayOf } from "@/lib/dates";
import { Icon } from "@/ui/icon";
import { Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { showToast } from "@/ui/toast";
import { finishFile, openFile, startFile } from "./actions";
import { fileSizeWords, type Task } from "./work";

const most = 25 * 1024 * 1024;

/** The files of a task. The browser sends each one straight to the file store. */
export function Files({ task, timeZone }: { task: Task; timeZone: string }) {
  const [busy, save] = useSaving();
  const input = useRef<HTMLInputElement>(null);
  const mayAttach = task.may_comment && !task.is_archived;

  const attach = (file: File) => {
    if (file.size > most) return showToast("File too large. Maximum 25 MB.");
    save(async () => {
      const id = crypto.randomUUID();
      const place = await startFile(id, task, { name: file.name, size: file.size, type: file.type });
      if ("problem" in place) return { ok: false, problem: place.problem };
      const sent = await fetch(place.link, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type || "application/octet-stream" },
      }).catch(() => undefined);
      return sent?.ok ? finishFile(id, task.code) : { ok: false, problem: "Couldn't attach the file. Try again." };
    }, `Attached ${file.name}`);
  };
  const open = async (id: string) => {
    const file = await openFile(id, task.code).catch(() => ({ problem: "Couldn't open the file. Try again." }));
    if ("problem" in file) showToast(file.problem);
    else location.assign(file.link);
  };
  return (
    <Panel title="Attachments" flush>
      {task.files.map((file) => (
        <button type="button" className="li" key={file.id} title="Download" onClick={() => open(file.id)}>
          <span className="ic">
            <Icon name="document" size={14} />
          </span>
          <span className="bd">
            <b>{file.name}</b>
            <p>
              {fileSizeWords(file.bytes)} · uploaded by {file.by}
            </p>
          </span>
          <span className="ts">{dayOf(file.at, timeZone).slice(0, 6)}</span>
        </button>
      ))}
      {!mayAttach && !task.files.length && <div className="empty">No files.</div>}
      {mayAttach && (
        <div style={{ padding: "8px 12px" }}>
          <label className="btn sm" aria-disabled={busy}>
            <Icon name="upload" />
            {busy ? "Attaching…" : "Attach a file"}
            <input
              ref={input}
              type="file"
              className="sr"
              aria-label="Attach a file"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) attach(file);
                event.target.value = "";
              }}
            />
          </label>{" "}
          <span className="hint">Max 25 MB</span>
        </div>
      )}
    </Panel>
  );
}
