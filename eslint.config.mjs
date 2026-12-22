import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  ...next,
  ...typescript,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-console": "error",
    },
  },
  {
    // A test that doesn't run proves nothing. tests/live has one that runs only when asked for.
    files: ["tests/{unit,db,e2e}/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "MemberExpression[property.name=/^(skip|skipIf|runIf|only|todo|fixme|fail|fails)$/][object.name=/^(it|test|describe)$/]",
          message: "Every test runs. Fix the code instead.",
        },
        {
          selector: "MemberExpression[property.name=/^(skip|only|fixme)$/][object.property.name='describe']",
          message: "Every test runs. Fix the code instead.",
        },
      ],
    },
  },
  { files: ["scripts/**"], rules: { "no-console": "off" } },
  globalIgnores([".next/**", "prototype/**", "next-env.d.ts", "test-results/**"]),
]);
