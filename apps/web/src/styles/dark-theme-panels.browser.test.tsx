import { afterEach, describe, expect, it } from "vitest";

import "./game.css";

/** How bright the element's own background is, from 0 to 255; see-through counts as 0. */
function brightness(selector: string): number {
  const colour = getComputedStyle(document.querySelector(selector)!).backgroundColor;
  const canvas = document.createElement("canvas").getContext("2d")!;
  canvas.fillStyle = colour;
  canvas.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0, alpha = 0] = canvas.getImageData(0, 0, 1, 1).data;
  return (Math.max(red, green, blue) * alpha) / 255;
}

describe("panels in the dark theme", () => {
  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
    document.body.replaceChildren();
  });

  it("has no pale boxes on the launch and testing pages", () => {
    document.documentElement.setAttribute("data-theme", "dark");
    document.body.innerHTML = `
      <div class="model-dossier-columns endgame-model-evidence-profile"></div>
      <div class="model-dossier-alert"></div>
      <div class="evaluation-pacing-bill"></div>
      <button class="evaluation-pacing-option"></button>
      <button class="evaluation-pacing-option selected"></button>
      <button class="evaluation-pacing-option infeasible"></button>
      <div class="anomaly-outcome" style="--anomaly-outcome-background: #e8f7ed; --anomaly-outcome-border: #2f8f4e; --anomaly-outcome-text: #14532d"></div>
    `;
    for (const selector of [
      ".endgame-model-evidence-profile",
      ".model-dossier-alert",
      ".evaluation-pacing-bill",
      ".evaluation-pacing-option",
      ".evaluation-pacing-option.selected",
      ".evaluation-pacing-option.infeasible",
      ".anomaly-outcome",
    ]) {
      expect(brightness(selector), selector).toBeLessThan(90);
    }
  });
});
