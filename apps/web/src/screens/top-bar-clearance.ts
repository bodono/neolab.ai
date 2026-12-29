/** Space between the bar and the heading a jump stops at, with the bar's own offset. */
const CLEARANCE_PIXELS = 24;

/**
 * A `ref` for the one bar that stays at the top while the page scrolls under it: the race
 * when there is one, otherwise the lab's own numbers. Its height depends on what it says,
 * so the page is told the measured height, and a jump to a panel stops below it.
 */
export function keepClearOfTopBar(bar: HTMLElement): () => void {
  const page = document.documentElement;
  const measure = (): void => {
    page.style.setProperty(
      "--top-bar-clearance",
      `${String(bar.offsetHeight + CLEARANCE_PIXELS)}px`,
    );
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(bar);
  return () => {
    observer.disconnect();
    page.style.removeProperty("--top-bar-clearance");
  };
}
