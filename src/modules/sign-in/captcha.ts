import * as Sentry from "@sentry/nextjs";

/** The parts of Cloudflare's script that are used here. */
type Turnstile = {
  render(box: HTMLElement, options: Record<string, unknown>): string | null | undefined;
  reset(id: string): void;
  remove(id: string): void;
};

const turnstile = () => (window as { turnstile?: Turnstile }).turnstile;

let loading: Promise<Turnstile | undefined> | undefined;

/** Loads Cloudflare's script once. After a failure the next call tries again. */
function load() {
  return (loading ??= new Promise<Turnstile | undefined>((done) => {
    const script = document.createElement("script");
    const loaded = () => {
      if (!turnstile()) {
        loading = undefined;
        script.remove();
      }
      done(turnstile());
    };
    script.onload = loaded;
    script.onerror = loaded;
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    document.head.append(script);
  }));
}

const patience = 10_000;

/**
 * Puts Cloudflare's box on the page. It takes no room until Cloudflare has something to ask, which is rare. It works
 * out by itself whether a person is there, and gives a token for that. Each token works once and for 5 minutes.
 */
export function openCaptcha(box: HTMLElement, siteKey: string) {
  let api: Turnstile | undefined;
  let id: string | null | undefined;
  let starting = false;
  let closed = false;
  let asking = false;
  /** Nothing more will come: the script is stopped, or Cloudflare doesn't know this page. */
  let hopeless = false;
  let taken = false;
  let token = "";
  let end = 0;

  const refused = (why: unknown) => {
    hopeless = true;
    // Vercel opens each release at an address of its own, which is left off Cloudflare's list on purpose.
    if (!location.hostname.endsWith(".vercel.app"))
      Sentry.captureException(new Error(`Cloudflare refuses the sign-in page's check: ${why}`));
  };

  async function start() {
    starting = true;
    hopeless = false;
    api = await load();
    starting = false;
    if (closed) return;
    try {
      id = api && render(api);
    } catch (error) {
      refused(error);
    }
    if (!id) hopeless = true;
  }

  const render = (cloudflare: Turnstile) =>
    cloudflare.render(box, {
      sitekey: siteKey,
      appearance: "interaction-only",
      size: "flexible",
      theme: document.documentElement.dataset.theme,
      "response-field": false,
      callback: (given: string) => (token = given),
      "expired-callback": () => (token = ""),
      "before-interactive-callback": () => (asking = true),
      "after-interactive-callback": () => {
        asking = false;
        // Cloudflare looks at the answer first.
        end = Date.now() + patience;
      },
      "unsupported-callback": () => (hopeless = true),
      "error-callback": (code: string) => {
        // The site key is wrong, or this address isn't on its list. Any other trouble Cloudflare tries again by itself.
        if (/^(1101|1102|400)/.test(code)) refused(code);
        return true;
      },
    });

  void start();

  /** Starts a new check after a token was used. */
  function renew() {
    if (!taken || !id || closed) return;
    taken = false;
    asking = false;
    token = "";
    api!.reset(id);
  }

  return {
    renew,
    /**
     * The token, or an empty one when none comes. While Cloudflare asks something, this waits for the person. Nothing at
     * all when the page was left meanwhile.
     */
    async take() {
      renew();
      if (!id && !starting) void start();
      end = Date.now() + patience;
      while (!token && !hopeless && !closed && (asking || Date.now() < end))
        await new Promise((done) => setTimeout(done, 50));
      if (closed) return undefined;
      const given = token;
      token = "";
      taken = true;
      return given;
    },
    close() {
      closed = true;
      if (id) api!.remove(id);
    },
  };
}
