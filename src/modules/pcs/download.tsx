"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { showToast } from "@/ui/toast";
import { findProgram, makeInstallerCode } from "./actions";

type Found = Awaited<ReturnType<typeof findProgram>>;
type Program = Extract<Found, { version: string }>;
const problem = "Couldn't download the installer. Try again.";

/** Fetches the file and unpacks it here. `tell` hears how much of it is there, in percent. */
async function fetchProgram({ version, bytes, packed }: Program, signal: AbortSignal, tell: (part: number) => void) {
  const answer = await fetch(`/mon-pcs/installer?version=${version}`, { signal });
  if (!answer.ok || !answer.body) throw new Error(`The installer answered ${answer.status}.`);
  let there = 0;
  const counted = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(piece, next) {
      there += piece.length;
      tell(Math.min(99, Math.floor((100 * there) / packed)));
      next.enqueue(piece);
    },
  });
  const unpacked = answer.body.pipeThrough(counted).pipeThrough(new DecompressionStream("gzip"));
  const file = await new Response(unpacked, { headers: { "content-type": "application/octet-stream" } }).blob();
  if (file.size !== bytes) throw new Error(`The installer has ${file.size} bytes instead of ${bytes}.`);
  return file;
}

function save(file: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // Not before the browser has taken it.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** The company's installer, from the head of All PCs or from the line that says there are none yet. */
export function DownloadInstaller({ company }: { company: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon="download" onClick={() => setOpen(true)}>
        Download installer
      </Button>
      {open && <Installer company={company} onClose={() => setOpen(false)} />}
    </>
  );
}

function Installer({ company, onClose }: { company: string; onClose: () => void }) {
  const [found, setFound] = useState<Found>();
  const [part, setPart] = useState<number>();
  const [failure, setFailure] = useState("");
  const leaves = useRef<AbortController>(undefined);

  useEffect(() => {
    const leaving = new AbortController();
    leaves.current = leaving;
    findProgram().then(
      (answer) => !leaving.signal.aborted && setFound(answer),
      () => !leaving.signal.aborted && setFound({ problem }),
    );
    return () => leaving.abort();
  }, []);

  const download = async (program: Program) => {
    const { signal } = leaves.current!;
    setFailure("");
    setPart(0);
    try {
      const file = await fetchProgram(program, signal, setPart);
      // Only now, because it stops the code before it.
      const code = await makeInstallerCode();
      if (!code.ok) throw new Error(code.problem);
      save(file, `DayDeskSetup-${code.answer}.exe`);
      showToast("Installer downloaded");
      onClose();
    } catch (error) {
      if (signal.aborted) return;
      setPart(undefined);
      setFailure(problem);
      unstable_rethrow(error);
    }
  };

  const program = found && "version" in found ? found : undefined;
  return (
    <Popup title="Download the DayDesk program" onClose={onClose}>
      <div className="bb">
        <p style={{ marginBottom: 12 }}>
          One installer with {company} built in. Windows 10 and 11. New PCs appear here as <b>Unassigned</b> within 2
          minutes.
        </p>
        {program && (
          <>
            <dl className="kv" style={{ marginBottom: 12 }}>
              <dt>File</dt>
              <dd className="mono">DayDeskSetup.exe</dd>
              <dt>Version</dt>
              <dd className="mono">{program.version}</dd>
              <dt>Size</dt>
              <dd className="mono">{Math.ceil(program.bytes / 1e6)} MB</dd>
            </dl>
            <p className="note">
              The file&apos;s name also holds your company&apos;s code, so don&apos;t change it. A new download stops
              earlier ones from adding more PCs. PCs that have joined stay.
            </p>
          </>
        )}
        <p className="note" role="status">
          {!found && "Loading…"}
          {part !== undefined && `Downloading, ${part}%. Keep this page open.`}
        </p>
        <p className="note" role="alert">
          {found && "problem" in found ? found.problem : failure}
        </p>
      </div>
      <div className="bf">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          look="main"
          icon="download"
          disabled={!program || part !== undefined}
          onClick={() => program && void download(program)}
        >
          Download installer
        </Button>
      </div>
    </Popup>
  );
}
