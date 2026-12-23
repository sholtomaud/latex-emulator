/**
 * Where the margin's cards go (ADR 0033): level with their text, stacked
 * where they would overlap, with the card in use kept level. Pure.
 */
export interface MarginCard {
  /** Where its text is, from the top of the document. */
  top: number;
  height: number;
}

/** Each card's top. Cards are in document order; `focus` is an index. */
export function stackCards(
  cards: MarginCard[],
  focus: number | null,
  gap: number
): number[] {
  const tops = cards.map((c) => c.top);
  if (focus !== null)
    for (let i = focus - 1; i >= 0; i--)
      tops[i] = Math.min(tops[i], tops[i + 1] - gap - cards[i].height);
  let free = 0;
  for (let i = 0; i < tops.length; i++) {
    tops[i] = Math.max(tops[i], free);
    free = tops[i] + cards[i].height + gap;
  }
  return tops;
}
