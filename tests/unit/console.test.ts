import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isConsoleHost } from "@/modules/console/host";
import { html, raw } from "@/modules/console/html";
import { proxy } from "@/proxy";

afterEach(() => vi.unstubAllEnvs());
const at = (host: string) => new Headers({ host });

describe("the console's address", () => {
  it("is the real one on the live site only, and a local one for tests", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    for (const host of [
      "product.admin.console.daydesk.in",
      "Product.Admin.Console.DayDesk.in",
      "product.admin.console.daydesk.in.:443",
    ])
      expect(isConsoleHost(at(host)), host).toBe(true);
    for (const host of ["monitor.daydesk.in", "product.admin.console.localhost", "x.product.admin.console.daydesk.in"])
      expect(isConsoleHost(at(host)), host).toBe(false);
    vi.stubEnv("VERCEL_ENV", "preview");
    for (const host of ["product.admin.console.daydesk.in", "product.admin.console.localhost"])
      expect(isConsoleHost(at(host)), host).toBe(false);
    vi.stubEnv("VERCEL_ENV", undefined);
    expect(isConsoleHost(at("product.admin.console.localhost:3100"))).toBe(true);
    expect(isConsoleHost(at("product.admin.console.daydesk.in"))).toBe(false);
  });

  it("leads every path into the console, and hides the console's own path everywhere else", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const open = (address: string) => {
      const { host } = new URL(address);
      return proxy(new NextRequest(address, { headers: { host } }));
    };
    const inside = await open("https://product.admin.console.daydesk.in/api/version?x=1");
    expect(inside.headers.get("x-middleware-rewrite")).toBe(
      "https://product.admin.console.daydesk.in/console/api/version?x=1",
    );
    for (const path of ["/console", "/console/sign-in", "/Console/customers"])
      expect((await open(`https://monitor.daydesk.in${path}`)).status, path).toBe(404);
    expect((await open("https://monitor.daydesk.in/consoles")).status).toBe(200);
  });
});

describe("the console's page writer", () => {
  it("makes everything that was typed harmless", () => {
    const typed = `"><script>alert('1')</script>&`;
    expect(String(html`<p title="${typed}">${typed}</p>`)).toBe(
      `<p title="&quot;&gt;&lt;script&gt;alert(&#39;1&#39;)&lt;/script&gt;&amp;">&quot;&gt;&lt;script&gt;alert(&#39;1&#39;)&lt;/script&gt;&amp;</p>`,
    );
  });

  it("joins lists, leaves out what isn't there, and keeps its own parts as they are", () => {
    expect(String(html`${[1, 2].map((n) => html`<b>${n}</b>`)}${null}${undefined}${false}${raw("<i>")}${0}`)).toBe(
      "<b>1</b><b>2</b><i>0",
    );
  });
});
