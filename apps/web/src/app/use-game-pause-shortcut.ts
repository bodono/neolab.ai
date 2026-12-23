import { useEffect, useRef } from "react";

const SPACE_SHORTCUT_EXCLUSION =
  "input, textarea, select, [contenteditable]:not([contenteditable='false']), [data-space-shortcut-ignore]";

/**
 * Controls that a browser presses, opens or toggles when Space is typed on them.
 * The pause button names Space as its own shortcut, so there it must still toggle.
 */
const SPACE_PRESSES =
  "button:not([aria-keyshortcuts~='Space']), summary, [role='button']";

function shouldIgnoreSpace(event: KeyboardEvent, tabbing: boolean): boolean {
  if (
    event.defaultPrevented ||
    event.repeat ||
    (event.code !== "Space" && event.key !== " ") ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  ) {
    return true;
  }

  if (document.querySelector(":is([role='dialog'], [role='alertdialog'])") !== null) {
    return true;
  }

  return (
    event.target instanceof Element &&
    (event.target.closest(SPACE_SHORTCUT_EXCLUSION) !== null ||
      (tabbing && event.target.closest(SPACE_PRESSES) !== null))
  );
}

export function useGamePauseShortcut({
  enabled,
  paused,
  onPause,
  onResume,
}: {
  readonly enabled: boolean;
  readonly paused: boolean;
  readonly onPause: () => void;
  readonly onResume: () => void;
}): void {
  // Space belongs to the focused button only while the player is moving around
  // with Tab. A clicked button keeps the focus too, and there Space must still
  // pause. `:focus-visible` cannot tell the two apart: Chrome turns it on for a
  // clicked button as soon as any key goes down.
  const tabbingRef = useRef(false);
  useEffect(() => {
    const startTabbing = (event: KeyboardEvent): void => {
      if (event.key === "Tab") tabbingRef.current = true;
    };
    const stopTabbing = (): void => {
      tabbingRef.current = false;
    };
    window.addEventListener("keydown", startTabbing, true);
    // Tabbing in from the browser's own toolbar reaches the page only as keyup.
    window.addEventListener("keyup", startTabbing, true);
    window.addEventListener("pointerdown", stopTabbing, true);
    return () => {
      window.removeEventListener("keydown", startTabbing, true);
      window.removeEventListener("keyup", startTabbing, true);
      window.removeEventListener("pointerdown", stopTabbing, true);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (shouldIgnoreSpace(event, tabbingRef.current)) return;
      event.preventDefault();
      if (paused) {
        onResume();
      } else {
        onPause();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, onPause, onResume, paused]);
}
