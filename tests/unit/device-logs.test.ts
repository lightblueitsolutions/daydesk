import { afterEach, describe, expect, it, vi } from "vitest";
import { placeIn } from "@/lib/database/visitor";
import { connectionLength, networkAddress, networkFilterOf, recentWords, tabOf } from "@/modules/device-logs/logs";

describe("the logs of a device", () => {
  it("a connection is as long as what is known of it", () => {
    const from = "2026-12-22T07:58:05Z";
    const length = (until: string | null) => connectionLength({ at: from, until });
    expect(length("2026-12-22T08:00:15Z")).toBe("2m 10s");
    expect(length("2026-12-22T10:13:05Z")).toBe("2h 15m");
    expect(length("2026-12-24T09:59:05Z")).toBe("50h 01m");
    expect(length("2026-12-22T07:58:04Z")).toBe("0m 00s");
    expect(length(null)).toBeNull();
  });

  it("the page of connections has an address for each thing that can be asked for", () => {
    const all = { show: "all", period: { key: "all", from: null, to: null } } as const;
    expect(networkAddress(all)).toBe("/mon-network");
    expect(networkAddress({ ...all, show: "drop", device: "DEV-031" }, 2)).toBe(
      "/mon-network?show=drop&device=DEV-031&page=2",
    );
    const days = { key: "custom", from: "2026-12-01", to: "2026-12-04" } as const;
    expect(networkAddress({ ...all, period: days })).toBe("/mon-network?from=2026-12-01&to=2026-12-04");
    expect([networkFilterOf("cable"), networkFilterOf("x"), networkFilterOf(undefined)]).toEqual([
      "cable",
      "all",
      "all",
    ]);
  });

  it("the latest of a device are sentences", () => {
    const at = { id: "1", at: "2026-12-22T07:58:05Z" };
    expect(recentWords({ ...at, kind: "print", document: "Label.docx" })).toBe("Printed Label.docx");
    expect(recentWords({ ...at, kind: "print", document: null })).toBe("Printed a document without a name");
    expect(recentWords({ ...at, kind: "usb", usb_device: "Stick", event: "removed" })).toBe("USB Stick removed");
    expect(recentWords({ ...at, kind: "sign_ins", attempts: 1 })).toBe("1 failed Windows sign-in");
  });

  it("an address with a tab that isn't one opens the first", () => {
    expect([tabOf("scans"), tabOf("keys"), tabOf(["scans", "usb"])]).toEqual(["scans", "usb", "usb"]);
  });
});

describe("about where a device is", () => {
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
