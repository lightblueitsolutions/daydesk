import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scanFile } from "../../scripts/check-secrets.ts";

// Every sample is joined at run time, so this file never holds a key-shaped value.
const random = "q7Rk2mZx9LpT4vWc8NbY1sDf6GhJ3aEuQ0iO5";
const hex = "9f3c17ab52de0846".repeat(4);
const samples: [string, string][] = [
  ["Supabase master key", `const k = "sb_${"secret"}_${random}";`],
  ["Supabase access token", `sbp_${"0a1b2c3d4e".repeat(4)}`],
  ["Sentry token", `sntr${"ys"}_${random}${random}`],
  ["GitHub token", `gh${"p"}_${random.slice(0, 36)}`],
  ["AWS-style key", `AK${"IA"}IOSFODNN7ABCDEFG`],
  ["private key block", `-----BEGIN ${"PRIVATE KEY"}-----`],
  ["database address with a password", `postgres${"ql"}://postgres:${random}@db.example.com:5432/postgres`],
  ["named key", `CRON_${"SECRET"}=${random}`],
  ["named key in code", `process.env.TOTP_${"ENCRYPTION_KEY"} = "${random}";`],
  ["Zoho key", `Authorization: Zoho-${"enczapikey"} ${random}`],
  ["Supabase hook key", `SEND_EMAIL_HOOK_${"SECRET"}=v1,wh${"sec"}_${random}`],
  ["hook key on its own", `const hook = "v1,wh${"sec"}_${random}";`],
  ["hex value called a secret", `const cronSecret = "${hex}";`],
  ["hex value under a key name", `secretAccessKey: "${hex}"`],
  ["value after ??", `const key = process.env.CRON_${"SECRET"} ?? "${hex}";`],
  ["value in a table", `| CRON_${"SECRET"} | ${hex} |`],
  ["value in backticks", `CRON_${"SECRET"}: \`${hex}\``],
  ["value in a request", `curl -H "Authorization: Bearer ${hex}"`],
  ["unquoted value in a settings file", `api_token: ${random}`],
  ["named password with symbols", `POSTGRES_${"PASSWORD"}="Kj8!x@Qz#4pL$9"`],
  ["long random value called a token", `const apiToken = "${random}${random}";`],
];

describe("scanFile", () => {
  it.each(samples)("finds a %s", (_name, line) => {
    const found = scanFile("src/x.ts", `first line\n${line}\n`);
    expect(found.length).toBeGreaterThan(0);
    expect(found[0]).toMatchObject({ path: "src/x.ts", line: 2 });
    expect(JSON.stringify(found)).not.toMatch(new RegExp(`${random}|${hex}`));
  });

  it("finds a signed token but not the public one of the local test database", () => {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const token = (payload: object) => `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.${random}`;
    expect(scanFile("a.ts", token({ role: "service_role", ref: "abc" }))).toHaveLength(1);
    expect(scanFile("a.ts", token({ role: "anon", iss: "supabase-demo" }))).toHaveLength(0);
  });

  it.each([".env", ".env.local", "prod.env", ".dev.vars", "certs/sign.pfx", "a/b.pem"])(
    "refuses the file %s",
    (name) => {
      expect(scanFile(name, "anything")).toHaveLength(1);
    },
  );

  it.each([
    "const key = process.env.CRON_SECRET;",
    "CRON_SECRET: ${{ secrets.CRON_SECRET }}",
    "env: { CRON_SECRET: standInCronSecret },",
    "| `SUPABASE_SECRET_KEY` | The master key |",
    "| `CRON_SECRET` | Lets only the scheduler start jobs. Format: 32 random bytes, hex | Vercel |",
    "Authorization: `Bearer ${process.env.CRON_SECRET}`",
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    'const tokenLabel = "Paste the enrolment code from the installer page here";',
  ])("leaves %s alone", (line) => {
    expect(scanFile("src/x.ts", line)).toEqual([]);
  });
});

describe("the command", () => {
  let dir: string;
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir });
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [path.resolve("scripts/check-secrets.ts"), ...args], { cwd: dir, encoding: "utf8" });

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "secret-check-"));
    git("init", "-q", "-b", "main");
    writeFileSync(path.join(dir, "ok.txt"), "nothing here\n");
    git("add", ".");
    git("commit", "-qm", "one");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("passes a clean repository", () => {
    expect(run().status).toBe(0);
  });

  it("fails and names the file, without printing the value", () => {
    writeFileSync(path.join(dir, "settings.ts"), `export const k = "sb_${"secret"}_${random}";\n`);
    git("add", ".");
    const result = run();
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain("settings.ts:1");
    expect(result.stdout + result.stderr).not.toContain(random);
  });

  it("finds a key that an earlier commit added and a later one removed", () => {
    writeFileSync(path.join(dir, "gone.ts"), `export const k = "sb_${"secret"}_${random}";\n`);
    git("add", ".");
    git("commit", "-qm", "two");
    git("rm", "-q", "gone.ts");
    git("commit", "-qm", "three");
    expect(run().status).toBe(0);
    const result = run("HEAD~2");
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain("gone.ts");
  });

  it("checks the whole history when the commit to start from is gone", () => {
    writeFileSync(path.join(dir, "gone.ts"), `export const k = "sb_${"secret"}_${random}";\n`);
    git("add", ".");
    git("commit", "-qm", "two");
    git("rm", "-q", "gone.ts");
    git("commit", "-qm", "three");
    for (const missing of ["1234567".padEnd(40, "0"), "0".repeat(40)]) {
      const result = run(missing);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("gone.ts:1");
    }
  });

  const key = `CRON_${"SECRET"}=${random}\n`;

  it("reads text saved the Windows way, and text named as a picture", () => {
    writeFileSync(path.join(dir, "keys.txt"), Buffer.from(`\ufeff${key}`, "utf16le"));
    writeFileSync(path.join(dir, "logo.png"), key);
    git("add", ".");
    const { stderr } = run();
    expect(stderr).toContain("keys.txt:1");
    expect(stderr).toContain("logo.png:1");
  });

  it("finds a key in a link that became a file, and in a commit message", () => {
    symlinkSync("ok.txt", path.join(dir, "link"));
    git("add", ".");
    git("commit", "-qm", "two");
    rmSync(path.join(dir, "link"));
    writeFileSync(path.join(dir, "link"), key);
    git("add", ".");
    git("commit", "-qm", "three");
    git("rm", "-q", "link");
    git("commit", "-qm", `four ${key}`);
    const { stderr } = run("HEAD~2");
    expect(stderr).toMatch(/^link:1/m);
    expect(stderr).toMatch(/^the message of commit/m);
  });
});
