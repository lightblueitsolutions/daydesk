import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signedLink } from "@/lib/file-store/sign";
import { deleteFile, fileStoreIsSetUp, saveLarge, uploadLink, viewLink } from "@/lib/file-store/store";

describe("signing a link", () => {
  // Amazon's published example, in "Authenticating Requests: Using Query Parameters". Its two keys open nothing. They are
  // written in halves, so that the secret check goes on refusing anything that looks like a real one.
  const example = {
    key: ["AKIAIOSF", "ODNN7EXAMPLE"].join(""),
    secret: ["wJalrXUtnFEMI/K7MDENG", "/bPxRfiCYEXAMPLEKEY"].join(""),
    region: "us-east-1",
    now: new Date("2013-05-24T00:00:00Z"),
  };

  it("gives the signature that Amazon says it should", () => {
    const link = new URL(
      signedLink({
        ...example,
        method: "GET",
        address: "https://examplebucket.s3.amazonaws.com/test.txt",
        seconds: 86_400,
      }),
    );
    expect(link.searchParams.get("X-Amz-Signature")).toBe(
      "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  it("changes with everything that is signed", () => {
    const put = {
      ...example,
      method: "PUT" as const,
      address: "https://store.example/files/a.jpg",
      seconds: 300,
      headers: { "content-type": "image/jpeg", "content-length": "1000" },
    };
    const signature = (change: object) =>
      new URL(signedLink({ ...put, ...change })).searchParams.get("X-Amz-Signature");
    const signatures = [
      signature({}),
      signature({ method: "GET" }),
      signature({ address: "https://store.example/files/b.jpg" }),
      signature({ seconds: 301 }),
      signature({ headers: { ...put.headers, "content-length": "1001" } }),
      signature({ headers: { ...put.headers, "content-type": "text/html" } }),
      signature({ secret: "another" }),
    ];
    expect(new Set(signatures).size).toBe(signatures.length);
    expect(new URL(signedLink(put)).searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
  });
});

describe("the file store", () => {
  beforeEach(() => {
    vi.stubEnv("FILE_STORE_ADDRESS", undefined);
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "account");
    vi.stubEnv("CLOUDFLARE_R2_BUCKET", "files");
    vi.stubEnv("CLOUDFLARE_R2_ACCESS_KEY_ID", "opens");
    vi.stubEnv("CLOUDFLARE_R2_SECRET_ACCESS_KEY", "opens too");
    vi.stubEnv("CLOUDFLARE_R2_CLEANUP_ACCESS_KEY_ID", "deletes");
    vi.stubEnv("CLOUDFLARE_R2_CLEANUP_SECRET_ACCESS_KEY", "deletes too");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("gives links for 5 minutes, with the key that can't delete", () => {
    const view = new URL(viewLink("customer/device/2026-12/name.jpg"));
    expect(view.origin + view.pathname).toBe(
      "https://account.r2.cloudflarestorage.com/files/customer/device/2026-12/name.jpg",
    );
    expect(view.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(view.searchParams.get("X-Amz-Credential")).toMatch(/^opens\/\d{8}\/auto\/s3\/aws4_request$/);
    const upload = new URL(uploadLink("a.jpg", "image/jpeg", 1000));
    expect(upload.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(upload.searchParams.get("X-Amz-Credential")).toMatch(/^opens\//);
  });

  it("can save a file under its own name", () => {
    const link = new URL(viewLink("a.pdf", "Invoice 7 (copy) é.pdf"));
    expect(link.searchParams.get("response-content-disposition")).toBe(
      "attachment; filename*=UTF-8''Invoice%207%20(copy)%20%C3%A9.pdf",
    );
  });

  it("deletes with the clean-up key, and takes a file that is gone for deleted", async () => {
    const asked = vi.fn(async (_: string, __: RequestInit) => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", asked);
    await deleteFile("a.jpg");
    const [address, how] = asked.mock.calls[0]!;
    expect(how.method).toBe("DELETE");
    expect(new URL(address).searchParams.get("X-Amz-Credential")).toMatch(/^deletes\//);
    asked.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await deleteFile("a.jpg");
    asked.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(deleteFile("a.jpg")).rejects.toThrow("The file store answered 403");
  });

  describe("a file that is made while it is saved", () => {
    const MB = 1024 * 1024;
    type Sent = { method: string; query: Record<string, string>; bytes: number };
    /** Answers as the real store does. */
    function store(answers: Partial<Record<"begin" | "piece" | "end", () => Response>> = {}) {
      const sent: Sent[] = [];
      let most = 0;
      let now = 0;
      const pieces: Buffer[] = [];
      vi.stubGlobal("fetch", async (address: string, how: RequestInit) => {
        const { searchParams } = new URL(address);
        const query = Object.fromEntries([...searchParams].filter(([name]) => !name.startsWith("X-Amz")));
        const body = Buffer.from((how.body as Buffer | string | undefined) ?? "");
        sent.push({ method: how.method!, query, bytes: body.length });
        most = Math.max(most, ++now);
        await new Promise((done) => setTimeout(done, 2));
        now--;
        if ("uploads" in query)
          return (
            answers.begin?.() ??
            new Response("<InitiateMultipartUploadResult><UploadId>up-1</UploadId></InitiateMultipartUploadResult>")
          );
        if (how.method === "PUT") {
          pieces[Number(query.partNumber) - 1] = body;
          return answers.piece?.() ?? new Response(null, { headers: { etag: `"tag-${query.partNumber}"` } });
        }
        pieces.push(body);
        return answers.end?.() ?? new Response("<CompleteMultipartUploadResult/>");
      });
      return { sent, pieces, most: () => most };
    }
    async function* file(megabytes: number) {
      for (let n = 0; n < megabytes; n++) yield Buffer.alloc(MB, n);
    }

    it("goes in pieces of one size, a few at a time, in the right order", async () => {
      const { sent, pieces, most } = store();
      expect(await saveLarge("a.zip", "application/zip", file(83))).toBe(83 * MB);
      expect(sent[0]).toEqual({ method: "POST", query: { uploads: "" }, bytes: 0 });
      expect(sent.at(-1)).toMatchObject({ method: "POST", query: { uploadId: "up-1" } });
      const list = pieces.pop()!.toString();
      expect(pieces.map(({ length }) => length / MB)).toEqual([16, 16, 16, 16, 16, 3]);
      expect(pieces[1]![0]).toBe(16);
      expect(
        [...list.matchAll(/<PartNumber>(\d)<\/PartNumber><ETag>"tag-(\d)"<\/ETag>/g)].map(([, a, b]) => a! + b!),
      ).toEqual(["11", "22", "33", "44", "55", "66"]);
      expect(most()).toBe(3);
    });

    it("sends a piece again after a bad moment, and fails when that doesn't help", async () => {
      vi.useFakeTimers();
      const later = async <T>(work: Promise<T>) => {
        work.catch(() => undefined);
        await vi.advanceTimersByTimeAsync(20_000);
        return work;
      };
      let bad = 2;
      const { sent } = store({
        piece: () =>
          bad-- > 0 ? new Response(null, { status: 500 }) : new Response(null, { headers: { etag: '"t"' } }),
      });
      expect(await later(saveLarge("a.zip", "application/zip", file(1)))).toBe(MB);
      expect(sent.filter(({ method }) => method === "PUT")).toHaveLength(3);
      store({ piece: () => new Response(null, { status: 500 }) });
      await expect(later(saveLarge("a.zip", "application/zip", file(40)))).rejects.toThrow("answered 500");
    });

    it("isn't there when the store says so only in its words, or when the file breaks off", async () => {
      store({ end: () => new Response("<Error><Code>InternalError</Code></Error>") });
      await expect(saveLarge("a.zip", "application/zip", file(1))).rejects.toThrow("didn't keep");
      const { sent } = store();
      const broken = async function* () {
        yield Buffer.alloc(20 * MB);
        throw new Error("broken off");
      };
      await expect(saveLarge("a.zip", "application/zip", broken())).rejects.toThrow("broken off");
      expect(sent.filter(({ method }) => method === "POST")).toHaveLength(1);
    });
  });

  it("isn't set up without its keys, as on a preview", () => {
    expect(fileStoreIsSetUp()).toBe(true);
    vi.stubEnv("CLOUDFLARE_R2_SECRET_ACCESS_KEY", "");
    expect(fileStoreIsSetUp()).toBe(false);
    expect(() => viewLink("a.jpg")).toThrow("The file store isn't set up");
  });
});
