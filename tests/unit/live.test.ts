import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { relayServers } from "@/lib/relay";
import { wakeDevices } from "@/lib/wake";
import {
  barOfTile,
  endedWords,
  nameOnTile,
  noShotWords,
  placeFrom,
  secondsWords,
  timeWords,
  wallAddress,
} from "@/modules/live/live";

const { run, report } = vi.hoisted(() => ({ run: vi.fn(), report: vi.fn() }));
vi.mock("@/lib/database/clients", () => ({ asServer: () => "server", run }));
vi.mock("@sentry/nextjs", () => ({ captureException: report }));

const send = vi.fn<typeof fetch>();
beforeEach(() => vi.stubGlobal("fetch", send));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const mock of [run, report, send]) mock.mockReset();
});

describe("the wake-up call", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://database.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public");
    vi.stubEnv("SUPABASE_SECRET_KEY", "stand-in");
  });

  it("says nothing but that the device should check in", async () => {
    run.mockResolvedValue(["channel-1", "channel-2"]);
    send.mockResolvedValue(new Response(null, { status: 202 }));
    await wakeDevices(["pc-1", "pc-2"]);
    expect(run).toHaveBeenCalledWith("server", "wake_channels", { ids: ["pc-1", "pc-2"] });
    const [address, how] = send.mock.calls[0]!;
    expect(address).toBe("https://database.test/realtime/v1/api/broadcast");
    expect(how!.headers).toMatchObject({ apikey: "public" });
    expect(JSON.parse(how!.body as string)).toEqual({
      messages: ["channel-1", "channel-2"].map((topic) => ({ topic, event: "check-in", payload: {}, private: false })),
    });
  });

  it("isn't sent when no device listens, or on a preview", async () => {
    run.mockResolvedValue([]);
    await wakeDevices(["pc-1"]);
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    run.mockResolvedValue(["channel-1"]);
    await wakeDevices(["pc-1"]);
    expect(send).not.toHaveBeenCalled();
  });

  it("never puts a channel's name in an error", async () => {
    run.mockResolvedValue(["channel-1"]);
    send.mockResolvedValue(new Response("channel-1", { status: 503 }));
    await expect(wakeDevices(["pc-1"])).rejects.toThrow(/^Realtime answered 503$/);
  });

  it("is the only thing that DayDesk sends over a public channel", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((file) => /\.tsx?$/.test(file));
    const users = files.filter((file) => /realtime|\.channel\(|broadcast/i.test(readFileSync(`src/${file}`, "utf8")));
    expect(users).toEqual(["lib/wake.ts"]);
  });
});

describe("the relay", () => {
  beforeEach(() => {
    vi.stubEnv("CLOUDFLARE_TURN_TOKEN_ID", "relay-1");
    vi.stubEnv("CLOUDFLARE_TURN_API_TOKEN", "stand-in");
  });

  it("gives a password that lasts 10 minutes, without the addresses that browsers refuse", async () => {
    send.mockResolvedValue(
      Response.json(
        {
          iceServers: [
            { urls: ["stun:relay.test:3478", "stun:relay.test:53"] },
            { urls: ["turn:relay.test:53?transport=udp", "turns:relay.test:5349"], username: "a", credential: "b" },
          ],
        },
        { status: 201 },
      ),
    );
    expect(await relayServers()).toEqual([
      { urls: ["stun:relay.test:3478"] },
      { urls: ["turns:relay.test:5349"], username: "a", credential: "b" },
    ]);
    const [address, how] = send.mock.calls[0]!;
    expect(address).toBe("https://rtc.live.cloudflare.com/v1/turn/keys/relay-1/credentials/generate-ice-servers");
    expect(how!.headers).toMatchObject({ Authorization: "Bearer stand-in" });
    expect(JSON.parse(how!.body as string)).toEqual({ ttl: 600 });
  });

  it("does without when it isn't set up, and reports a relay that fails", async () => {
    send.mockResolvedValue(new Response(null, { status: 401 }));
    expect(await relayServers()).toEqual([]);
    expect(report).toHaveBeenCalledOnce();
    vi.stubEnv("CLOUDFLARE_TURN_API_TOKEN", "");
    expect(await relayServers()).toEqual([]);
    expect(send).toHaveBeenCalledOnce();
  });
});

describe("the wall and its window", () => {
  it("names a tile after its person, or after how the device is used", () => {
    expect(nameOnTile({ who: "Divya Nair", use: "personal" })).toBe("Divya Nair");
    expect(nameOnTile({ who: null, use: "shared" })).toBe("Shared device");
    expect(nameOnTile({ who: null, use: "multi_user" })).toBe("Multi-user device");
    expect(nameOnTile({ who: null, use: null })).toBe("One-person device");
  });

  it("says what was in front, or else which device it is", () => {
    const shot = { at: "2026-12-22T06:00:00Z", small: null, blurred: false };
    const bar = (app: { name: string; title: string | null } | null) =>
      barOfTile({ number: "DEV-001", shot: { ...shot, app } });
    expect(bar({ name: "Tally Prime", title: "Day book" })).toBe("Tally Prime — Day book");
    expect(bar({ name: "Tally Prime", title: null })).toBe("Tally Prime");
    expect(bar(null)).toBe("DEV-001");
    expect(barOfTile({ number: "DEV-001", shot: null })).toBe("DEV-001");
  });

  it("says why there is no picture", () => {
    const shot = { at: "2026-12-22T06:00:00Z", small: null, blurred: false, app: null };
    expect(noShotWords({ shot, shotsOff: true }, true)).toBeUndefined();
    expect(noShotWords({ shot: null, shotsOff: false }, true)).toBe("No screenshot yet");
    expect(noShotWords({ shot: null, shotsOff: true }, true)).toBe("Screenshots are off");
    expect(noShotWords({ shot: null, shotsOff: true }, false)).toBe("Click to watch");
  });

  it("shows times as people read them", () => {
    expect([0, 59, 270, 300].map(timeWords)).toEqual(["00:00", "00:59", "04:30", "05:00"]);
    expect(secondsWords("2026-12-22T06:10:07Z", "Asia/Kolkata")).toBe("11:40:07");
  });

  it("says why a view ended, unless the viewer closed it", () => {
    expect(endedWords("time", "DEV-001")).toBe("Live view of DEV-001 ended after 5 minutes");
    expect(endedWords("viewer", "DEV-001")).toBeUndefined();
  });

  it("takes only a location's id from its address", () => {
    const id = "0b7c6f0e-7c5e-4c53-9a35-0f3b9f0a1c11";
    expect(placeFrom(id)).toBe(id);
    for (const odd of [undefined, "all", `${id}'`, [id, id]]) expect(placeFrom(odd)).toBeUndefined();
    expect(wallAddress()).toBe("/mon-live");
    expect(wallAddress(id, 2)).toBe(`/mon-live?place=${id}&page=2`);
  });
});
