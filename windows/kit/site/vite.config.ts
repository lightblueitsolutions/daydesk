import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = (file: string) => fileURLToPath(new URL(file, import.meta.url));

/** The site's own pages, for the trial of the PC tests. What needs Next.js or the database is stood in for. */
export default defineConfig({
  root: here("."),
  resolve: {
    alias: [
      { find: "@", replacement: here("../../../src") },
      { find: /^next\/(navigation|link)$/, replacement: here("./next.tsx") },
    ],
  },
  plugins: [
    {
      name: "stand-in-actions",
      enforce: "pre",
      // Each module keeps what it asks of the server in files of these names.
      resolveId: (asked, from) =>
        /^server-only$|\/(actions|data|server)$/.test(asked) && from?.replaceAll("\\", "/").match(/\/src\/(?!frame\/)/)
          ? here("./actions.ts")
          : null,
    },
  ],
  build: {
    emptyOutDir: true,
    chunkSizeWarningLimit: 5000,
    // What these pages could ask of the server and never do here.
    rolldownOptions: { shimMissingExports: true },
  },
});
