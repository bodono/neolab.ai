const BROKEN_WORDS: readonly (readonly [RegExp, string])[] = [
  [
    /\bundefined\b|\bNaN\b|\[object |^null\b|\$null|\bnull (?:weeks|GPUs|points)\b/,
    "a value that is missing",
  ],
  [/\bInfinity\b/, "an endless number"],
  [/\{[A-Z][A-Z_]*\}/, "a blank that nobody filled in"],
  [/\b(?:base|run):[a-z]/, "an internal name"],
  [/\S {2,}\S/, "two spaces in a row"],
  // Only after a word: "The demo: !" is a chess player's opinion.
  [/(?<=\w) [,.;:!?](?:\s|$)/, "a space before a stop"],
  [/,,|\.\.(?!\.)(?<!\.\.\.)|;;|\?\./, "two stops in a row"],
  [
    /(?<![\d.,$–-])1 (?:weeks|years|GPUs|models|points|stars|labs|tests|papers)\b/,
    "1 of many",
  ],
  [/[−-]0(?:\.0+)?(?![\d.,:–-])/, "minus nothing"],
];

/** The first thing wrong with a text, in words, or undefined. */
export function brokenWords(text: string): string | undefined {
  return BROKEN_WORDS.find(([pattern]) => pattern.test(text))?.[1];
}
