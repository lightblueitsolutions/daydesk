import "server-only";
import { storeOrigin } from "./address";
import { signedLink } from "./sign";

/** How long a link opens its file (04-architecture.md section 5.4). */
const LINK_SECONDS = 5 * 60;

type Keys = { key: string; secret: string };

function place() {
  const origin = storeOrigin();
  const bucket = process.env.CLOUDFLARE_R2_BUCKET;
  return origin && bucket ? `${origin}/${bucket}` : undefined;
}
const pair = (key: string | undefined, secret: string | undefined) => (key && secret ? { key, secret } : undefined);
/** Reads and adds files. It can't delete one. */
const everydayKeys = () => pair(process.env.CLOUDFLARE_R2_ACCESS_KEY_ID, process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY);
/** The only keys that can delete. For the clean-up steps alone. */
const cleanUpKeys = () =>
  pair(process.env.CLOUDFLARE_R2_CLEANUP_ACCESS_KEY_ID, process.env.CLOUDFLARE_R2_CLEANUP_SECRET_ACCESS_KEY);

/** False on previews, which have no keys. */
export const fileStoreIsSetUp = () => Boolean(place() && everydayKeys());
export const cleanUpIsSetUp = () => Boolean(place() && cleanUpKeys());

type Method = Parameters<typeof signedLink>[0]["method"];
type More = Pick<Parameters<typeof signedLink>[0], "headers" | "query">;

function linkTo(path: string, method: Method, keys: Keys | undefined, more?: More) {
  const store = place();
  if (!store || !keys) throw new Error("The file store isn't set up");
  return signedLink({ ...keys, ...more, method, address: `${store}/${path}`, region: "auto", seconds: LINK_SECONDS });
}

/**
 * Opens one file, or saves it under a name. Anyone who has the link can use it until it ends, so give it only after the
 * database said yes.
 */
export const viewLink = (path: string, saveAs?: string) =>
  linkTo(path, "GET", everydayKeys(), {
    query: saveAs
      ? { "response-content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(saveAs)}` }
      : undefined,
  });

/** Puts one file in its place. It works only for a file of exactly this kind and size. */
export const uploadLink = (path: string, type: string, bytes: number) =>
  linkTo(path, "PUT", everydayKeys(), { headers: { "content-type": type, "content-length": String(bytes) } });

async function ask(link: string, how: RequestInit, seconds = 20) {
  const answer = await fetch(link, { ...how, cache: "no-store", signal: AbortSignal.timeout(seconds * 1000) });
  // Never with the address: whoever reads the error could open the file.
  if (!answer.ok && answer.status !== 404) throw new Error(`The file store answered ${answer.status}`);
  return answer;
}

/** How big the file is that arrived, in bytes. Nothing when there is none. */
export async function fileSize(path: string) {
  const answer = await ask(linkTo(path, "HEAD", everydayKeys()), { method: "HEAD" });
  return answer.ok ? Number(answer.headers.get("content-length")) : undefined;
}

export async function readFile(path: string) {
  const answer = await ask(viewLink(path), { method: "GET" });
  if (!answer.ok) throw new Error("The file store has no such file");
  return Buffer.from(await answer.arrayBuffer());
}

export async function saveFile(path: string, type: string, file: Buffer<ArrayBuffer>) {
  // A second more for each megabyte.
  const answer = await ask(
    uploadLink(path, type, file.length),
    { method: "PUT", body: file, headers: { "Content-Type": type } },
    20 + Math.ceil(file.length / 1_000_000),
  );
  if (!answer.ok) throw new Error("The file store has no such place");
}

/** A file that is gone already counts as deleted. */
export async function deleteFile(path: string) {
  await ask(linkTo(path, "DELETE", cleanUpKeys()), { method: "DELETE" });
}
