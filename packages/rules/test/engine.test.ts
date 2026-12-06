import { describe, expect, it } from 'vitest';
import {
  CASUAL_DEFAULT, OFFICIAL, apply, botAction, buildDeck, canAct, cardPoints, createGame, fits, ladderFor, sanitizeTable, viewFor,
  type BotLevel, type Card, type GameState, type Rules,
} from '../src/index.js';

function rng(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const game = (rules: Partial<Rules> = {}, n = 4, levels: BotLevel[] = [0, 1, 2, 3], seed = 7) =>
  createGame({ rules: { ...OFFICIAL, ...rules }, players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, bot: true, level: levels[i % levels.length] })), seed });

const total = (s: GameState) => s.deck.length + s.pile.length + s.players.reduce((a, p) => a + p.hand.length, 0);

function playOut(s: GameState, r = rng(1), maxMoves = 20000) {
  const size = total(s);
  const ids = new Set<number>();
  let moves = 0;
  while (s.phase.k !== 'over' && moves++ < maxMoves) {
    const seat = s.phase.k === 'roundEnd' ? s.phase.ready.findIndex(x => !x) : s.cur;
    const a = botAction(s, s.players[seat].level, seat, r);
    expect(a, `no move in ${s.phase.k}`).toBeTruthy();
    const res = apply(s, seat, a!);
    expect(res, JSON.stringify(a)).toEqual({ ok: true });
    if (s.phase.k !== 'over' && s.phase.k !== 'roundEnd') {
      expect(total(s)).toBe(size);
      ids.clear();
      for (const c of [...s.deck, ...s.pile, ...s.players.flatMap(p => p.hand)]) { expect(ids.has(c.id)).toBe(false); ids.add(c.id); }
    }
  }
  expect(s.phase.k).toBe('over');
  return s;
}

describe('deck', () => {
  it('has the official 108 cards, or 112 with the modern extras', () => {
    const d = buildDeck({ deck112: false });
    expect(d).toHaveLength(108);
    expect(d.filter(c => c.c === 'r')).toHaveLength(25);
    expect(d.filter(c => c.c === 'r' && c.k === 'n' && c.v === 0)).toHaveLength(1);
    expect(d.filter(c => c.c === 'b' && c.k === 'n' && c.v === 5)).toHaveLength(2);
    expect(d.filter(c => c.k === 'wd4')).toHaveLength(4);
    expect(d.filter(c => c.k === 'wild')).toHaveLength(4);
    expect(d.filter(c => c.k === 'd2')).toHaveLength(8);
    const m = buildDeck({ deck112: true });
    expect(m).toHaveLength(112);
    expect(m.filter(c => c.k === 'shuffle')).toHaveLength(1);
    expect(m.filter(c => c.k === 'swap')).toHaveLength(3);
  });
  it('scores numbers at face value, actions 20, wilds 50', () => {
    expect(cardPoints({ c: 'r', k: 'n', v: 7 })).toBe(7);
    expect(cardPoints({ c: 'g', k: 'skip' })).toBe(20);
    expect(cardPoints({ c: 'w', k: 'wd4' })).toBe(50);
  });
});

describe('setup', () => {
  it('deals 7 each and starts on a number card', () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = game({}, 4, [1], seed);
      expect(s.players.every(p => p.hand.length === 7)).toBe(true);
      expect(s.pile[0].k).toBe('n');
      expect(total(s)).toBe(108);
    }
  });
  it('ranks only official rules, by table size', () => {
    expect(ladderFor({ ...OFFICIAL, players: 2 })).toBe('duel');
    expect(ladderFor({ ...OFFICIAL, players: 4 })).toBe('table');
    expect(ladderFor({ ...OFFICIAL, players: 7 })).toBe('party');
    expect(ladderFor({ ...CASUAL_DEFAULT, players: 4 })).toBeNull();
    expect(ladderFor({ ...OFFICIAL, stack: true, players: 4 })).toBeNull();
    expect(sanitizeTable({ players: 40, target: 99 })).toMatchObject({ players: 10, target: 0 });
  });
});

