import { configDefaults, defineConfig } from "vitest/config";

import { sharedTestConfig } from "../../vitest.shared.ts";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    // These need a real page; vitest.browser.config.ts runs them.
    exclude: [...configDefaults.exclude, "src/**/*.browser.test.{ts,tsx}"],
    ...sharedTestConfig,
  },
});
