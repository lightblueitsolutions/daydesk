import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const docs = new URL("../../docs/", import.meta.url);
/** The one example of how money is written (03-screens.md section 2). */
const example = "₹20,250";

it("the documents hold no amounts of money: real prices are set in the console", () => {
  const found = readdirSync(docs)
    .filter((name) => name.endsWith(".md"))
    .flatMap((name) =>
      readFileSync(new URL(name, docs), "utf8")
        .split("\n")
        .flatMap((line, index) =>
          /(₹|Rs\.?|INR|\$)\s?\d/.test(line.replaceAll(example, "")) ? [`docs/${name}:${index + 1}`] : [],
        ),
    );
  expect(found).toEqual([]);
});
