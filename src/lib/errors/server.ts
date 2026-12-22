import * as Sentry from "@sentry/nextjs";
import { errorReportOptions, isVisitCounter } from "./options";

export function startErrorReports() {
  Sentry.init({
    ...errorReportOptions,
    dsn: process.env.SENTRY_DSN,
    integrations: (defaults) => [
      // "Http" counts every request, so its server half is added again with counting off.
      ...defaults.filter((part) => !isVisitCounter(part) && part.name !== "Http"),
      Sentry.httpServerIntegration({ sessions: false }),
    ],
  });
}
