/** Runs before the first paint, so a dark view never flashes light. */
export const chooseTheme = `document.documentElement.dataset.theme = /(?:^|; )theme=(light|dark)/.exec(document.cookie)?.[1] ??
  (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")`;

export function FirstTheme() {
  return <script dangerouslySetInnerHTML={{ __html: chooseTheme }} />;
}
