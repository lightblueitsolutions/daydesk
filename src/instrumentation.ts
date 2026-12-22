import * as Sentry from "@sentry/nextjs";
import { errorReportOptions } from "@/lib/errors/options";

export function register() {
  Sentry.init({ ...errorReportOptions, dsn: process.env.SENTRY_DSN });
}

export const onRequestError = Sentry.captureRequestError;
