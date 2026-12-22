import { describe, expect, it } from "vitest";
import type { ErrorEvent } from "@sentry/nextjs";
import { scrubEvent, scrubText } from "@/lib/errors/scrub";

describe("scrubText", () => {
  it.each([
    ["Mail to asha.varghese@example.com failed", "Mail to [email] failed"],
    ["Call +91 98470 12345 back", "Call [phone] back"],
    ["Call 9847012345 back", "Call [phone] back"],
    ["From 203.0.113.42 today", "From [ip] today"],
    ["From 2001:db8:85a3::8a2e:370:7334 today", "From [ip] today"],
    [
      "duplicate key: Key (username)=(meera.nair) already exists.",
      "duplicate key: Key (username)=([removed]) already exists.",
    ],
    ['invalid input syntax for type uuid: "meera"', 'invalid input syntax for type uuid: "[removed]"'],
    ["/invite/q7Rk2mZx9LpT4vWc8NbY1sDf6GhJ3aEu", "/invite/[token]"],
    ["/reset?code=481920&next=/work", "/reset?[removed]"],
    [`Unexpected token 'M', "Meera Nair" is not valid JSON`, `Unexpected token 'M', "[removed]" is not valid JSON`],
    [
      `Unexpected token 'M', "Meera Nair"... is not valid JSON`,
      `Unexpected token 'M', "[removed]"... is not valid JSON`,
    ],
    ["Failing row contains (6, Meera Nair, 45000, null).", "Failing row contains ([removed])."],
    ["Key (name)=(Meera (HR)) already exists.", "Key (name)=([removed]) already exists."],
    ["Key (name)=(Meera) conflicts with existing key (name)=(Meera).", "Key (name)=([removed])."],
    ["Key (name)=(Meera) is not present in table", "Key (name)=([removed]) is not present in table"],
    ["/people/asha%40example.com", "/people/[email]"],
    ["Mail to josé.garcía@example.com failed", "Mail to [email] failed"],
    ["Call (98470) 12345 back", "Call [phone] back"],
    ["Call 098470-12345 back", "Call [phone] back"],
  ])("cleans %s", (given, expected) => {
    expect(scrubText(given)).toBe(expected);
  });

  it("keeps what a developer needs", () => {
    const text =
      "Cannot read properties of undefined (reading 'id') at row 42, id 6f1c1b1e-6a77-4b0c-9a4e-2f7f6f0f3b11";
    expect(scrubText(text)).toBe(text);
  });
});

describe("scrubEvent", () => {
  const event: ErrorEvent = {
    type: undefined,
    event_id: "0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f",
    release: "0123456789abcdef0123456789abcdef01234567",
    environment: "production",
    message: "asha@example.com could not sign in",
    server_name: "ip-10-0-0-1",
    user: { id: "u1", email: "asha@example.com", ip_address: "203.0.113.42" },
    request: {
      url: "https://www.daydesk.in/reset?code=481920",
      method: "POST",
      query_string: "code=481920",
      cookies: { session: "abc" },
      headers: { Cookie: "session=abc", "User-Agent": "Chrome" },
      data: { password: "Passw0rd!" },
    },
    extra: { form: { phone: "+919847012345" } },
    contexts: { trace: { trace_id: "a".repeat(32), span_id: "b".repeat(16), data: { "url.query": "q=meera" } } },
    fingerprint: ["meera@example.com"],
    breadcrumbs: [
      { category: "fetch", data: { url: "/api/people?q=meera", status_code: 200 } },
      { category: "ui.input", message: "input#f-email" },
      { category: "console", message: "saved meera@example.com" },
    ],
    exception: {
      values: [
        {
          type: "Error",
          value: "No user meera@example.com",
          stacktrace: {
            frames: [
              {
                filename: "app:///?code=481920&email=meera@example.com",
                abs_path: "https://www.daydesk.in/#code=481920",
              },
              {
                filename: "app:///_next/x.js",
                function: "saveUser",
                lineno: 4,
                vars: { email: "meera@example.com" },
                context_line: "<td>Meera Nair</td>",
              },
            ],
          },
        },
      ],
    },
  };

  it("leaves no personal detail anywhere in the event", () => {
    const sent = JSON.stringify(scrubEvent(structuredClone(event)));
    for (const secret of [
      "asha@",
      "meera",
      "Meera",
      "203.0.113.42",
      "9847012345",
      "481920",
      "Passw0rd",
      "session",
      "10-0-0-1",
    ]) {
      expect(sent).not.toContain(secret);
    }
  });

  it("keeps the error, where it happened and the release", () => {
    const sent = scrubEvent(structuredClone(event));
    expect(sent.event_id).toBe(event.event_id);
    expect(sent.release).toBe(event.release);
    expect(sent.environment).toBe("production");
    expect(sent.contexts).toEqual({ trace: { trace_id: "a".repeat(32), span_id: "b".repeat(16) } });
    expect(sent.request).toEqual({ url: "https://www.daydesk.in/reset", method: "POST" });
    expect(sent.exception?.values?.[0]?.value).toBe("No user [email]");
    expect(sent.exception?.values?.[0]?.stacktrace?.frames).toEqual([
      { filename: "app:///", abs_path: "https://www.daydesk.in/" },
      { filename: "app:///_next/x.js", function: "saveUser", lineno: 4 },
    ]);
  });
});
