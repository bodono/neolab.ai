import { act, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import { TypedOrder, typedOrderMatches } from "./typed-order.tsx";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const PHRASE = "DEPLOY Aquarius-9";

describe("an order that has to be typed", () => {
  let root: Root;
  const onSubmit = vi.fn();

  function Harness(): ReactElement {
    const [typed, setTyped] = useState("");
    return (
      <TypedOrder phrase={PHRASE} value={typed} onChange={setTyped} onSubmit={onSubmit}>
        Type {PHRASE} to transmit
      </TypedOrder>
    );
  }

  beforeEach(() => {
    onSubmit.mockClear();
    document.body.innerHTML = "<div id='mount'></div>";
    root = createRoot(document.querySelector("#mount")!);
    act(() => root.render(<Harness />));
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });

  const input = () => document.querySelector<HTMLInputElement>("input")!;
  const hint = () => document.querySelector(".typed-order-hint")!.textContent;
  const type = async (text: string) => {
    await act(async () => {
      await userEvent.fill(input(), text);
    });
  };
  const press = async (key: string) => {
    await act(async () => {
      await userEvent.type(input(), key);
    });
  };

  it("forgives capitals and stray spaces, and nothing else", () => {
    for (const typed of [PHRASE, "deploy aquarius-9", "  Deploy   AQUARIUS-9 "]) {
      expect(typedOrderMatches(typed, PHRASE), typed).toBe(true);
    }
    for (const typed of ["", "deploy", "DEPLOY Aquarius-8", "DEPLOYAquarius-9"]) {
      expect(typedOrderMatches(typed, PHRASE), typed).toBe(false);
    }
  });

  it("sends the order with Enter once it matches", async () => {
    await type("deploy aquarius-9");
    expect(hint()).toBe("");
    expect(input().getAttribute("aria-invalid")).toBe("false");
    await press("{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("says what is wrong as soon as the typing goes astray", async () => {
    await type("deploy aq");
    expect(hint()).toBe("");
    await type("deploy max");
    expect(hint()).toBe(`That doesn't match. Type ${PHRASE}. Capitals don't matter.`);
    expect(input().getAttribute("aria-invalid")).toBe("true");
    await type("deploy a");
    expect(hint()).toBe("");
  });

  it("explains itself when half an order is sent, instead of doing nothing", async () => {
    await type("deploy");
    await press("{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(hint()).toContain("That doesn't match.");
  });
});
