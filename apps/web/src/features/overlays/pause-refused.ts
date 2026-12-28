/** How a refused pause is told: the player gave three answers and wants to know. */
export function pauseRefusedText(wasClose: boolean | undefined): string {
  if (wasClose === undefined) return "The talks failed.";
  return wasClose
    ? "It was close. One more delegation would have done it, and it had its pen out."
    : "It wasn't close. By the last day most delegations had their coats on.";
}
