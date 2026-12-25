import type { ComponentProps } from "react";

/** What the pages use of Next.js. Each link opens its page anew. */
export default function Link({ href, ...rest }: ComponentProps<"a">) {
  return <a href={href} {...rest} />;
}

export const useRouter = () => ({
  push: (address: string) => location.assign(address),
  replace: (address: string) => location.replace(address),
  refresh: () => location.reload(),
});
export const usePathname = () => location.pathname;
export const useSearchParams = () => new URLSearchParams(location.search);
export const unstable_rethrow = () => {};
