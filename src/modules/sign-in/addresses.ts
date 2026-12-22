export type Site = "monitor" | "work";

/** Every page behind the sign-in. A test compares this list with the pages themselves. */
export const appPages = ["/me-profile", "/set-security", "/set-handover"] as const;

/** Says how the sign-in went, until the next page has shown it. */
export const arrivedCookie = "arrived";

/** Where a person lands. */
export const firstPage = "/me-profile";

export const isAppPage = (path: string) => appPages.some((page) => path === page || path.startsWith(`${page}/`));

/** The page a person wanted before they were asked to sign in. Anything that isn't one of ours becomes the first page. */
export function safeNext(asked: string | null | undefined) {
  if (!asked || !/^\/[\w-]/.test(asked)) return "/";
  return isAppPage(asked.split(/[?#]/)[0]!) ? asked : "/";
}

/** Where a sign-in leads. */
export const landing = (next: string | null | undefined) => {
  const page = safeNext(next);
  return page === "/" ? firstPage : page;
};

/** Monitor and Work have their own addresses on the live site only. Everywhere else they share one. */
export const siteAddress = (site: Site, host: string) =>
  /(^|\.)daydesk\.in$/.test(host) ? `https://${site}.daydesk.in` : "";

export function signInPage(from: { next?: string; say?: "ended" | "password-changed" }) {
  const next = safeNext(from.next);
  const details = new URLSearchParams({ ...(from.say && { say: from.say }), ...(next !== "/" && { next }) });
  return details.size ? `/sign-in?${details}` : "/sign-in";
}

/** The pages that a person may still owe after their password, in the order they come. */
export const steps = { newPassword: "/change-password", code: "/two-factor", setUp: "/two-factor/set-up" } as const;
export const isStep = (path: string) => Object.values<string>(steps).includes(path);

/** One of those pages, or a page that asks for a fresh code first. It remembers where the person was going. */
export function stepPage(step: string, going: { next?: string; site?: string; by?: string; then?: string } = {}) {
  const next = safeNext(going.next);
  const details = new URLSearchParams({
    ...(going.by && { by: going.by }),
    ...(going.then === "set-up" && { then: going.then }),
    ...(going.site === "work" && { site: going.site }),
    ...(next !== "/" && { next }),
  });
  return details.size ? `${step}?${details}` : step;
}

export const forgetArrival = () => {
  const everywhere = siteAddress("work", location.hostname) && "; Domain=daydesk.in";
  document.cookie = `${arrivedCookie}=; Path=/; Max-Age=0${everywhere}`;
};
