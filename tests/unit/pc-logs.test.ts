import { afterEach, describe, expect, it, vi } from "vitest";
import { placeIn } from "@/lib/database/visitor";
import { connectionName, recentWords, tabOf } from "@/modules/pc-logs/logs";

describe("the logs of a PC", () => {
  const drop = (to: string) => ({ kind: "drop" as const, name: null, at: "2026-12-22T07:58:05Z", to });

  it("a time without internet is named by how long it took", () => {
    expect(connectionName(drop("2026-12-22T08:00:15Z"))).toBe("2m 10s");
    expect(connectionName(drop("2026-12-22T10:13:05Z"))).toBe("2h 15m");
    expect(connectionName({ kind: "wifi", name: "DEX-5G", at: "2026-12-22T07:58:05Z", to: null })).toBe("DEX-5G");
  });

  it("the latest of a PC are sentences", () => {
    const at = { id: "1", at: "2026-12-22T07:58:05Z" };
    expect(recentWords({ ...at, kind: "print", document: "Label.docx" })).toBe("Printed Label.docx");
    expect(recentWords({ ...at, kind: "print", document: null })).toBe("Printed a document without a name");
    expect(recentWords({ ...at, kind: "usb", device: "Stick", event: "removed" })).toBe("USB Stick removed");
    expect(recentWords({ ...at, kind: "sign_ins", attempts: 1 })).toBe("1 failed Windows sign-in");
  });

  it("an address with a tab that isn't one opens the first", () => {
    expect([tabOf("scans"), tabOf("keys"), tabOf(["scans", "usb"])]).toEqual(["scans", "usb", "usb"]);
  });
});

describe("about where a PC is", () => {
  afterEach(() => vi.unstubAllEnvs());
  const from = (city: string | null, region = "MH", country = "IN") => {
    const sent = new Headers({ "x-vercel-ip-country-region": region, "x-vercel-ip-country": country });
    if (city) sent.set("x-vercel-ip-city", city);
    return placeIn(sent);
  };

  it("is the town and its state, or its country abroad", () => {
    vi.stubEnv("VERCEL", "1");
    expect(from("Thane")).toBe("Thane, Maharashtra");
    expect(from("Navi%20Mumbai")).toBe("Navi Mumbai, Maharashtra");
    expect(from("Dubai", "DU", "AE")).toBe("Dubai, United Arab Emirates");
    expect(from("Delhi", "DL")).toBe("Delhi");
    expect(from("Kochi", "??")).toBe("Kochi");
    expect(from("Somewhere", "1", "x")).toBe("Somewhere");
  });

  it("isn't known without a town, with one that can't be read, or from a header that anyone could have sent", () => {
    expect(from("Thane")).toBeNull();
    vi.stubEnv("VERCEL", "1");
    expect(from(null)).toBeNull();
    expect(from("%E0%A4%A")).toBeNull();
  });
});
