"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Picture } from "@/modules/screenshots/picture";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { openPages } from "./actions";
import { mostPages, pagesWords, type Print, type PrintedPage } from "./prints";

/** A little under the 5 minutes that a link works. */
const LINKS_WORK = 280_000;
const atATime = 20;

/** An image of each printed page. One opens larger in a tab of its own. */
export function Pages({ job, onClose }: { job: Print; onClose: () => void }) {
  const [pages, setPages] = useState<PrintedPage[]>();
  const [problem, setProblem] = useState(false);
  const [shown, setShown] = useState(atATime);
  const [, start] = useTransition();
  const load = () =>
    start(async () => {
      try {
        const found = await openPages(job.id);
        start(() => setPages(found));
      } catch (error) {
        unstable_rethrow(error);
        start(() => setProblem(true));
      }
    });
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    load();
  });

  // New links while this stays open, for the pages that are opened or shown later.
  useEffect(() => {
    if (!pages) return;
    const timer = setTimeout(() => void openPages(job.id).then(setPages, () => {}), LINKS_WORK);
    return () => clearTimeout(timer);
  }, [pages, job.id]);

  const missing = pages ? Math.max(0, Math.min(job.pages, mostPages) - pages.length) : 0;
  return (
    <Popup wide title={job.document ?? "Print job"} note={pagesWords(job.pages)} onClose={onClose}>
      <div className="bb">
        {problem ? (
          <p>Couldn&apos;t load the pages.</p>
        ) : !pages ? (
          <p className="muted" role="status">
            Loading…
          </p>
        ) : (
          <>
            <div className="shots">
              {pages.slice(0, shown).map((page) => (
                <Sheet key={page.page} {...page} />
              ))}
            </div>
            {pages.length > shown && (
              <div className="row" style={{ marginTop: 12 }}>
                <Button small onClick={() => setShown(shown + atATime)}>
                  Show more pages
                </Button>
                <span className="small muted">{`${shown} of ${pages.length}`}</span>
              </div>
            )}
            {job.pages > mostPages && (
              <p className="small muted" style={{ marginTop: 12 }}>
                Only the first {mostPages} pages have an image.
              </p>
            )}
            {missing > 0 && (
              <p className="small muted" style={{ marginTop: 12 }}>
                The device hasn&apos;t sent {pagesWords(missing)} yet.
              </p>
            )}
          </>
        )}
      </div>
      <div className="bf">
        <span className="sp" />
        {problem && (
          <Button
            icon="refresh"
            onClick={() => {
              setProblem(false);
              load();
            }}
          >
            Try again
          </Button>
        )}
        <Button look="main" onClick={onClose}>
          Close
        </Button>
      </div>
    </Popup>
  );
}

/** One page. Its picture stays as it was loaded while its link gets renewed. */
function Sheet({ page, link }: PrintedPage) {
  const [first] = useState(link);
  const picture = <Picture bar={`Page ${page}`} time={`p.${page}`} link={first} alt={`Page ${page}`} whole />;
  if (!link) return <div>{picture}</div>;
  return (
    <a href={link} target="_blank" rel="noreferrer">
      {picture}
    </a>
  );
}
