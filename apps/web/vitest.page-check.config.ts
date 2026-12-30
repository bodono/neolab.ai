import { mergeConfig } from "vitest/config";

import browserConfig from "./vitest.browser.config.ts";

/** The page half of the checker: `pnpm check:pages`, after `pnpm check:games`. */
export default mergeConfig(
  { ...browserConfig, test: { ...browserConfig.test, include: [] } },
  {
    test: {
      include: ["src/page-check/*.page-check.ts"],
      testTimeout: 1_200_000,
      // The report says what is wrong and where, and the last page says nothing.
      browser: { screenshotFailures: false },
    },
  },
);
