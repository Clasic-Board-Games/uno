import { ladderFor, type LadderId, type Rules } from './modes.js';
import { COLORS, COLOR_NAME, cardName, cardPoints, type BotLevel, type Card, type Color, type Kind } from './types.js';

export interface PlayerState {
  id: string;
  name: string;
  bot: boolean;
  level: BotLevel;
  hand: Card[];
  score: number;
  /** Called LAST CARD for the card they are holding now. */
  called: boolean;
}

export type Phase =
  /** `cur` plays or draws. */
  | { k: 'turn' }
  /** `cur` drew a card that fits: play it or keep it. */
  | { k: 'drawn'; card: number }
  /** `cur` was hit by a Wild +4 from `from` and may challenge it. `legal` stays on the server. */
  | { k: 'challenge'; from: number; prev: Color }
  /** A round of a race-to-N match ended. Everyone taps Next. */
  | { k: 'roundEnd'; winner: number; points: number; ready: boolean[] }
  | { k: 'over'; reason: string };

export interface LogLine { at: number; seat: number; text: string }

/** Something that happened, for the client to animate. `seq` only goes up. */
export type GameEvent =
  | { seq: number; k: 'play'; seat: number; card: Card; jump?: boolean }
  | { seq: number; k: 'draw'; seat: number; n: number }
  | { seq: number; k: 'call'; seat: number }
  | { seq: number; k: 'caught'; seat: number; by: number }
  | { seq: number; k: 'swap'; seats: number[] }
  | { seq: number; k: 'deal' };

export interface RoundSeat { seat: number; cards: Card[]; points: number }
export interface RoundResult { round: number; winner: number; points: number; hands: RoundSeat[] }

export interface FinalSeat {
  seat: number;
  place: number;
  /** Match score (race to N) or, in a one-round game, the points the winner took (0 for the others). */
  total: number;
  /** Points left in hand at the end (lower is better). */
  left: number;
  cardsLeft: number;
  roundsWon: number;
}

export interface Stats { cardsPlayed: number; drawn: number; wilds: number; actions: number; plus4: number; challengesWon: number; challengesLost: number; caught: number; caughtOthers: number; calls: number; roundsWon: number }

export interface GameState {
  rules: Rules;
  ladder: LadderId | null;
  seed: number;
  rng: number;
  players: PlayerState[];
  deck: Card[];
  pile: Card[];
  /** Colour in play (chosen colour after a wild). */
  color: Color;
  dir: 1 | -1;
  cur: number;
  dealer: number;
  phase: Phase;
  /** Stacking: cards the next player must take unless they stack. */
  pending: number;
  pendingKind: 'd2' | 'wd4' | null;
  /** Wild +4 legality for an open challenge. Never sent to clients. */
  wd4Legal: boolean;
  /** A player who is down to one card and has not called LAST CARD, until the next player moves. */
  exposed: number | null;
  round: number;
  /** Turns played this round (a safety stop for endless rounds). */
  turns: number;
  seq: number;
  events: GameEvent[];
  log: LogLine[];
  rounds: RoundResult[];
  stats: Stats[];
  startedAt: number;
  endedAt: number | null;
  final: FinalSeat[] | null;
}

export type Action =
  | { t: 'play'; card: number; color?: Color; target?: number; call?: boolean }
  | { t: 'draw' }
  | { t: 'keep' }
  | { t: 'challenge'; yes: boolean }
  | { t: 'call' }
  | { t: 'catch'; seat: number }
  | { t: 'next' };

export type Result = { ok: true } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });
const OK: Result = { ok: true };

/** Endless-round safety: after this many turns the player with the fewest points in hand wins the round. */
export const MAX_TURNS = 2000;

/* ---------------------------------------------------------------- random */

