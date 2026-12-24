import { randomUUID } from "node:crypto";
import * as current from "@modelcontextprotocol/client";
import { Client as OldClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport as OldTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, type Page } from "@playwright/test";
import { sitePort } from "./stand-ins";

export const site = `http://127.0.0.1:${sitePort}`;
export const link = `${site}/connect-ai`;
export const back = "https://ai.example/back";

/** What an app keeps between two starts, as an app on a person's computer does. */
function memory(name: string) {
  const kept = { state: randomUUID() } as {
    state: string;
    went?: URL;
    app?: Record<string, unknown>;
    keys?: { access_token: string; refresh_token?: string; token_type: string };
    proof?: string;
  };
  return {
    kept,
    redirectUrl: back,
    clientMetadata: {
      client_name: name,
      redirect_uris: [back],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    state: () => kept.state,
    clientInformation: () => kept.app as never,
    saveClientInformation: (app: object) => void (kept.app = { ...app }),
    tokens: () => kept.keys as never,
    saveTokens: (keys: object) => void (kept.keys = keys as never),
    redirectToAuthorization: (to: URL) => void (kept.went = to),
    saveCodeVerifier: (proof: string) => void (kept.proof = proof),
    codeVerifier: () => kept.proof!,
  };
}

type Said = { content: { type: string; text?: string }[]; isError?: boolean };

/**
 * An AI app with the parts that real ones are made of: those of 2025, and those of July 2026. Everything about the
 * sign-in is their own work.
 */
export function aiApp(kind: "old" | "current", name = "Claude") {
  const own = memory(name);
  const start = () => {
    const about = { name, version: "1" };
    if (kind === "old") {
      const client = new OldClient(about);
      const line = new OldTransport(new URL(link), { authProvider: own as never });
      return { client, line, connect: () => client.connect(line) };
    }
    const client = new current.Client(about, { versionNegotiation: { mode: "auto" } });
    const line = new current.StreamableHTTPClientTransport(new URL(link), { authProvider: own as never });
    return { client, line, connect: () => client.connect(line) };
  };
  return {
    kept: own.kept,
    /** Asks to connect. The answer is the address that the person has to open. */
    async ask() {
      const { connect } = start();
      await expect(connect()).rejects.toThrow();
      return own.kept.went!.href;
    },
    /** What the person's browser brought back. */
    async take(address: string) {
      const brought = new URL(address).searchParams;
      expect(brought.get("state")).toBe(own.kept.state);
      const { line } = start();
      if (kind === "old") await line.finishAuth(brought.get("code")!);
      else await (line as current.StreamableHTTPClientTransport).finishAuth(brought);
    },
    async tools() {
      const { client, connect } = start();
      await connect();
      return (await client.listTools()).tools;
    },
    async use(tool: string, asked: Record<string, unknown> = {}) {
      const { client, connect } = start();
      await connect();
      const { content, isError } = (await client.callTool({ name: tool, arguments: asked })) as Said;
      const text = content[0]!.text!;
      return isError ? { refused: text } : (JSON.parse(text) as Record<string, unknown>);
    },
  };
}
export type AiApp = ReturnType<typeof aiApp>;

/** The app's own page on the internet, where the browser goes after Allow or Cancel. */
export const openBack = (page: Page) =>
  page.context().route(`${back}*`, (route) => route.fulfill({ contentType: "text/html", body: "Back in the app" }));

/** From the app's question to its keys, with the person at the browser. */
export async function connectApp(app: AiApp, page: Page) {
  await openBack(page);
  await page.goto(await app.ask());
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await page.waitForURL(`${back}*`);
  await app.take(page.url());
}
