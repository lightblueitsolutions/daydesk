export type Site = "monitor" | "work";

/** Every page behind the sign-in. A test compares this list with the pages themselves. */
export const appPages = ["/me-profile"] as const;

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

export const forgetArrival = () => {
  const everywhere = siteAddress("work", location.hostname) && "; Domain=daydesk.in";
  document.cookie = `${arrivedCookie}=; Path=/; Max-Age=0${everywhere}`;
};
