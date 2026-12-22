import type { Breadcrumb, ErrorEvent, StackFrame } from "@sentry/nextjs";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Order matters: the wider patterns come after the ones that name what they found.
const REPLACEMENTS: [RegExp, string | ((match: string) => string)][] = [
  [/Failing row contains \(.*\)/gs, "Failing row contains ([removed])"],
  [/=\(.*?\)(?= already exists| is not present| is still referenced|\.|$)/g, "=([removed])"],
  [/".*"(?=(?:\.\.\.)? is not valid JSON)/gs, '"[removed]"'],
  [
    /((?:invalid input (?:syntax|value) for|date\/time field value out of range|value out of range)[^"]*")[^"]*"/g,
    '$1[removed]"',
  ],
  [/\?[^\s"'#]*=[^\s"'#]*/g, "?[removed]"],
  [/[\p{L}\p{M}\d.%+_-]+(?:@|%40)[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/giu, "[email]"],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]"],
  [/(?<![\w:])(?=[0-9a-f:]*[0-9a-f]:)(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{0,4}(?![\w:])/gi, "[ip]"],
  [/(?<![\w-])(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{24,}(?![\w-])/g, (match) => (UUID.test(match) ? match : "[token]")],
  [/(?<![\w.+-])(?!\d{4}-\d{2}-\d{2})[+(]?\d(?:[ ()-]{0,2}\d){9,14}(?![\w-])/g, "[phone]"],
];

/** Removes what could identify a person from a piece of text. */
export function scrubText(text: string): string {
  return REPLACEMENTS.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement as string), text);
}

function scrubDeep(value: unknown): unknown {
  if (typeof value === "string") return scrubText(value);
  if (Array.isArray(value)) return value.map(scrubDeep);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, scrubDeep(inner)]));
  }
  return value;
}

/** Only these kinds of step are kept, because the others can hold what a person typed or read. */
const KEPT_STEPS = new Set(["navigation", "fetch", "xhr", "http"]);

function scrubStep(step: Breadcrumb): Breadcrumb {
  const { from, to, url, method, status_code } = step.data ?? {};
  const address = (value: unknown) => (typeof value === "string" ? scrubText(value.split(/[?#]/)[0] ?? "") : undefined);
  return {
    type: step.type,
    category: step.category,
    level: step.level,
    timestamp: step.timestamp,
    data: { from: address(from), to: address(to), url: address(url), method, status_code },
  };
}

/** An address without its codes. A page's own address can stand where a script's name should be. */
const placeOnly = (address: string | undefined) => address && scrubText(address.split(/[?#]/)[0] ?? "");

/** Source lines are left out: a script inside a page would bring the page's text with it. */
function scrubFrame(frame: StackFrame): StackFrame {
  return {
    filename: placeOnly(frame.filename),
    abs_path: placeOnly(frame.abs_path),
    function: frame.function,
    module: frame.module,
    lineno: frame.lineno,
    colno: frame.colno,
    in_app: frame.in_app,
    platform: frame.platform,
  };
}

/**
 * Builds the report that leaves DayDesk. It copies the named parts instead of
 * deleting the risky ones, so a field Sentry adds later is left out until someone
 * decides that it is safe.
 */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const { browser, os, runtime, trace } = event.contexts ?? {};
  const ids = trace && { trace_id: trace.trace_id, span_id: trace.span_id, parent_span_id: trace.parent_span_id };
  const contexts = Object.fromEntries(
    Object.entries({ browser, os, runtime, trace: ids }).filter(([, value]) => value !== undefined),
  );
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    logger: event.logger,
    release: event.release,
    dist: event.dist,
    environment: event.environment,
    sdk: event.sdk,
    fingerprint: event.fingerprint?.map(scrubText),
    debug_meta: event.debug_meta,
    sdkProcessingMetadata: event.sdkProcessingMetadata,
    contexts,
    message: event.message === undefined ? undefined : scrubText(event.message),
    transaction: event.transaction === undefined ? undefined : scrubText(event.transaction),
    tags: scrubDeep(event.tags) as ErrorEvent["tags"],
    request: event.request && {
      url: placeOnly(event.request.url),
      method: event.request.method,
    },
    breadcrumbs: event.breadcrumbs?.filter((step) => KEPT_STEPS.has(step.category ?? "")).map(scrubStep),
    exception: event.exception && {
      values: event.exception.values?.map((value) => ({
        type: value.type,
        value: value.value === undefined ? undefined : scrubText(value.value),
        mechanism: value.mechanism && { type: value.mechanism.type, handled: value.mechanism.handled },
        module: value.module,
        stacktrace: value.stacktrace && { frames: value.stacktrace.frames?.map(scrubFrame) },
      })),
    },
  };
}
