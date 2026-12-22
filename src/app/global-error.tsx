"use client";

import { FirstTheme } from "@/frame/first-theme";
import "@/styles/index.css";
import { ErrorState } from "@/ui/states";

/** Shows when even the frame around the page can't be drawn, so it brings its own document. */
export default function GlobalError({ error }: { error: unknown }) {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <head>
        <FirstTheme />
        <title>DayDesk</title>
      </head>
      <body>
        <main className="content">
          <ErrorState error={error} retry={() => window.location.reload()} />
        </main>
      </body>
    </html>
  );
}
