import type { BotLevel } from './types.js';

/** Table rules. Everything off and a one-round match is the official game; only that can be ranked. */
export interface Rules {
  /** House rule: answer a Draw Two with a Draw Two (or a +4 with a +4) and pass the whole pile on. Turns off +4 challenges. */
  stack: boolean;
  /** House rule: a 7 swaps hands with a player you pick, a 0 passes every hand along in the direction of play. */
  sevenO: boolean;
  /** House rule: holding the exact same card as the one just played, you may play it out of turn. */
  jumpIn: boolean;
  /** House rule: keep drawing until you get a card you can play, instead of drawing one. */
  drawToPlay: boolean;
  /** Modern 112-card deck: adds a Wild Shuffle Hands and three blank wilds, played here as Wild Swap Hands. */
  deck112: boolean;
  /** 0: one round, first player out wins. 250 or 500: rounds score points until someone reaches the target. */
  target: 0 | 250 | 500;
}

export interface TableSettings extends Rules { name: string; players: number; ranked: boolean }

export const RULE_KEYS = ['stack', 'sevenO', 'jumpIn', 'drawToPlay', 'deck112', 'target'] as const satisfies readonly (keyof Rules)[];

/** The official rules, as played in ranked matches. */
export const OFFICIAL: Rules = { stack: false, sevenO: false, jumpIn: false, drawToPlay: false, deck112: false, target: 0 };
/** What a new casual table starts with: official rules, race to 500. */
export const CASUAL_DEFAULT: Rules = { ...OFFICIAL, target: 500 };

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;

/** Ranked ladders, split by table size. Each has its own rating. */
export type LadderId = 'duel' | 'table' | 'party';
export const LADDERS: Record<LadderId, { label: string; desc: string; min: number; max: number; quick: number }> = {
  duel: { label: 'Duel', desc: 'One on one', min: 2, max: 2, quick: 2 },
  table: { label: 'Table', desc: '3 or 4 players', min: 3, max: 4, quick: 4 },
  party: { label: 'Party', desc: '5 to 10 players', min: 5, max: 10, quick: 6 },
};

export const PRESETS: Record<LadderId, { label: string; desc: string; players: number; rules: Rules }> = Object.fromEntries(
  (Object.keys(LADDERS) as LadderId[]).map(k => [k, { label: LADDERS[k].label, desc: LADDERS[k].desc, players: LADDERS[k].quick, rules: OFFICIAL }]),
) as any;

export const BOT_LEVELS = ['Easy', 'Normal', 'Hard', 'Expert'] as const;
export const BOT_BLURB: Record<BotLevel, string> = {
  0: 'Easy: plays any card that fits',
  1: 'Normal: keeps wilds, sticks to a colour',
  2: 'Hard: hits you when you are low',
  3: 'Expert: counts cards, challenges +4s',
};

const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};

/** Turn untrusted input (from a host's browser) into valid rules. Unknown keys are dropped. */
export function sanitizeRules(input: any): Rules {
  const i = input ?? {};
  const t = Number(i.target);
  return {
    stack: bool(i.stack, false), sevenO: bool(i.sevenO, false), jumpIn: bool(i.jumpIn, false),
    drawToPlay: bool(i.drawToPlay, false), deck112: bool(i.deck112, false),
    target: t === 250 || t === 500 ? t : 0,
  };
}

export function sanitizeTable(input: any): TableSettings {
  const rules = sanitizeRules(input);
  const name = String(input?.name ?? 'My table').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || 'My table';
  return { ...rules, name, players: clamp(input?.players, MIN_PLAYERS, MAX_PLAYERS, 4), ranked: input?.ranked !== false };
}

export const isOfficial = (r: Rules) => RULE_KEYS.every(k => r[k] === OFFICIAL[k]);

export function ladderForPlayers(n: number): LadderId {
  return n <= 2 ? 'duel' : n <= 4 ? 'table' : 'party';
}

/** A table is ranked only with the official rules. The ladder follows the number of seats. */
export function ladderFor(r: Rules & { players: number }): LadderId | null {
  return isOfficial(r) ? ladderForPlayers(r.players) : null;
}

/** Plain-language summary of the rules, shown before joining a table. */
export function rulesSummary(r: Rules): string[] {
  const out: string[] = [];
  out.push(`${r.deck112 ? 'Modern 112-card deck (with Shuffle Hands and 3 Swap Hands wilds)' : 'Classic 108-card deck'}. 7 cards each.`);
  out.push('Match the top card by colour, number or symbol, or play a wild. ' + (r.drawToPlay ? 'Can\'t play? Keep drawing until you can.' : 'Can\'t or won\'t? Draw one; if it fits you may play it.'));
  out.push('Skip, Reverse (acts as Skip with 2 players) and Draw Two hit the next player.');
  out.push(r.stack ? 'Stacking on: answer a +2 with a +2 or a +4 with a +4 to pass the pile on. +4s cannot be challenged.' : 'Wild +4 is only legal with no card of the colour in play. Challenge it: a bluffer draws 4, otherwise you draw 6.');
  if (r.sevenO) out.push('Seven-O: a 7 swaps hands with a player you pick, a 0 passes every hand along.');
  if (r.jumpIn) out.push('Jump-in: play the exact same card out of turn and play carries on from you.');
  out.push('Down to one card: call LAST CARD before the next player moves, or get caught for +2.');
  out.push(r.target ? `Race to ${r.target}: going out scores the cards left in the other hands (numbers face value, actions 20, wilds 50).` : 'One round: the first player out wins.');
  return out;
}
