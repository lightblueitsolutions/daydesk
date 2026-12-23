import type { MetadataRoute } from "next";

/** An iPhone shows messages only for a site on the Home Screen that opens in a window of its own. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DayDesk",
    short_name: "DayDesk",
    start_url: "/",
    scope: "/",
    display: "standalone",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
