import { brokenWords } from "@neolab/testkit/broken-words";

/** Something wrong with one screen, told so that somebody can find it again. */
export interface ScreenMistake {
  readonly rule: string;
  readonly detail: string;
  readonly example: string;
}

/** The window on top, or the page itself while no window is open. */
export function topScreen(): HTMLElement {
  return (
    [
      ...document.querySelectorAll<HTMLElement>("[role='dialog'],[role='alertdialog']"),
    ].at(-1) ?? document.body
  );
}

/** Which page or window this is, the same for every model, lab and week. */
export function screenName(screen: HTMLElement): string {
  if (screen === document.body) {
    const page = document.querySelector(".game-sidebar [aria-current='page'] strong");
    return page?.textContent ?? "the whole screen";
  }
  // Many windows share one class, and the small line above the title tells them apart.
  const line = screen.querySelector<HTMLElement>(".eyebrow")?.innerText ?? "";
  // Initials and names are left out, or every researcher would have a window of their own.
  const subject = (line.split("//")[0]?.match(/\b[A-Z]{3,}\b/g) ?? []).join(" ");
  return `window ${screen.className} ${subject}`.replace(/\s+/g, " ").trim();
}

/** Tells two windows of one kind apart, such as one event from the next. */
export function screenTitle(screen: HTMLElement): string {
  return screen === document.body
    ? ""
    : (screen.querySelector<HTMLElement>("h1, h2, h3")?.innerText ?? "");
}

function visible(element: Element): boolean {
  const { width, height } = element.getBoundingClientRect();
  // What a closed fold hides still has a size, so the browser is asked as well.
  return width > 0 && height > 0 && element.checkVisibility({ visibilityProperty: true });
}

/**
 * Buttons that rightly do nothing here: the page or answer that is already
 * chosen, links to other websites, and music, which is silent in a test.
 */
const NOTHING_TO_DO =
  "[aria-current], [aria-pressed='true'], [aria-selected='true'], [target='_blank'], [class*='audio-']";

/** Everything on a screen that a player can press right now. */
export function buttonsOn(screen: HTMLElement): readonly HTMLElement[] {
  return [
    ...screen.querySelectorAll<HTMLElement>("button:not(:disabled), summary, a[href]"),
  ].filter(
    (button) =>
      visible(button) &&
      button.closest("[inert]") === null &&
      !button.matches(NOTHING_TO_DO),
  );
}

/** What a button says, with the parts that only some screen sizes show. */
function wholeLabel(button: HTMLElement): string {
  const texts = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
  const words: string[] = [];
  while (texts.nextNode() !== null) words.push(texts.currentNode.textContent ?? "");
  return (button.getAttribute("aria-label") ?? words.join(" "))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A name for buttons that do the same job: "Hire Jo Pineau" and "Hire Dawn Sung"
 * are one kind. Pressing every button of a kind would teach nothing new.
 */
export function buttonKind(where: string, button: HTMLElement): string {
  const [first = "", ...rest] = wholeLabel(button).split(" ");
  const job = [first, ...rest.filter((word) => /^[a-z]+$/.test(word)).slice(0, 4)];
  // The top bar and the menu are the same on every page.
  const place =
    where.startsWith("window ") || button.closest("#game-workspace-top") !== null
      ? where
      : "every page";
  return `${place} > ${button.className.split(" ").slice(0, 2).join(".")} "${job.join(" ").replace(/\d+/g, "#")}"`;
}

function labelOf(button: HTMLElement): string {
  return (button.getAttribute("aria-label") ?? button.innerText)
    .replace(/\s+/g, " ")
    .trim();
}

/** Paragraphs shorter than this are labels, and labels may repeat. */
const PARAGRAPH = 70;

/** What anybody would see is wrong, without pressing anything. */
export function screenMistakes(screen: HTMLElement): readonly ScreenMistake[] {
  const mistakes: ScreenMistake[] = [];
  const add = (rule: string, detail: string, example = detail): void => {
    mistakes.push({ rule, detail, example });
  };

  for (const line of screen.innerText.split("\n")) {
    const wrong = brokenWords(line.trim());
    if (wrong !== undefined) add("words", wrong, line.trim());
  }

  const { scrollWidth } = document.documentElement;
  if (scrollWidth > window.innerWidth + 1) {
    add("sideways", "the page scrolls sideways", `${String(scrollWidth)} pixels wide`);
  }

  const paragraphs = new Map<string, number>();
  // Every closed button says why, also when two have the same reason, and
  // choices side by side may share a named row, such as "If it works: …". Two
  // warnings may also be in the same state, and then their cards say the same.
  for (const paragraph of screen.querySelectorAll<HTMLElement>(
    "p:not(.evaluation-blocker, [role='status'] > p, :has(> :is(b, strong):first-child))",
  )) {
    const text = paragraph.innerText.trim();
    if (text.length < PARAGRAPH || !visible(paragraph)) continue;
    paragraphs.set(text, (paragraphs.get(text) ?? 0) + 1);
  }
  for (const [text, times] of paragraphs) {
    if (times > 1) add("said twice", "one paragraph stands on the screen twice", text);
  }

  for (const button of buttonsOn(screen)) {
    if (button.scrollWidth > button.clientWidth + 2 && button.clientWidth > 0) {
      const { overflowX, display } = getComputedStyle(button);
      if (overflowX === "hidden" && display !== "inline") {
        add("cut off", `the label of ${buttonKind("", button)}`, labelOf(button));
      }
    }
    button.scrollIntoView({ block: "center", behavior: "instant" });
    const box = button.getBoundingClientRect();
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
    const hit = document.elementFromPoint(x, y);
    if (hit === null || button.contains(hit) || hit.contains(button)) continue;
    // News slides over the page for a few seconds and then leaves by itself.
    if (hit.closest(".activity-notice-lane") !== null) continue;
    const cover = hit.closest("[class]")?.getAttribute("class")?.split(" ")[0];
    add(
      "covered",
      `${buttonKind("", button)} lies under ${cover ?? hit.tagName}`,
      `${labelOf(button)}, under ${hit.outerHTML.slice(0, 160)}`,
    );
  }
  return mistakes;
}
