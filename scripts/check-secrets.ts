/**
 * The secret check. Fails when a key-shaped value is in the repository, or was
 * in any commit since the one named on the command line, and names the file. It never prints the value.
 *
 *   node scripts/check-secrets.ts [first commit to skip]
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export type Finding = { path: string; line: number; what: string };

const FORBIDDEN_FILES = /(^|\/)\.env(?!\.example$)[^/]*$|\.(env|pem|pfx|p12|key|jks)$|(^|\/)\.dev\.vars/i;

// 04-architecture.md section 8, plus names that connected services add.
const NAMED_KEYS = [
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_JWT_SECRET",
  "SUPABASE_ACCESS_TOKEN",
  "SUPABASE_DB_PASSWORD",
  "POSTGRES_PASSWORD",
  "CLOUDFLARE_R2_ACCESS_KEY_ID",
  "CLOUDFLARE_R2_SECRET_ACCESS_KEY",
  "CLOUDFLARE_R2_CLEANUP_ACCESS_KEY_ID",
  "CLOUDFLARE_R2_CLEANUP_SECRET_ACCESS_KEY",
  "CLOUDFLARE_TURN_TOKEN_ID",
  "CLOUDFLARE_TURN_API_TOKEN",
  "ZOHO_CPAAS_EMAIL_KEY",
  "SEND_EMAIL_HOOK_SECRET",
  "TOTP_ENCRYPTION_KEY",
  "VAPID_PRIVATE_KEY",
  "SMS_PROVIDER_API_KEY",
  "CRON_SECRET",
  "SENTRY_AUTH_TOKEN",
  "SENTRY_READ_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
];

const PATTERNS: [string, RegExp][] = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["Supabase key", /\bsb_secret_[\w-]{16,}|\bsbp_[0-9a-f]{40}\b/],
  ["Sentry token", /\bsntry[su]_[\w=+/-]{32,}/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{40,}/],
  ["cloud access key", /\bA(?:KIA|SIA)[A-Z0-9]{16}\b/],
  ["Zoho key", /zoho-(?:enczapikey|oauthtoken)\s+[\w.+/=-]{16,}/i],
  ["service key", /\b(?:sk|rk)[-_](?:live|test|ant|proj)[-_][\w-]{16,}|\bxox[abprs]-[\w-]{16,}|\bAIza[\w-]{35}\b/],
  ["database address with a password", /\bpostgres(?:ql)?:\/\/[^\s:/@]+:[^\s@/]+@(?!127\.0\.0\.1|localhost)[^\s/]+/],
  ["webhook key", /\bwhsec_[\w+/=-]{16,}/],
  ["key in a request", /\bBearer\s+(?=[\w.+/=-]*\d)[\w.+/=-]{24,}/],
  // The name, then "=", ":", "??", "||" or a table line, then a value: anything in quotes, or a bare value with a digit.
  [
    "named key",
    new RegExp(
      `\\b(?:${NAMED_KEYS.join("|")})\\b["'\`\\]]*\\s*(?:\\?\\?|\\|\\||[:=|])\\s*` +
        "(?:([\"'`])(?!\\$\\{)[^\\s\"'`]{12,}\\1|(?=[^\\s\"'`|]*\\d)(?!process\\.|\\$)[^\\s\"'`|]{12,})",
    ),
  ],
];
const SIGNED_TOKEN = /\beyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/g;
const CALLED_A_SECRET =
  /(?:secret|token|password|passwd|(?:api|private|access)_?key)\w*["'`]?\s*(?:[:=]|\?\?)\s*["'`]?(?=[\w+/=-]*\d)([\w+/=-]{32,})/gi;

/** How unpredictable a value is, in bits per character. Words score under 4. */
function unpredictability(value: string): number {
  const counts = new Map<string, number>();
  for (const letter of value) counts.set(letter, (counts.get(letter) ?? 0) + 1);
  return -[...counts.values()].reduce((sum, count) => {
    const share = count / value.length;
    return sum + share * Math.log2(share);
  }, 0);
}

/** Hex has only 16 letters to choose from, so it can never look as unpredictable as other keys. */
const looksRandom = (value: string) => unpredictability(value) > (/^[0-9a-f]+$/i.test(value) ? 3 : 4);

/** The local test database signs its public tokens as "supabase-demo". */
function isLocalTestToken(payload: string): boolean {
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString()).iss === "supabase-demo";
  } catch {
    return false;
  }
}

function scanLine(line: string): string | undefined {
  for (const [what, pattern] of PATTERNS) if (pattern.test(line)) return what;
  for (const [, payload] of line.matchAll(SIGNED_TOKEN))
    if (payload && !isLocalTestToken(payload)) return "signed token";
  for (const [, value] of line.matchAll(CALLED_A_SECRET))
    if (value && looksRandom(value)) return "random value named as a secret";
  return undefined;
}

export function scanFile(file: string, text: string): Finding[] {
  if (FORBIDDEN_FILES.test(file)) return [{ path: file, line: 0, what: "a file type that holds keys" }];
  return text.split("\n").flatMap((line, index) => {
    const what = scanLine(line);
    return what ? [{ path: file, line: index + 1, what }] : [];
  });
}

const gitBytes = (...args: string[]) => execFileSync("git", args, { maxBuffer: 1024 ** 3 });
const git = (...args: string[]) => gitBytes(...args).toString("utf8");
const list = (output: string) => output.split("\0").filter(Boolean);

/** Every file is read as text, whatever its name says. Two-byte text reads the same without its empty bytes. */
const asText = (content: Buffer) => content.toString("utf8").replaceAll("\0", "");

function scanWorkingFiles(): Finding[] {
  return list(git("ls-files", "-z")).flatMap((file) => {
    try {
      return scanFile(file, asText(readFileSync(file)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  });
}

/** A start that isn't here, such as after the history was replaced, means that everything is checked. */
const isKnown = (commit: string) => spawnSync("git", ["cat-file", "-e", `${commit}^{commit}`]).status === 0;

/** Every version of every file since `base`, and every commit's message: a public repository shows its history too. */
function scanHistory(base: string): Finding[] {
  const commits = git("rev-list", isKnown(base) ? `${base}..HEAD` : "HEAD")
    .split("\n")
    .filter(Boolean);
  return commits.flatMap((commit) => {
    const short = commit.slice(0, 7);
    const changed = ["diff-tree", "-r", "-m", "--root", "--no-commit-id", "--name-only", "--diff-filter=AMT", "-z"];
    const files = [...new Set(list(git(...changed, commit)))].flatMap((file) =>
      scanFile(file, asText(gitBytes("cat-file", "blob", `${commit}:${file}`))),
    );
    return [
      ...files.map((finding) => ({ ...finding, what: `${finding.what} (in commit ${short})` })),
      ...scanFile(`the message of commit ${short}`, git("log", "-1", "--format=%B", commit)),
    ];
  });
}

function main(base?: string) {
  const findings = [...scanWorkingFiles(), ...(base ? scanHistory(base) : [])];
  for (const { path: file, line, what } of findings) {
    console.error(`${file}:${line}  ${what}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::error file=${file},line=${line}::Secret check: ${what}`);
  }
  if (findings.length > 0) {
    console.error(
      "\nSecret check failed. Take the value out, and replace the key at its source: it counts as exposed.",
    );
    process.exitCode = 1;
  } else {
    console.log("Secret check passed.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main(process.argv[2]);
