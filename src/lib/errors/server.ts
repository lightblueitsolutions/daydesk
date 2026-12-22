import * as Sentry from "@sentry/nextjs";
import { errorReportOptions, isVisitCounter } from "./options";

export function startErrorReports() {
  Sentry.init({
    ...errorReportOptions,
    dsn: process.env.SENTRY_DSN,
    integrations: (defaults) => [
      ...defaults.filter((part) => !isVisitCounter(part)),
      Sentry.httpServerIntegration({ sessions: false }),
    ],
  });
}
