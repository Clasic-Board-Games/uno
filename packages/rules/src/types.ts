/** The four suit colours. Wild cards have colour 'w' until played. */
export const COLORS = ['r', 'y', 'g', 'b'] as const;
export type Color = (typeof COLORS)[number];
export type CardColor = Color | 'w';
/**
 * n: number card (v 0-9). skip, rev (Reverse), d2 (Draw Two), wild, wd4 (Wild Draw Four).
 * shuffle (Wild Shuffle Hands) and swap (Wild Swap Hands, the blank cards' rule) are only in the modern 112-card deck.
 */
export type Kind = 'n' | 'skip' | 'rev' | 'd2' | 'wild' | 'wd4' | 'shuffle' | 'swap';
export interface Card { id: number; c: CardColor; k: Kind; v?: number }
export type BotLevel = 0 | 1 | 2 | 3;

export const COLOR_NAME: Record<CardColor, string> = { r: 'Red', y: 'Yellow', g: 'Green', b: 'Blue', w: 'Wild' };
export const KIND_NAME: Record<Kind, string> = { n: '', skip: 'Skip', rev: 'Reverse', d2: 'Draw Two', wild: 'Wild', wd4: 'Wild +4', shuffle: 'Wild Shuffle Hands', swap: 'Wild Swap Hands' };

export function cardName(c: Pick<Card, 'c' | 'k' | 'v'>): string {
  if (c.c === 'w') return KIND_NAME[c.k];
  return `${COLOR_NAME[c.c]} ${c.k === 'n' ? String(c.v) : KIND_NAME[c.k]}`;
}

/** Points a card left in a hand is worth to the player who went out. */
export function cardPoints(c: Pick<Card, 'c' | 'k' | 'v'>): number {
  if (c.k === 'n') return c.v ?? 0;
  if (c.k === 'wild' || c.k === 'wd4') return 50;
  if (c.k === 'shuffle' || c.k === 'swap') return 40;
  return 20;
}
