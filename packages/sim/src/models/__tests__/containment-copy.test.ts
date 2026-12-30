import { describe, expect, it } from "vitest";

import {
  CONTAINED_HEADLINES,
  containedEmergencyCode,
  containedHeadline,
  type InfrastructureEmergencyResponse,
} from "../containment-copy.ts";

const RESPONSES = Object.keys(CONTAINED_HEADLINES) as InfrastructureEmergencyResponse[];

describe("how a stopped break-out is told", () => {
  it("finds new words each time the same answer works", () => {
    for (const response of RESPONSES) {
      const domainLog: { code: string }[] = [];
      const told = [1, 2, 3].map((visit) => {
        const headline = containedHeadline({ domainLog }, response, "Maude-9");
        domainLog.push({ code: containedEmergencyCode(`model:${visit}`, response) });
        return headline;
      });
      expect(new Set(told).size).toBe(3);
      for (const headline of told) {
        expect(headline).toContain("Maude-9");
        expect(headline.length).toBeLessThanOrEqual(180);
      }
    }
  });

  it("counts each answer by itself", () => {
    const domainLog = [{ code: containedEmergencyCode("model:1", "contained") }];
    expect(containedHeadline({ domainLog }, "ignored", "Maude-9")).toBe(
      CONTAINED_HEADLINES.ignored[0]("Maude-9"),
    );
  });

  it("says that breakers cost GPUs, every time", () => {
    for (const headline of CONTAINED_HEADLINES["rolled-back"]) {
      expect(headline("Maude-9")).toContain("about half of your GPUs");
    }
  });
});
