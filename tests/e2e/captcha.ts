import type { Page } from "@playwright/test";

/**
 * What Cloudflare's box does on a page:
 * - `passes`: it finds out by itself that a person is there, and nothing shows.
 * - `asks`: it shows a question first.
 * - `wrong-key`: Cloudflare doesn't know the site key.
 * - `blocked`: Cloudflare's script can't be loaded, as behind some companies' firewalls.
 * - `silent`: the script neither comes nor fails.
 */
export type BoxDoes = "passes" | "asks" | "wrong-key" | "blocked" | "silent";

/** Cloudflare's script, with the parts of it that DayDesk uses. */
const script = (does: BoxDoes) => `(() => {
  const boxes = new Map();
  const token = () => "passed-" + crypto.randomUUID();
  const run = (id) => {
    const { box, options } = boxes.get(id);
    box.replaceChildren();
    window.captchaRuns = (window.captchaRuns ?? 0) + 1;
    const give = () => {
      const passed = token();
      if (!boxes.has(id)) return;
      if (options["response-field"] !== false) {
        const field = document.createElement("input");
        Object.assign(field, { type: "hidden", name: "cf-turnstile-response", value: passed });
        box.append(field);
      }
      options.callback?.(passed);
    };
    if (${JSON.stringify(does)} === "wrong-key") return setTimeout(() => options["error-callback"]?.("400020"), 50);
    if (${JSON.stringify(does)} === "passes") return setTimeout(give, 300);
    const question = document.createElement("button");
    Object.assign(question, { type: "button", textContent: "Verify you are human" });
    Object.assign(question.style, { width: "300px", height: "65px", color: "#000", background: "#fff" });
    question.onclick = () => { box.replaceChildren(); options["after-interactive-callback"]?.(); setTimeout(give, 500); };
    box.append(question);
    options["before-interactive-callback"]?.();
  };
  window.turnstile = {
    render(box, options) {
      if (options.appearance !== "interaction-only") throw new Error("The box would always show");
      const id = "box-" + boxes.size;
      boxes.set(id, { box, options });
      run(id);
      return id;
    },
    reset: run,
    remove: (id) => { boxes.get(id)?.box.replaceChildren(); boxes.delete(id); },
  };
  if (!document.currentScript.src.includes("render=explicit"))
    for (const box of document.querySelectorAll(".cf-turnstile")) window.turnstile.render(box, { ...box.dataset });
})();`;

/** Puts the stand-in in the place of Cloudflare's script. Calling it again changes what the next page gets. */
export async function cloudflareBox(page: Page, does: BoxDoes) {
  const address = "https://challenges.cloudflare.com/**";
  await page.unroute(address);
  await page.route(address, (route) => {
    if (does === "blocked") return route.abort();
    if (does !== "silent") return route.fulfill({ contentType: "text/javascript", body: script(does) });
  });
}
