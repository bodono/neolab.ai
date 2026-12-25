import { useId, useState, type ReactElement, type ReactNode } from "react";

function normalised(text: string): string {
  return text.trim().replaceAll(/\s+/g, " ").toLowerCase();
}

/**
 * Whether the player has typed the order. Capitals and stray spaces do not count:
 * the typing is there to slow the hand, not to test it. The rules still compare the
 * order letter by letter, so callers send the phrase itself and never the typed text.
 */
export function typedOrderMatches(typed: string, phrase: string): boolean {
  return normalised(typed) === normalised(phrase);
}

/** The input for an order that has to be typed out. Enter sends it once it matches. */
export function TypedOrder({
  children,
  className,
  phrase,
  value,
  onChange,
  onSubmit,
}: {
  /** The label's words, with the phrase in them. */
  readonly children: ReactNode;
  readonly className?: string;
  readonly phrase: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit: () => void;
}): ReactElement {
  const hintId = useId();
  const [enteredTooSoon, setEnteredTooSoon] = useState(false);
  const typed = normalised(value);
  const matches = typedOrderMatches(value, phrase);
  // Half an order is not a mistake yet, unless the player tries to send it.
  const wrong =
    !matches &&
    (enteredTooSoon || (typed !== "" && !normalised(phrase).startsWith(typed)));
  return (
    <>
      <label className={className}>
        {children}
        <input
          autoFocus
          autoComplete="off"
          spellCheck={false}
          aria-describedby={hintId}
          aria-invalid={wrong}
          value={value}
          onChange={(event) => {
            setEnteredTooSoon(false);
            onChange(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.repeat || event.nativeEvent.isComposing) {
              return;
            }
            event.preventDefault();
            if (matches) onSubmit();
            else setEnteredTooSoon(true);
          }}
        />
      </label>
      <p className="typed-order-hint" id={hintId} role="status">
        {wrong ? `That doesn't match. Type ${phrase}. Capitals don't matter.` : null}
      </p>
    </>
  );
}
