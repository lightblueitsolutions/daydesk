import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installerLink, newestProgram, storeNewestProgram } from "@/lib/program";

const releases = "https://releases.example";
const store = "https://store.example";
const files = new Map<string, Buffer>();
let asked: string[] = [];
let newest: { version: string; bytes: number; sha256: string };
let inside: Buffer;

/** A release as GitHub's machine makes it. */
function release(version: string, text = version) {
  inside = Buffer.from(`program ${text}`);
  newest = { version, bytes: inside.length, sha256: createHash("sha256").update(inside).digest("hex") };
}

beforeEach(() => {
  files.clear();
  asked = [];
  release("0.1.2");
  vi.stubEnv("PROGRAM_RELEASES", releases);
  vi.stubEnv("FILE_STORE_ADDRESS", store);
  vi.stubEnv("CLOUDFLARE_R2_BUCKET", "files");
  for (const name of ["ACCESS_KEY_ID", "SECRET_ACCESS_KEY", "CLEANUP_ACCESS_KEY_ID", "CLEANUP_SECRET_ACCESS_KEY"])
    vi.stubEnv(`CLOUDFLARE_R2_${name}`, "made up");
  vi.stubGlobal("fetch", async (address: string, how: RequestInit = {}) => {
    const { origin, pathname, searchParams } = new URL(address);
    const method = how.method ?? "GET";
    asked.push(`${method} ${pathname}`);
    if (origin === releases) {
      if (pathname === "/latest/download/program.json") return Response.json(newest);
      return new Response(
        pathname === `/download/windows-v${newest.version}/DayDeskDeviceManager.exe` ? new Uint8Array(inside) : null,
      );
    }
    if (method === "DELETE") return new Response(null, { status: files.delete(pathname) ? 204 : 404 });
    if (method === "POST" && searchParams.has("uploads")) return new Response("<UploadId>one</UploadId>");
    if (method === "POST") return new Response("<CompleteMultipartUploadResult/>");
    if (method === "PUT") {
      files.set(pathname, Buffer.from(how.body as Uint8Array));
      return new Response(null, { headers: { etag: "a piece" } });
    }
    const file = files.get(pathname);
    return new Response(file && method === "GET" ? new Uint8Array(file) : null, { status: file ? 200 : 404 });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const at = (minute: number) => new Date(Date.UTC(2027, 0, 4, 5, minute));
const programs = () => [...files.keys()].filter((path) => path.endsWith(".exe")).sort();

describe("the Windows program in the file store", () => {
  it("is offered once the store has it", async () => {
    expect(await newestProgram()).toBeUndefined();
    await storeNewestProgram(at(5));
    expect(await newestProgram()).toEqual({ version: "0.1.2", bytes: newest.bytes });
    expect(files.get("/files/programs/0.1.2.exe")!.toString()).toBe("program 0.1.2");
  });

  it("asks for a newer one every 10 minutes, and fetches only what is new", async () => {
    await storeNewestProgram(at(5));
    release("0.1.3");
    asked = [];
    await storeNewestProgram(at(4));
    expect(asked.filter((line) => !line.includes("/files/"))).toEqual([]);
    await storeNewestProgram(at(10));
    expect((await newestProgram())?.version).toBe("0.1.3");
    asked = [];
    await storeNewestProgram(at(20));
    expect(asked).toEqual(["GET /files/programs/newest.json", "GET /latest/download/program.json"]);
  });

  it("keeps the one before, which someone may be downloading, and no older one", async () => {
    for (const [version, minute] of [
      ["0.1.2", 0],
      ["0.1.3", 10],
      ["0.1.4", 20],
    ] as const) {
      release(version);
      await storeNewestProgram(at(minute));
    }
    expect(programs()).toEqual(["/files/programs/0.1.3.exe", "/files/programs/0.1.4.exe"]);
  });

  it("goes back to the one before when a release was taken back", async () => {
    for (const [version, minute] of [
      ["0.1.2", 0],
      ["0.1.3", 10],
      ["0.1.2", 20],
    ] as const) {
      release(version);
      await storeNewestProgram(at(minute));
    }
    expect((await newestProgram())?.version).toBe("0.1.2");
    expect(programs()).toContain("/files/programs/0.1.2.exe");
  });

  it("is copied by one tick at a time, and tried again after 5 minutes", async () => {
    const whole = inside;
    inside = Buffer.from("cut off");
    await expect(storeNewestProgram(at(1))).rejects.toThrow("0.1.2");
    inside = whole;
    await storeNewestProgram(at(5));
    expect(await newestProgram()).toBeUndefined();
    await storeNewestProgram(at(6));
    expect((await newestProgram())?.version).toBe("0.1.2");
  });

  it("never offers a file that isn't the one that was released", async () => {
    await storeNewestProgram(at(0));
    release("0.1.3");
    inside = Buffer.from("something else");
    await expect(storeNewestProgram(at(10))).rejects.toThrow("0.1.3");
    expect((await newestProgram())?.version).toBe("0.1.2");
  });

  it("is offered nowhere without the store's keys, as on a preview, and the scheduler says so", async () => {
    vi.stubEnv("CLOUDFLARE_R2_ACCESS_KEY_ID", undefined);
    await expect(storeNewestProgram(at(0))).rejects.toThrow("isn't set up");
    expect(await newestProgram()).toBeUndefined();
    expect(asked).toEqual([]);
  });

  it("is saved under the name that lets a PC join", () => {
    const link = new URL(installerLink("0.1.2", "abc"));
    expect(link.pathname).toBe("/files/programs/0.1.2.exe");
    expect(link.searchParams.get("response-content-disposition")).toContain("DayDeskSetup-abc.exe");
  });
});
