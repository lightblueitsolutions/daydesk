import * as Sentry from "@sentry/nextjs";
import { errorReportOptions, isVisitCounter } from "@/lib/errors/options";

Sentry.init({
  ...errorReportOptions,
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  integrations: (defaults) => defaults.filter((part) => !isVisitCounter(part)),
});
