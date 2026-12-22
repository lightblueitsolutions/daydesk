"use client";

import { useLayoutEffect } from "react";
import { chooseTheme } from "@/frame/first-theme";
import "@/styles/index.css";
import { ErrorState } from "@/ui/states";

/** Shows when even the frame around the page can't be drawn, so it brings its own document. */
export default function GlobalError({ error }: { error: unknown }) {
  // The browser doesn't run a script that React adds to a page already open, so it is run here.
  useLayoutEffect(() => {
    const script = document.createElement("script");
    script.textContent = chooseTheme;
    document.head.append(script);
  }, []);
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <head>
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
