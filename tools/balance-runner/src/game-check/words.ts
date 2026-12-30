import type { GameView } from "@neolab/sim";

/**
 * What a player could read on this week's pages, and whether it reads like a
 * sentence a person wrote. Fields that only name something for the program
 * (IDs, keys, kinds) are left out: nobody sees them.
 */
export interface PlayerText {
  readonly path: string;
  readonly text: string;
}

const PROGRAM_FIELDS =
  /(?:^|[a-z])(?:Ids?|Keys?)$|^(?:id|ids|key|kind|category|flag|metric|target|subject|source|tags|status|stage|phase|band|requires|definition|campaign|programme|investorStyle|autoPauseReasons|legalActions)$/;

function collect(value: unknown, path: string, texts: PlayerText[]): void {
  if (typeof value === "string") {
    if (value.length > 0) texts.push({ path, text: value });
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collect(item, `${path}[]`, texts);
    return;
  }
  if (value === null || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (PROGRAM_FIELDS.test(key)) continue;
    // Records keyed by an ID would give every entry a path of its own.
    collect(child, /[:.]/.test(key) ? `${path}.*` : `${path}.${key}`, texts);
  }
}

export function playerTexts(view: Readonly<GameView>): readonly PlayerText[] {
  const texts: PlayerText[] = [];
  collect(view, "", texts);
  return texts;
}
