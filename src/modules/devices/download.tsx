"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { showToast } from "@/ui/toast";
import { findProgram, startInstaller } from "./actions";

type Found = Awaited<ReturnType<typeof findProgram>>;
const problem = "Couldn't download the installer. Try again.";

/** The company's installer, from the head of All Devices or from the line that says there are none yet. */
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
  const [starting, setStarting] = useState(false);
  const [failure, setFailure] = useState("");

  useEffect(() => {
    let left = false;
    const show = (answer: Found) => !left && setFound(answer);
    findProgram().then(show, () => show({ problem }));
    return () => {
      left = true;
    };
  }, []);

  const download = async () => {
    setFailure("");
    setStarting(true);
    try {
      const answer = await startInstaller();
      if ("link" in answer) {
        // The store sends it as a file to save, so this page stays.
        window.location.assign(answer.link);
        showToast("Download started. Your browser shows how far it is.");
        return onClose();
      }
      setFailure(answer.problem);
    } catch (error) {
      setFailure(problem);
      unstable_rethrow(error);
    } finally {
      setStarting(false);
    }
  };

  const program = found && "version" in found ? found : undefined;
  return (
    <Popup title="Download the DayDesk program" onClose={onClose}>
      <div className="bb">
        <p style={{ marginBottom: 12 }}>
          One installer with {company} built in. Windows 10 and 11. New devices appear here as <b>Unassigned</b> within
          2 minutes.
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
              earlier ones from adding more devices. Devices that have joined stay.
            </p>
          </>
        )}
        <p className="note" role="status">
          {!found && "Loading…"}
          {starting && "Starting the download…"}
        </p>
        <p className="note" role="alert">
          {found && "problem" in found ? found.problem : failure}
        </p>
      </div>
      <div className="bf">
        <Button onClick={onClose}>Cancel</Button>
        <Button look="main" icon="download" disabled={!program || starting} onClick={() => void download()}>
          Download installer
        </Button>
      </div>
    </Popup>
  );
}
