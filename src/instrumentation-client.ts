import * as Sentry from "@sentry/nextjs";
import { errorReportOptions } from "@/lib/errors/options";

Sentry.init({ ...errorReportOptions, dsn: process.env.NEXT_PUBLIC_SENTRY_DSN });
