import type { ReactElement } from "react";

/** Paper explanations are written as several paragraphs, one per line. */
export function PaperProse({ text }: { readonly text: string }): ReactElement {
  return (
    <>
      {text
        .split("\n")
        .filter((paragraph) => paragraph.trim() !== "")
        .map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
    </>
  );
}
