import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { iconPaths } from "../../src/ui/icon-paths";

const read = (path: string) => readFileSync(path, "utf8");

test.each([
  ["tokens.css", "tokens.css"],
  ["console.css", "console.css"],
  ["app.css", "additions.css"],
  ["menu.css", "menu.css"],
  ["profiles.css", "profiles.css"],
])("the prototype's %s is copied unchanged", (from, to) => {
  expect(read(`src/styles/${to}`)).toBe(read(`prototype/src/${from}`));
});

test("the icons are the prototype's icons", () => {
  const ICONS = new Function(`${read("prototype/src/icons.js")}; return ICONS;`)();
  expect(iconPaths).toEqual(ICONS);
});

test("no colour is written anywhere else", () => {
  const copied = ["tokens", "console", "additions", "menu", "profiles"].map((name) => `src/styles/${name}.css`);
  // The logo's own colours, drawn by the prototype.
  const logo = ["src/ui/logo.tsx", "src/app/icon.svg"];
  // The admin console has none of the product's look (04-architecture.md section 7): black on white, grey lines, and red
  // for what is wrong or ends soon.
  const plain = "src/modules/console/page.ts";
  // A PDF knows no variables, so its writer names four of the light view's colours.
  const paper = "src/lib/files/pdf.ts";
  const known = [...copied, ...logo, plain, paper];
  const files = globSync("src/**/*.{css,ts,tsx,svg}").filter((file) => !known.includes(file));
  expect(files.length).toBeGreaterThan(10);
  const colour =
    /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\(|:\s*(?:white|black|red|green|blue|grey|gray)\b/gi;
  const found = files.flatMap((file) => (read(file).match(colour) ?? []).map((match) => `${file}: ${match}`));
  expect(found).toEqual([]);
  expect([...new Set(read(plain).match(colour))].sort()).toEqual(["#000", "#767676", "#b00000", "#fff"]);
  const onPaper = read(paper).match(colour)!;
  expect(onPaper).toHaveLength(4);
  for (const one of onPaper) expect(read("prototype/src/tokens.css")).toContain(one);
});

test("the logo is the prototype's logo", () => {
  const drawn = read("prototype/src/core.js").match(/const BRAND = `<svg[^>]*>(.*?)<\/svg>`/)?.[1];
  const shapes = (svg: string) =>
    [...svg.matchAll(/(?:fill|d|x|y|width|height|rx)="([^"]+)"/g)].map((match) => match[1]);
  expect(shapes(read("src/ui/logo.tsx").match(/<rect[\s\S]*<\/svg>/)![0])).toEqual(shapes(drawn!));
});

test("fonts are served by DayDesk under the names the design system uses", () => {
  const fonts = read("src/styles/fonts.css");
  for (const name of ["Source Sans 3", "Source Code Pro"]) {
    expect(fonts).toContain(`font-family: "${name}";`);
    expect(read("src/styles/tokens.css")).toContain(`"${name}"`);
  }
  const everything = globSync("src/**/*.{css,ts,tsx}")
    .filter((file) => file !== "src/styles/tokens.css")
    .map(read)
    .join();
  expect(everything).not.toMatch(/fonts\.(?:googleapis|gstatic)/);
});