function rand(s: GameState): number {
  // mulberry32
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffle<T>(s: GameState, a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand(s) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function buildDeck(rules: Pick<Rules, 'deck112'>): Card[] {
  let id = 0;
  const d: Card[] = [];
  for (const c of COLORS) {
    d.push({ id: id++, c, k: 'n', v: 0 });
    for (let v = 1; v <= 9; v++) for (let n = 0; n < 2; n++) d.push({ id: id++, c, k: 'n', v });
    for (const k of ['skip', 'rev', 'd2'] as Kind[]) for (let n = 0; n < 2; n++) d.push({ id: id++, c, k });
  }
  for (let n = 0; n < 4; n++) { d.push({ id: id++, c: 'w', k: 'wild' }); d.push({ id: id++, c: 'w', k: 'wd4' }); }
  if (rules.deck112) { d.push({ id: id++, c: 'w', k: 'shuffle' }); for (let n = 0; n < 3; n++) d.push({ id: id++, c: 'w', k: 'swap' }); }
  return d;
}

/* ---------------------------------------------------------------- setup */

export interface NewGame { rules: Rules; ladder?: LadderId | null; players: { id: string; name: string; bot: boolean; level: BotLevel }[]; seed?: number }

const emptyStats = (): Stats => ({ cardsPlayed: 0, drawn: 0, wilds: 0, actions: 0, plus4: 0, challengesWon: 0, challengesLost: 0, caught: 0, caughtOthers: 0, calls: 0, roundsWon: 0 });

export function createGame(o: NewGame, now = Date.now()): GameState {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const s: GameState = {
    rules: o.rules, ladder: o.ladder === undefined ? ladderFor({ ...o.rules, players: o.players.length }) : o.ladder, seed, rng: seed,
    players: o.players.map(p => ({ ...p, hand: [], score: 0, called: false })),
    deck: [], pile: [], color: 'r', dir: 1, cur: 0, dealer: 0, phase: { k: 'turn' }, pending: 0, pendingKind: null, wd4Legal: true,
    exposed: null, round: 0, turns: 0, seq: 0, events: [], log: [], rounds: [], stats: o.players.map(emptyStats), startedAt: now, endedAt: null, final: null,
  };
  s.dealer = Math.floor(rand(s) * s.players.length);
  deal(s, now);
  return s;
}

function deal(s: GameState, now: number) {
  s.round++;
  s.turns = 0;
  s.deck = shuffle(s, buildDeck(s.rules));
  s.pile = [];
  s.dir = 1;
  s.pending = 0; s.pendingKind = null; s.exposed = null;
  for (const p of s.players) { p.hand = s.deck.splice(0, 7); p.called = false; }
  // Current official rule: if the first card is an action or a wild, keep flipping until it is a number.
  let top = s.deck.shift()!;
  while (top.k !== 'n') { s.deck.splice(Math.floor(rand(s) * s.deck.length), 0, top); top = s.deck.shift()!; }
  s.pile.push(top);
  s.color = top.c as Color;
  s.cur = (s.dealer + 1) % s.players.length;
  s.phase = { k: 'turn' };
  event(s, { k: 'deal' });
  log(s, -1, `Round ${s.round}: 7 cards each. ${cardName(top)} starts. ${s.players[s.cur].name} goes first.`, now);
}

/* ---------------------------------------------------------------- helpers */

function event(s: GameState, e: any) {
  s.events.push({ ...e, seq: ++s.seq });
  if (s.events.length > 40) s.events.shift();
}
function log(s: GameState, seat: number, text: string, now = Date.now()) {
  s.log.push({ at: now, seat, text });
  if (s.log.length > 200) s.log.shift();
}
export const top = (s: GameState) => s.pile[s.pile.length - 1];
export const nextSeat = (s: GameState, from: number, steps = 1) => {
  const n = s.players.length;
  return (((from + s.dir * steps) % n) + n) % n;
};

/** Can this card go on the pile right now (ignoring stacking and Wild +4 legality)? */
export function fits(s: GameState, c: Card): boolean {
  const t = top(s);
  if (c.c === 'w') return true;
  if (c.c === s.color) return true;
  if (t.c === 'w') return false;
  if (c.k === 'n') return t.k === 'n' && c.v === t.v;
  return c.k === t.k;
}

/** Stacking: the card answers the pending draw pile. */
export const stacks = (s: GameState, c: Card) => s.pending > 0 && c.k === s.pendingKind;

/** Wild +4 is legal only if the player holds no card of the colour in play. */
export const wd4Legal = (s: GameState, seat: number) => !s.players[seat].hand.some(c => c.c === s.color);

/** Cards this seat could play on its turn now. Includes bluffed Wild +4s (they are allowed, just challengeable). */
export function playable(s: GameState, seat: number): Card[] {
  const p = s.players[seat];
  if (s.phase.k === 'drawn' && seat === s.cur) return p.hand.filter(c => c.id === (s.phase as any).card && fits(s, c));
  if (s.phase.k !== 'turn' || seat !== s.cur) return [];
  if (s.pending > 0) return p.hand.filter(c => stacks(s, c));
  return p.hand.filter(c => fits(s, c));
}

/** Out-of-turn jump-in: the exact same coloured card as the top of the pile. */
export function canJump(s: GameState, seat: number, c: Card): boolean {
  if (!s.rules.jumpIn || s.phase.k !== 'turn' || s.pending > 0 || seat === s.cur) return false;
  const t = top(s);
  return c.c !== 'w' && c.c === t.c && c.k === t.k && c.v === t.v;
}

/** Whose move the table is waiting on (for highlights). */
export function actor(s: GameState): number { return s.cur; }

/** Can `seat` take a turn action now? (Calls, catches and jump-ins are always checked by `apply`.) */
export function canAct(s: GameState, seat: number): boolean {
  if (s.phase.k === 'over') return false;
  if (s.phase.k === 'roundEnd') return !s.phase.ready[seat];
  return seat === s.cur;
}

/* ---------------------------------------------------------------- drawing */

function drawCards(s: GameState, seat: number, n: number): Card[] {
  const got: Card[] = [];
  for (let i = 0; i < n; i++) {
    if (!s.deck.length) {
      const keep = s.pile.pop()!;
      s.deck = shuffle(s, s.pile);
      s.pile = [keep];
      if (s.deck.length) log(s, -1, 'The draw pile ran out: the discards were shuffled into a new one.');
    }
    if (!s.deck.length) break;
    got.push(s.deck.shift()!);
  }
  const p = s.players[seat];
  p.hand.push(...got);
  if (p.hand.length > 1) p.called = false;
  if (s.exposed === seat && p.hand.length > 1) s.exposed = null;
  s.stats[seat].drawn += got.length;
  if (got.length) event(s, { k: 'draw', seat, n: got.length });
  return got;
}

/** The LAST CARD window closes when someone else moves. A bot moving next may catch an uncalled card. */
function closeWindow(s: GameState, actorSeat: number) {
  const x = s.exposed;
  if (x === null) return;
  s.exposed = null;
  const p = s.players[x], a = s.players[actorSeat];
  if (x === actorSeat || p.called || p.hand.length !== 1) return;
  if (a.bot && rand(s) < [0.3, 0.6, 0.85, 1][a.level]) {
    drawCards(s, x, 2);
    s.stats[x].caught++; s.stats[actorSeat].caughtOthers++;
    event(s, { k: 'caught', seat: x, by: actorSeat });
    log(s, actorSeat, `${a.name} caught ${p.name} without a LAST CARD call: +2 cards.`);
  }
}

function endTurn(s: GameState, next: number) {
  s.cur = next;
  s.phase = { k: 'turn' };
  s.turns++;
  if (s.turns >= MAX_TURNS) {
    let best = 0, bp = Infinity;
    s.players.forEach((p, i) => { const pts = p.hand.reduce((a, c) => a + cardPoints(c), 0); if (pts < bp) { bp = pts; best = i; } });
    log(s, -1, 'This round has gone on very long: the player with the fewest points in hand takes it.');
    endRound(s, best, Date.now());
  }
}

/* ---------------------------------------------------------------- apply */

export function apply(s: GameState, seat: number, a: Action, now = Date.now()): Result {
  if (s.phase.k === 'over') return fail('The game is over');
  const p = s.players[seat];
  if (!p) return fail('No such seat');
  switch (a?.t) {
    case 'call': {
      if (p.hand.length === 1 && !p.called) {
        p.called = true;
        if (s.exposed === seat) s.exposed = null;
        s.stats[seat].calls++;
        event(s, { k: 'call', seat });
        log(s, seat, `${p.name} called LAST CARD!`, now);
        return OK;
      }
      return fail('You can call LAST CARD when you are down to one card');
    }
    case 'catch': {
      const x = Number(a.seat);
      if (x === seat || s.exposed !== x || s.players[x].called || s.players[x].hand.length !== 1) return fail('Too late to catch them');
      s.exposed = null;
      drawCards(s, x, 2);
      s.stats[x].caught++; s.stats[seat].caughtOthers++;
      event(s, { k: 'caught', seat: x, by: seat });
      log(s, seat, `${p.name} caught ${s.players[x].name} without a LAST CARD call: +2 cards.`, now);
      return OK;
    }
    case 'next': {
      if (s.phase.k !== 'roundEnd') return fail('Nothing to continue');
      s.phase.ready[seat] = true;
      if (s.phase.ready.every(Boolean)) { s.dealer = (s.dealer + 1) % s.players.length; deal(s, now); }
      return OK;
    }
    case 'play': return play(s, seat, a, now);
    case 'draw': {
      if (seat !== s.cur || s.phase.k !== 'turn') return fail('It is not your turn');
      closeWindow(s, seat);
      if (s.pending > 0) {
        const n = s.pending;
        s.pending = 0; s.pendingKind = null;
        drawCards(s, seat, n);
        log(s, seat, `${p.name} took the stack: +${n} cards.`, now);
        endTurn(s, nextSeat(s, seat));
        return OK;
      }
      let card: Card | undefined;
      let n = 0;
      do { card = drawCards(s, seat, 1)[0]; if (card) n++; } while (card && s.rules.drawToPlay && !fits(s, card));
      if (card && fits(s, card)) {
        s.phase = { k: 'drawn', card: card.id };
        log(s, seat, `${p.name} drew ${n > 1 ? `${n} cards` : 'a card'}${p.bot ? '' : ''}.`, now);
        return OK;
      }
      log(s, seat, n ? `${p.name} drew ${n > 1 ? `${n} cards` : 'a card'}.` : `${p.name} could not draw (no cards left) and passes.`, now);
      endTurn(s, nextSeat(s, seat));
      return OK;
    }
    case 'keep': {
      if (seat !== s.cur || s.phase.k !== 'drawn') return fail('Nothing to keep');
      log(s, seat, `${p.name} kept the card.`, now);
      endTurn(s, nextSeat(s, seat));
      return OK;
    }
    case 'challenge': {
      if (seat !== s.cur || s.phase.k !== 'challenge') return fail('Nothing to challenge');
      const from = s.phase.from, f = s.players[from];
      closeWindow(s, seat);
      if (!a.yes) {
        drawCards(s, seat, 4);
        log(s, seat, `${p.name} drew 4 and lost the turn.`, now);
        endTurn(s, nextSeat(s, seat));
      } else if (!s.wd4Legal) {
        drawCards(s, from, 4);
        s.stats[seat].challengesWon++;
        log(s, seat, `${p.name} challenged! ${f.name} was bluffing and draws 4. ${p.name} plays on.`, now);
        s.phase = { k: 'turn' };
      } else {
        drawCards(s, seat, 6);
        s.stats[seat].challengesLost++;
        log(s, seat, `${p.name} challenged, but ${f.name}'s +4 was legal. ${p.name} draws 6 and loses the turn.`, now);
        endTurn(s, nextSeat(s, seat));
      }
      return OK;
    }
    default: return fail('Unknown move');
  }
}

function play(s: GameState, seat: number, a: Extract<Action, { t: 'play' }>, now: number): Result {
  const p = s.players[seat];
  const card = p.hand.find(c => c.id === Number(a.card));
  if (!card) return fail('That card is not in your hand');
  let jump = false;
  if (seat !== s.cur) {
    if (!canJump(s, seat, card)) return fail('It is not your turn');
    jump = true;
  } else if (s.phase.k === 'drawn') {
    if (card.id !== s.phase.card) return fail('You can only play the card you just drew');
    if (!fits(s, card)) return fail('That card does not fit');
  } else if (s.phase.k === 'turn') {
    if (s.pending > 0) { if (!stacks(s, card)) return fail(`Stack a ${s.pendingKind === 'd2' ? 'Draw Two' : 'Wild +4'} or take the cards`); }
    else if (!fits(s, card)) return fail(`${cardName(card)} does not match ${COLOR_NAME[s.color]} or ${cardName(top(s))}`);
  } else return fail('Finish the current choice first');
  const wild = card.c === 'w';
  const color = a.color;
  if (wild && !(COLORS as readonly string[]).includes(color as string)) return fail('Pick a colour for your wild');
  const needsTarget = card.k === 'swap' || (s.rules.sevenO && card.k === 'n' && card.v === 7);
  const target = Number(a.target);
  if (needsTarget && (!Number.isInteger(target) || target === seat || !s.players[target])) return fail('Pick a player to swap hands with');

  closeWindow(s, seat);
  const legal4 = wd4Legal(s, seat);
  const prevColor = s.color;
  p.hand.splice(p.hand.indexOf(card), 1);
  s.pile.push(card);
  s.color = wild ? color! : (card.c as Color);
  const st = s.stats[seat];
  st.cardsPlayed++;
  if (wild) st.wilds++;
  if (card.k !== 'n') st.actions++;
  if (card.k === 'wd4') st.plus4++;
  if (jump) s.cur = seat;
  event(s, { k: 'play', seat, card, jump: jump || undefined });
  let text = `${p.name} ${jump ? 'jumped in with' : 'played'} ${cardName(card)}${wild ? ` and picked ${COLOR_NAME[s.color]}` : ''}`;

  // LAST CARD
  if (p.hand.length === 1) {
    p.called = !!a.call;
    if (p.called) { st.calls++; event(s, { k: 'call', seat }); text += ' and called LAST CARD!'; }
    else s.exposed = seat;
  } else p.called = false;

  const n = s.players.length;
  // Going out: a Draw Two or Wild +4 still hits the next player before scoring.
  if (p.hand.length === 0) {
    const t = nextSeat(s, seat);
    const extra = s.pending + (card.k === 'd2' ? 2 : card.k === 'wd4' ? 4 : 0);
    if (extra) { drawCards(s, t, extra); text += `. ${s.players[t].name} draws ${extra}`; }
    s.pending = 0; s.pendingKind = null;
    log(s, seat, text + '.', now);
    endRound(s, seat, now);
    return OK;
  }

  switch (card.k) {
    case 'skip': { const t = nextSeat(s, seat); text += `. ${s.players[t].name} is skipped`; log(s, seat, text + '.', now); endTurn(s, nextSeat(s, seat, 2)); return OK; }
    case 'rev': {
      if (n === 2) { text += '. With two players it acts as a Skip'; log(s, seat, text + '.', now); endTurn(s, seat); return OK; }
      s.dir = s.dir === 1 ? -1 : 1;
      text += '. Direction flips';
      log(s, seat, text + '.', now);
      endTurn(s, nextSeat(s, seat));
      return OK;
    }
    case 'd2': case 'wd4': {
      const t = nextSeat(s, seat), amt = card.k === 'd2' ? 2 : 4;
      if (s.rules.stack) {
        s.pending += amt; s.pendingKind = card.k;
        text += `. ${s.players[t].name} must stack or take ${s.pending}`;
        log(s, seat, text + '.', now);
        endTurn(s, t);
        return OK;
      }
      if (card.k === 'd2') {
        drawCards(s, t, 2);
        text += `. ${s.players[t].name} draws 2 and loses the turn`;
        log(s, seat, text + '.', now);
        endTurn(s, nextSeat(s, seat, 2));
        return OK;
      }
      s.wd4Legal = legal4;
      log(s, seat, text + '.', now);
      endTurn(s, t);
      if (s.phase.k === 'turn') s.phase = { k: 'challenge', from: seat, prev: prevColor };
      return OK;
    }
    case 'shuffle': {
      const all = s.players.flatMap(q => q.hand);
      s.players.forEach(q => { q.hand = []; q.called = false; });
      shuffle(s, all);
      let i = nextSeat(s, seat);
      for (const c of all) { s.players[i].hand.push(c); i = nextSeat(s, i); }
      s.exposed = null;
      event(s, { k: 'swap', seats: s.players.map((_, j) => j) });
      text += '. All hands are shuffled and dealt out again';
      break;
    }
    case 'swap': {
      const q = s.players[target];
      [p.hand, q.hand] = [q.hand, p.hand];
      p.called = false; q.called = false; s.exposed = null;
      event(s, { k: 'swap', seats: [seat, target] });
      text += `. ${p.name} swaps hands with ${q.name}`;
      break;
    }
    case 'n': {
      if (s.rules.sevenO && card.v === 7) {
        const q = s.players[target];
        [p.hand, q.hand] = [q.hand, p.hand];
        p.called = false; q.called = false; s.exposed = null;
        event(s, { k: 'swap', seats: [seat, target] });
        text += `. Seven: swaps hands with ${q.name}`;
      } else if (s.rules.sevenO && card.v === 0) {
        const hands = s.players.map(q => q.hand);
        s.players.forEach((q, i) => { q.hand = hands[nextSeat(s, i, -1)]; q.called = false; });
        s.exposed = null;
        event(s, { k: 'swap', seats: s.players.map((_, j) => j) });
        text += `. Zero: every hand passes ${s.dir === 1 ? 'left' : 'right'}`;
      }
      break;
    }
  }
  log(s, seat, text + '.', now);
  endTurn(s, nextSeat(s, seat));
  return OK;
}

/* ---------------------------------------------------------------- scoring */

function endRound(s: GameState, winner: number, now: number) {
  const hands: RoundSeat[] = s.players.map((p, i) => ({ seat: i, cards: p.hand.slice(), points: p.hand.reduce((a, c) => a + cardPoints(c), 0) }));
  const points = hands.reduce((a, h) => a + (h.seat === winner ? 0 : h.points), 0);
  s.players[winner].score += points;
  s.stats[winner].roundsWon++;
  s.rounds.push({ round: s.round, winner, points, hands });
  s.exposed = null;
  const w = s.players[winner];
  log(s, winner, `${w.name} went out and scores ${points}${s.rules.target ? ` (${w.score} of ${s.rules.target})` : ''}.`, now);
  if (!s.rules.target) return finish(s, `${w.name} went out first`, now);
  if (w.score >= s.rules.target) return finish(s, `${w.name} reached ${s.rules.target} points`, now);
  s.phase = { k: 'roundEnd', winner, points, ready: s.players.map(p => p.bot) };
  if (s.phase.ready.every(Boolean)) { s.dealer = (s.dealer + 1) % s.players.length; deal(s, now); }
}

export function finish(s: GameState, reason: string, now = Date.now()) {
  const last = s.rounds[s.rounds.length - 1];
  const rows = s.players.map((p, i) => ({
    seat: i, total: s.rules.target ? p.score : (last?.winner === i ? last.points : 0),
    left: p.hand.reduce((a, c) => a + cardPoints(c), 0), cardsLeft: p.hand.length, roundsWon: s.stats[i].roundsWon,
  }));
  // Race to N: highest score wins. One round: the player who went out, then fewest points left in hand.
  const key = (r: (typeof rows)[number]) => (s.rules.target ? [-r.total, r.left] : [last?.winner === r.seat ? 0 : 1, r.left]);
  const sorted = [...rows].sort((a, b) => { const ka = key(a), kb = key(b); return ka[0] - kb[0] || ka[1] - kb[1]; });
  const final: FinalSeat[] = [];
  sorted.forEach((r, i) => {
    const prev = sorted[i - 1];
    const tie = prev && key(prev).join() === key(r).join();
    final.push({ ...r, place: tie ? final[i - 1].place : i + 1 });
  });
  s.final = final;
  s.endedAt = now;
  s.phase = { k: 'over', reason };
  log(s, -1, `Game over: ${reason}.`, now);
}

export const places = (s: GameState) => s.final?.map(f => ({ seat: f.seat, place: f.place, total: f.total })) ?? [];
export const handPoints = (h: Card[]) => h.reduce((a, c) => a + cardPoints(c), 0);
