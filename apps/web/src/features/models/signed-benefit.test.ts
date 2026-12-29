import { expect, it } from "vitest";

import { lessBy, moreBy } from "./signed-benefit.ts";

it("gives a benefit its sign, and no sign to nothing", () => {
  expect([lessBy(8), lessBy(0)]).toEqual(["−8", "0"]);
  expect([moreBy(8), moreBy(1.25, 1), moreBy(0, 1)]).toEqual(["+8", "+1.3", "0"]);
});
