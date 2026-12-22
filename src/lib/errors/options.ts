import type { ExhaustiveDataCollection } from "@sentry/nextjs";
import { scrubEvent } from "./scrub";

/** Everything Sentry could collect about a person is off. A new kind of data stops the build until it is decided here. */
const dataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: false, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 5,
} satisfies ExhaustiveDataCollection;

/** Shared by the browser and the server. Errors only: no page timings, no screen replay. */
export const errorReportOptions = {
  environment: process.env.NEXT_PUBLIC_APP_ENVIRONMENT,
  release: process.env.NEXT_PUBLIC_APP_VERSION,
  dataCollection,
  beforeSend: scrubEvent,
};
