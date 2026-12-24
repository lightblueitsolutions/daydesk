import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installerLink, newestProgram, programFile, storeNewestProgram } from "@/lib/program";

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
  rolledOut = null;
  isLocked = false;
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
    if (method === "DELETE" && isLocked) return new Response(null, { status: 503 });
    if (method === "DELETE") return new Response(null, { status: files.delete(pathname) ? 204 : 404 });
    if (method === "POST" && searchParams.has("uploads")) return new Response("<UploadId>one</UploadId>");
    if (method === "POST") return new Response("<CompleteMultipartUploadResult/>");
    if (method === "PUT") {
      files.set(pathname, Buffer.from(how.body as Uint8Array));
      return new Response(null, { headers: { etag: "a piece" } });
    }
    const file = files.get(pathname);
    return new Response(file && method === "GET" ? new Uint8Array(file) : null, {
      status: file ? 200 : 404,
      headers: file && { "content-length": String(file.length) },
    });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const at = (minute: number) => new Date(Date.UTC(2027, 0, 4, 5, minute));
let rolledOut: string | null = null;
let isLocked = false;
const inUse = async () => rolledOut;
const programs = () => [...files.keys()].filter((path) => path.endsWith(".exe")).sort();

describe("the Windows program in the file store", () => {
  it("is offered once the store has it", async () => {
    expect(await newestProgram()).toBeUndefined();
    await storeNewestProgram(inUse, at(5));
    expect(await newestProgram()).toEqual({ version: "0.1.2", bytes: newest.bytes });
    expect(files.get("/files/programs/0.1.2.exe")!.toString()).toBe("program 0.1.2");
  });

  it("asks for a newer one every 10 minutes, and fetches only what is new", async () => {
    await storeNewestProgram(inUse, at(5));
    release("0.1.3");
    asked = [];
    await storeNewestProgram(inUse, at(4));
    expect(asked.filter((line) => !line.includes("/files/"))).toEqual([]);
    await storeNewestProgram(inUse, at(10));
    expect((await newestProgram())?.version).toBe("0.1.3");
    asked = [];
    await storeNewestProgram(inUse, at(20));
    expect(asked).toEqual(["GET /files/programs/newest.json", "GET /latest/download/program.json"]);
  });

  it("keeps the one before, which someone may be downloading, and no older one", async () => {
    for (const [version, minute] of [
      ["0.1.2", 0],
      ["0.1.3", 10],
      ["0.1.4", 20],
    ] as const) {
      release(version);
      await storeNewestProgram(inUse, at(minute));
    }
    expect(programs()).toEqual(["/files/programs/0.1.3.exe", "/files/programs/0.1.4.exe"]);
  });

  it("keeps the one that devices may still be getting as an update, for as long as they may", async () => {
    const comes = async (version: string, minute: number) => {
      release(version);
      await storeNewestProgram(inUse, at(minute));
    };
    await comes("0.1.2", 0);
    rolledOut = "0.1.2";
    for (const [version, minute] of [
      ["0.1.3", 10],
      ["0.1.4", 20],
      ["0.1.5", 30],
    ] as const)
      await comes(version, minute);
    expect(programs()).toEqual(["0.1.2", "0.1.4", "0.1.5"].map((version) => `/files/programs/${version}.exe`));
    expect(await programFile("0.1.2")).toMatchObject({ bytes: "program 0.1.2".length });
    rolledOut = "0.1.5";
    await comes("0.1.6", 40);
    expect(programs()).toEqual(["0.1.5", "0.1.6"].map((version) => `/files/programs/${version}.exe`));
  });

  it("deletes one that couldn't be deleted when the next version comes", async () => {
    for (const [version, minute] of [
      ["0.1.2", 0],
      ["0.1.3", 10],
    ] as const) {
      release(version);
      await storeNewestProgram(inUse, at(minute));
    }
    isLocked = true;
    release("0.1.4");
    await expect(storeNewestProgram(inUse, at(20))).rejects.toThrow("503");
    expect((await newestProgram())?.version).toBe("0.1.4");
    isLocked = false;
    release("0.1.5");
    await storeNewestProgram(inUse, at(30));
    expect(programs()).toEqual(["/files/programs/0.1.4.exe", "/files/programs/0.1.5.exe"]);
  });

  it("gives a link to a version only while its file is there", async () => {
    await storeNewestProgram(inUse, at(0));
    const found = await programFile("0.1.2");
    expect(new URL(found!.file).pathname).toBe("/files/programs/0.1.2.exe");
    expect(await programFile("0.1.1")).toBeUndefined();
    await expect(programFile("../newest")).rejects.toThrow("version");
  });

  it("goes back to the one before when a release was taken back", async () => {
    for (const [version, minute] of [
      ["0.1.2", 0],
      ["0.1.3", 10],
      ["0.1.2", 20],
    ] as const) {
      release(version);
      await storeNewestProgram(inUse, at(minute));
    }
    expect((await newestProgram())?.version).toBe("0.1.2");
    expect(programs()).toContain("/files/programs/0.1.2.exe");
  });

  it("is copied by one tick at a time, and tried again after 5 minutes", async () => {
    const whole = inside;
    inside = Buffer.from("cut off");
    await expect(storeNewestProgram(inUse, at(1))).rejects.toThrow("0.1.2");
    inside = whole;
    await storeNewestProgram(inUse, at(5));
    expect(await newestProgram()).toBeUndefined();
    await storeNewestProgram(inUse, at(6));
    expect((await newestProgram())?.version).toBe("0.1.2");
  });

  it("never offers a file that isn't the one that was released", async () => {
    await storeNewestProgram(inUse, at(0));
    release("0.1.3");
    inside = Buffer.from("something else");
    await expect(storeNewestProgram(inUse, at(10))).rejects.toThrow("0.1.3");
    expect((await newestProgram())?.version).toBe("0.1.2");
  });

  it("is offered nowhere without the store's keys, as on a preview, and the scheduler says so", async () => {
    vi.stubEnv("CLOUDFLARE_R2_ACCESS_KEY_ID", undefined);
    await expect(storeNewestProgram(inUse, at(0))).rejects.toThrow("isn't set up");
    expect(await newestProgram()).toBeUndefined();
    expect(asked).toEqual([]);
  });

  it("is saved under the name that lets a device join", () => {
    const link = new URL(installerLink("0.1.2", "abc"));
    expect(link.pathname).toBe("/files/programs/0.1.2.exe");
    expect(link.searchParams.get("response-content-disposition")).toContain("DayDeskSetup-abc.exe");
  });
});
