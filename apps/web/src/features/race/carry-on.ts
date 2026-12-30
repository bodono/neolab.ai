import { useCallback, useState } from "react";

const STORAGE_KEY = "neolab.ai.carry-on.v1";

function stored(): boolean {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) === "yes";
  } catch {
    // A browser that keeps nothing starts every visit with a clock that waits.
    return false;
  }
}

/**
 * Whether the clock goes on by itself once a window is closed. It is a habit of the
 * player and not part of a game, so the browser remembers it for every lab.
 */
export function useCarryOn(): readonly [boolean, (carryOn: boolean) => void] {
  const [carryOn, setCarryOn] = useState(stored);
  const change = useCallback((next: boolean): void => {
    setCarryOn(next);
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, next ? "yes" : "no");
    } catch {
      // It still holds until the page is closed.
    }
  }, []);
  return [carryOn, change];
}
