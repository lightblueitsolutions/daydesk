import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { storeOrigin } from "./src/lib/file-store/address";
import { recordPages, redirects } from "./src/modules/sign-in/addresses";

const origin = (address: string | undefined) => (address ? new URL(address).origin : undefined);
const database = origin(process.env.NEXT_PUBLIC_SUPABASE_URL);

// Pictures, clips and attachments go straight between the browser and the private store, by links that last 5 minutes.
const files = origin(storeOrigin());

// Its box at the sign-in finds out whether a person is there. Only the live site uses it.
const captcha = "https://challenges.cloudflare.com";

const contentSecurityPolicy = Object.entries({
  "default-src": ["'self'"],
  // Next.js writes small start-up scripts into the page. The development server also needs eval.
  "script-src": ["'self'", "'unsafe-inline'", captcha, process.env.NODE_ENV === "development" && "'unsafe-eval'"],
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "data:", "blob:", files],
  "media-src": ["'self'", files],
  "connect-src": [
    "'self'",
    database,
    database?.replace(/^http/, "ws"),
    files,
    origin(process.env.NEXT_PUBLIC_SENTRY_DSN),
  ],
  "frame-src": ["'self'", captcha],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  // Signing in can lead from one of DayDesk's addresses to another.
  "form-action": ["'self'", "https://monitor.daydesk.in", "https://work.daydesk.in"],
  "frame-ancestors": ["'none'"],
})
  .map(([name, sources]) => `${name} ${sources.filter(Boolean).join(" ")}`)
  .join("; ");

// Made-up pages for the automatic tests and for previews. The live site is built without them.
const showFixtures = process.env.FIXTURES === "on" || process.env.VERCEL_ENV === "preview";

const nextConfig: NextConfig = {
  pageExtensions: ["tsx", "ts", ...(showFixtures ? ["fixture.tsx"] : [])],
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  // A sheet of 5,000 rows for productivity profiles. The usual megabyte is too little for it.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // Its own files, which it reads while it runs, would be missing from a bundle.
  serverExternalPackages: ["pdfkit"],
  // The letters of a PDF. They stand in the PC program's folder, so that the repository has them once.
  outputFileTracingIncludes: {
    "/report/[name]/download": ["./windows/src/DayDesk.Agent/Fonts/SourceSans3-*.ttf"],
    "/api/jobs": ["./windows/src/DayDesk.Agent/Fonts/SourceSans3-*.ttf"],
  },
  env: {
    NEXT_PUBLIC_APP_VERSION: process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.APP_VERSION ?? "local",
    // Where the Windows program's releases are (src/lib/program.ts).
    REPOSITORY: [process.env.VERCEL_GIT_REPO_OWNER, process.env.VERCEL_GIT_REPO_SLUG].filter(Boolean).join("/"),
    NEXT_PUBLIC_APP_ENVIRONMENT: process.env.VERCEL_ENV ?? "local",
  },
  redirects: async () => redirects,
  rewrites: async () =>
    Object.entries(recordPages).map(([address, folder]) => ({
      source: `${address}:key`,
      destination: `${folder}:key`,
    })),
  async headers() {
    return [
      {
        source: "/:path*",
        // The console sends its own, which are stricter (src/modules/console/page.ts).
        missing: [{ type: "host", value: "product\\.admin\\.console\\..+" }],
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  // The token names the organisation, so it isn't written here.
  project: "daydesk",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: true,
  telemetry: false,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN, deleteSourcemapsAfterUpload: true },
});
