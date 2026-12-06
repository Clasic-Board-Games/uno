import { canAct, fits, nextSeat, playable, stacks, wd4Legal, type Action, type GameState } from './engine.js';
import { COLORS, cardPoints, type BotLevel, type Card, type Color } from './types.js';

/** How often each level forgets to call LAST CARD. */
export const FORGET: Record<BotLevel, number> = { 0: 0.35, 1: 0.15, 2: 0.05, 3: 0 };

/** Pick a move for `seat`. Returns null when the seat has nothing to do. `rnd` is injectable for tests. */
export function botAction(s: GameState, level: BotLevel, seat = s.cur, rnd: () => number = Math.random): Action | null {
  if (!canAct(s, seat)) return null;
  const ph = s.phase;
  if (ph.k === 'roundEnd') return { t: 'next' };
  if (ph.k === 'challenge') return { t: 'challenge', yes: wantsChallenge(s, seat, level, rnd) };
  const p = s.players[seat];
  const call = () => p.hand.length === 2 && rnd() >= FORGET[level];
  if (ph.k === 'drawn') {
    const c = p.hand.find(x => x.id === ph.card);
    if (!c || !fits(s, c) || (c.k === 'wd4' && !wd4Legal(s, seat)) || (level === 0 && rnd() < 0.4)) return { t: 'keep' };
    return playMove(s, seat, level, c, call(), rnd);
  }
  if (ph.k !== 'turn') return null;
  let opts = playable(s, seat);
  if (s.pending > 0) {
    const st = opts.filter(c => stacks(s, c));
    if (st.length && (level > 0 || rnd() < 0.7)) return playMove(s, seat, level, st[0], call(), rnd);
    return { t: 'draw' };
  }
  // Wild +4 only when legal. Experts bluff now and then.
  if (!wd4Legal(s, seat) && !(level === 3 && rnd() < 0.1)) opts = opts.filter(c => c.k !== 'wd4');
  if (!opts.length) return { t: 'draw' };
  const c = choose(s, seat, level, opts, rnd);
  return playMove(s, seat, level, c, call(), rnd);
}

function playMove(s: GameState, seat: number, level: BotLevel, c: Card, call: boolean, rnd: () => number): Action {
  const a: Action = { t: 'play', card: c.id, call };
  if (c.c === 'w') a.color = pickColor(s, seat, level, c, rnd);
  if (c.k === 'swap' || (s.rules.sevenO && c.k === 'n' && c.v === 7)) a.target = pickTarget(s, seat, level, rnd);
  return a;
}

function choose(s: GameState, seat: number, level: BotLevel, opts: Card[], rnd: () => number): Card {
  if (level === 0) return opts[Math.floor(rnd() * opts.length)];
  const p = s.players[seat];
  const next = s.players[nextSeat(s, seat)];
  const threat = next.hand.length <= 2;
  const anyLow = s.players.some((q, i) => i !== seat && q.hand.length <= 3);
  let best = opts[0], bs = -Infinity;
  for (const c of opts) {
    let sc = rnd() * 2;
    const same = p.hand.filter(x => x.c === c.c).length;
    if (c.c !== 'w') sc += 10 + same * 2;
    if (c.k === 'n') sc += (c.v ?? 0) / 3;
    if (level >= 2) {
      if (threat && (c.k === 'skip' || c.k === 'd2' || c.k === 'wd4')) sc += 30;
      if (c.c === 'w' && !threat && p.hand.length > 2) sc -= 15;
      if (c.k !== 'n' && c.c !== 'w') sc += 3;
      if (c.k === 'swap' || (s.rules.sevenO && c.k === 'n' && c.v === 7)) sc += p.hand.length > Math.min(...s.players.filter((_, i) => i !== seat).map(q => q.hand.length)) + 1 ? 25 : -25;
    }
    if (level === 3) {
      if (anyLow) sc += cardPoints(c) / 4;
      if (c.k === 'wd4' && !threat) sc -= 20;
      // Change to a colour the next player just failed to match (they drew instead of playing it).
      if (c.c !== 'w' && c.c !== s.color && threat) sc += 4;
    }
    if (sc > bs) { bs = sc; best = c; }
  }
  return best;
}

export function pickColor(s: GameState, seat: number, level: BotLevel, played: Card | null, rnd: () => number = Math.random): Color {
  if (level === 0) return COLORS[Math.floor(rnd() * 4)];
  const hand = s.players[seat].hand.filter(c => c !== played && c.id !== played?.id);
  let best: Color = COLORS[0], m = -1;
  for (const c of COLORS) {
    const k = hand.filter(x => x.c === c).reduce((a, x) => a + 1 + (x.k !== 'n' ? 0.3 : 0), 0) + rnd() * 0.5;
    if (k > m) { m = k; best = c; }
  }
  return best;
}

function pickTarget(s: GameState, seat: number, level: BotLevel, rnd: () => number): number {
  const others = s.players.map((_, i) => i).filter(i => i !== seat);
  if (level === 0) return others[Math.floor(rnd() * others.length)];
  return others.reduce((a, b) => (s.players[b].hand.length < s.players[a].hand.length ? b : a));
}

function wantsChallenge(s: GameState, seat: number, level: BotLevel, rnd: () => number): boolean {
  const ph = s.phase;
  if (ph.k !== 'challenge') return false;
  const fromSize = s.players[ph.from].hand.length + 1;
  if (level === 0) return rnd() < 0.05;
  // Experts reason that a big hand very likely held the old colour.
  if (level === 3) return rnd() < Math.min(0.75, 0.1 + fromSize * 0.07);
  return rnd() < [0.05, 0.18, 0.3][level];
}

/** A bot that is not on turn may catch a player who forgot LAST CARD. Returns the seat to catch, or null. */
export function botCatch(s: GameState, seat: number, level: BotLevel, rnd: () => number = Math.random): number | null {
  const x = s.exposed;
  if (x === null || x === seat || s.players[x].called) return null;
  return rnd() < [0.15, 0.35, 0.6, 0.85][level] ? x : null;
}
