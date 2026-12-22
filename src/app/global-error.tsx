"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

/** Shows when even the frame around the page can't be drawn, so it brings its own document. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en-IN">
      <body>
        <main>
          <h1>Couldn&apos;t load this page.</h1>
          <p>We&apos;ve logged it for support.</p>
          <button type="button" onClick={() => window.location.reload()}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
