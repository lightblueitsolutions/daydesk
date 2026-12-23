import { defineConfig } from "@playwright/test";
import config from "./playwright.config";

/** One page after another on a machine of its own, so that nothing else slows it down. */
export default defineConfig({ ...config, testDir: "tests/speed", workers: 1, fullyParallel: false });