/** Put exact cards in hands and on the pile. */
function rig(s: GameState, hands: Partial<Card>[][], topCard: Partial<Card>, color?: string) {
  let id = 1000;
  const mk = (c: Partial<Card>) => ({ id: id++, c: 'r', k: 'n', v: 1, ...c }) as Card;
  s.players.forEach((p, i) => { p.hand = (hands[i] ?? [{ c: 'g', k: 'n', v: 9 }, { c: 'g', k: 'n', v: 8 }]).map(mk); });
  s.pile = [mk(topCard)];
  s.color = (color ?? s.pile[0].c) as any;
  s.cur = 0; s.dir = 1; s.phase = { k: 'turn' };
  return s;
}

describe('turn rules', () => {
  it('matches colour, number or symbol; wilds go on anything', () => {
    const s = rig(game(), [[{ c: 'b', k: 'n', v: 5 }, { c: 'r', k: 'n', v: 2 }, { c: 'y', k: 'skip' }, { c: 'w', k: 'wild' }, { c: 'g', k: 'n', v: 4 }]], { c: 'r', k: 'n', v: 5 });
    const h = s.players[0].hand;
    expect(fits(s, h[0])).toBe(true); // same number
    expect(fits(s, h[1])).toBe(true); // same colour
    expect(fits(s, h[2])).toBe(false);
    expect(fits(s, h[3])).toBe(true);
    expect(fits(s, h[4])).toBe(false);
    expect(apply(s, 0, { t: 'play', card: h[4].id }).ok).toBe(false);
    expect(apply(s, 0, { t: 'play', card: h[3].id }).ok).toBe(false); // no colour picked
    expect(apply(s, 0, { t: 'play', card: h[3].id, color: 'b' })).toEqual({ ok: true });
    expect(s.color).toBe('b');
    expect(s.cur).toBe(1);
  });

  it('skip, reverse and draw two', () => {
    let s = rig(game(), [[{ c: 'r', k: 'skip' }, { c: 'r', k: 'n', v: 1 }]], { c: 'r', k: 'n', v: 3 });
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id });
    expect(s.cur).toBe(2);
    s = rig(game(), [[{ c: 'r', k: 'rev' }, { c: 'r', k: 'n', v: 1 }]], { c: 'r', k: 'n', v: 3 });
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id });
    expect(s.dir).toBe(-1);
    expect(s.cur).toBe(3);
    s = rig(game({}, 2, [1]), [[{ c: 'r', k: 'rev' }, { c: 'r', k: 'n', v: 1 }]], { c: 'r', k: 'n', v: 3 });
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id });
    expect(s.cur).toBe(0); // two players: Reverse acts as Skip
    s = rig(game(), [[{ c: 'r', k: 'd2' }, { c: 'r', k: 'n', v: 1 }]], { c: 'r', k: 'n', v: 3 });
    const before = s.players[1].hand.length;
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id });
    expect(s.players[1].hand.length).toBe(before + 2);
    expect(s.cur).toBe(2);
  });

  it('draw one, then play it or keep it', () => {
    const s = rig(game(), [[{ c: 'g', k: 'n', v: 1 }]], { c: 'r', k: 'n', v: 3 });
    s.deck.unshift({ id: 1, c: 'r', k: 'n', v: 8 });
    apply(s, 0, { t: 'draw' });
    expect(s.phase).toEqual({ k: 'drawn', card: 1 });
    expect(apply(s, 0, { t: 'play', card: s.players[0].hand[0].id }).ok).toBe(false);
    expect(apply(s, 0, { t: 'play', card: 1 })).toEqual({ ok: true });
    const t = rig(game(), [[{ c: 'g', k: 'n', v: 1 }]], { c: 'r', k: 'n', v: 3 });
    t.deck.unshift({ id: 1, c: 'b', k: 'n', v: 8 });
    apply(t, 0, { t: 'draw' });
    expect(t.cur).toBe(1); // drew a card that does not fit: turn over
  });

  it('Wild +4 challenge: a bluff costs the player 4, a legal +4 costs the challenger 6', () => {
    let s = rig(game(), [[{ c: 'w', k: 'wd4' }, { c: 'r', k: 'n', v: 1 }, { c: 'g', k: 'n', v: 1 }]], { c: 'r', k: 'n', v: 3 });
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id, color: 'b' });
    expect(s.phase).toMatchObject({ k: 'challenge', from: 0, prev: 'r' });
    expect(canAct(s, 1)).toBe(true);
    expect(viewFor(s, 1)).not.toHaveProperty('wd4Legal');
    apply(s, 1, { t: 'challenge', yes: true });
    expect(s.players[0].hand.length).toBe(6); // bluff: 2 + 4
    expect(s.cur).toBe(1);
    expect(s.phase.k).toBe('turn');

    s = rig(game(), [[{ c: 'w', k: 'wd4' }, { c: 'g', k: 'n', v: 1 }, { c: 'g', k: 'n', v: 2 }]], { c: 'r', k: 'n', v: 3 });
    const h1 = s.players[1].hand.length;
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id, color: 'b' });
    apply(s, 1, { t: 'challenge', yes: true });
    expect(s.players[1].hand.length).toBe(h1 + 6);
    expect(s.cur).toBe(2);

    s = rig(game(), [[{ c: 'w', k: 'wd4' }, { c: 'g', k: 'n', v: 1 }, { c: 'g', k: 'n', v: 2 }]], { c: 'r', k: 'n', v: 3 });
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id, color: 'b' });
    apply(s, 1, { t: 'challenge', yes: false });
    expect(s.players[1].hand.length).toBe(h1 + 4);
    expect(s.cur).toBe(2);
  });

  it('LAST CARD: call it, or get caught for 2', () => {
    let s = rig(game({}, 3, [1]), [[{ c: 'r', k: 'n', v: 4 }, { c: 'g', k: 'n', v: 1 }]], { c: 'r', k: 'n', v: 3 });
    s.players[1].bot = false;
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id });
    expect(s.exposed).toBe(0);
    expect(viewFor(s, 2).players[0].exposed).toBe(true);
    expect(apply(s, 2, { t: 'catch', seat: 0 })).toEqual({ ok: true });
    expect(s.players[0].hand.length).toBe(3);
    s = rig(game({}, 3, [1]), [[{ c: 'r', k: 'n', v: 4 }, { c: 'g', k: 'n', v: 1 }]], { c: 'r', k: 'n', v: 3 });
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id, call: true });
    expect(s.exposed).toBeNull();
    expect(apply(s, 2, { t: 'catch', seat: 0 }).ok).toBe(false);
    s = rig(game({}, 3, [1]), [[{ c: 'r', k: 'n', v: 4 }, { c: 'g', k: 'n', v: 1 }]], { c: 'r', k: 'n', v: 3 });
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id });
    expect(apply(s, 0, { t: 'call' })).toEqual({ ok: true });
    expect(s.players[0].called).toBe(true);
  });

  it('going out on a Draw Two still makes the next player draw, and scores the hands', () => {
    const s = rig(game(), [[{ c: 'r', k: 'd2' }], [{ c: 'g', k: 'n', v: 9 }], [{ c: 'w', k: 'wild' }], [{ c: 'b', k: 'skip' }]], { c: 'r', k: 'n', v: 3 });
    s.deck = [{ id: 1, c: 'y', k: 'n', v: 5 }, { id: 2, c: 'y', k: 'n', v: 6 }, ...s.deck];
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id });
    expect(s.phase.k).toBe('over');
    expect(s.final![0]).toMatchObject({ seat: 0, place: 1, total: 9 + 5 + 6 + 50 + 20 });
  });

  it('stacking passes the pile on and turns off challenges', () => {
    const s = rig(game({ stack: true }), [[{ c: 'r', k: 'd2' }, { c: 'g', k: 'n', v: 1 }], [{ c: 'b', k: 'd2' }, { c: 'g', k: 'n', v: 2 }], [{ c: 'g', k: 'n', v: 3 }, { c: 'g', k: 'n', v: 4 }]], { c: 'r', k: 'n', v: 3 });
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id });
    expect(s.pending).toBe(2);
    expect(s.cur).toBe(1);
    apply(s, 1, { t: 'play', card: s.players[1].hand[0].id, call: true });
    expect(s.pending).toBe(4);
    expect(s.cur).toBe(2);
    expect(apply(s, 2, { t: 'play', card: s.players[2].hand[0].id }).ok).toBe(false);
    apply(s, 2, { t: 'draw' });
    expect(s.players[2].hand.length).toBe(6);
    expect(s.cur).toBe(3);
  });

  it('seven-O swaps and passes hands', () => {
    const s = rig(game({ sevenO: true }), [[{ c: 'r', k: 'n', v: 7 }, { c: 'g', k: 'n', v: 1 }, { c: 'g', k: 'n', v: 2 }], [{ c: 'b', k: 'n', v: 9 }]], { c: 'r', k: 'n', v: 3 });
    expect(apply(s, 0, { t: 'play', card: s.players[0].hand[0].id }).ok).toBe(false);
    apply(s, 0, { t: 'play', card: s.players[0].hand[0].id, target: 1 });
    expect(s.players[0].hand.map(c => c.v)).toEqual([9]);
    expect(s.players[1].hand.map(c => c.v)).toEqual([1, 2]);
  });

  it('jump-in with the exact same card', () => {
    const s = rig(game({ jumpIn: true }), [[{ c: 'g', k: 'n', v: 1 }, { c: 'g', k: 'n', v: 2 }], [{ c: 'b', k: 'n', v: 9 }, { c: 'b', k: 'n', v: 8 }], [{ c: 'r', k: 'n', v: 3 }, { c: 'y', k: 'n', v: 3 }, { c: 'g', k: 'n', v: 4 }]], { c: 'r', k: 'n', v: 3 });
    expect(viewFor(s, 2).you!.playable).toContain(s.players[2].hand[0].id);
    expect(apply(s, 2, { t: 'play', card: s.players[2].hand[1].id }).ok).toBe(false);
    expect(apply(s, 2, { t: 'play', card: s.players[2].hand[0].id })).toEqual({ ok: true });
    expect(s.cur).toBe(3);
  });

  it('hides other hands from each seat and from spectators', () => {
    const s = game();
    const v = viewFor(s, 1);
    expect(v.you!.hand).toHaveLength(7);
    expect(JSON.stringify(v.players)).not.toContain('"hand"');
    expect(viewFor(s, null).you).toBeNull();
  });
});

describe('full games', { timeout: 60000 }, () => {
  for (const [name, rules] of [
    ['official', {}], ['race to 500', { target: 500 }], ['house rules', { stack: true, sevenO: true, jumpIn: true, drawToPlay: true, deck112: true, target: 250 }],
  ] as [string, Partial<Rules>][]) {
    it(`bots finish ${name} games with 2 to 10 players without losing a card`, () => {
      for (let n = 2; n <= 10; n += 2) for (let seed = 1; seed <= 4; seed++) {
        const s = playOut(game(rules, n, [0, 1, 2, 3], seed * 31 + n), rng(seed));
        expect(s.final).toHaveLength(n);
        expect(s.final!.filter(f => f.place === 1).length).toBeGreaterThan(0);
        if (rules.target) expect(Math.max(...s.players.map(p => p.score))).toBeGreaterThanOrEqual(rules.target);
      }
    });
  }

  it('Expert beats Easy more often than not', () => {
    let wins = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const s = playOut(game({}, 2, seed % 2 ? [3, 0] : [0, 3], seed), rng(seed));
      const expert = seed % 2 ? 0 : 1;
      if (s.final!.find(f => f.seat === expert)!.place === 1) wins++;
    }
    expect(wins).toBeGreaterThan(60);
  });
});
