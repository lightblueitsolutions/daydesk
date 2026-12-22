import { captureRequestError } from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") (await import("@/lib/errors/server")).startErrorReports();
}

export const onRequestError = captureRequestError;
