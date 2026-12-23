import { createHash, createHmac } from "node:crypto";

const hashed = (text: string) => createHash("sha256").update(text).digest("hex");
const stamped = (key: string | Buffer, text: string) => createHmac("sha256", key).update(text).digest();
/** As the signing rules want it: these four marks stay, and everything else is written as %XX. */
const encoded = (text: string) =>
  encodeURIComponent(text).replace(/[!'()*]/g, (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`);

type Asked = {
  method: "GET" | "HEAD" | "PUT" | "POST" | "DELETE";
  /** The whole address of the file, without a query. */
  address: string;
  key: string;
  secret: string;
  region: string;
  seconds: number;
  /** Whoever uses the link has to send exactly these, in small letters. */
  headers?: Record<string, string>;
  /** Asks the store for something more, such as the name to save the file under. */
  query?: Record<string, string>;
  now?: Date;
};

/**
 * A link to one file for a short time, signed the way Amazon's S3 and Cloudflare's R2 both check it (AWS Signature
 * Version 4, in the query). It is worked out here, without asking the store.
 */
export function signedLink({ method, address, key, secret, region, seconds, ...asked }: Asked) {
  const { headers = {}, now = new Date() } = asked;
  const { host, pathname, origin } = new URL(address);
  const time = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = time.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;
  const sent = Object.entries({ ...headers, host }).sort(([a], [b]) => (a < b ? -1 : 1));
  const names = sent.map(([name]) => name).join(";");
  const query = Object.entries({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${key}/${scope}`,
    "X-Amz-Date": time,
    "X-Amz-Expires": String(seconds),
    "X-Amz-SignedHeaders": names,
    ...asked.query,
  })
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, value]) => `${encoded(name)}=${encoded(value)}`)
    .join("&");
  const request = [
    method,
    pathname,
    query,
    ...sent.map(([name, value]) => `${name}:${value}`),
    "",
    names,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", time, scope, hashed(request)].join("\n");
  const signingKey = ["s3", "aws4_request"].reduce(stamped, stamped(stamped(`AWS4${secret}`, day), region));
  return `${origin}${pathname}?${query}&X-Amz-Signature=${stamped(signingKey, toSign).toString("hex")}`;
}
