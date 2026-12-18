// Built by car/build.mjs from car/src (npm run build:car). Do not edit.
"use strict";
(() => {
  // packages/rules/src/types.ts
  var COLORS = ["r", "y", "g", "b"];
  var COLOR_NAME = { r: "Red", y: "Yellow", g: "Green", b: "Blue", w: "Wild" };
  var KIND_NAME = { n: "", skip: "Skip", rev: "Reverse", d2: "Draw Two", wild: "Wild", wd4: "Wild +4", shuffle: "Wild Shuffle Hands", swap: "Wild Swap Hands" };
  function cardName(c) {
    if (c.c === "w") return KIND_NAME[c.k];
    return `${COLOR_NAME[c.c]} ${c.k === "n" ? String(c.v) : KIND_NAME[c.k]}`;
  }
  function cardPoints(c) {
    if (c.k === "n") return c.v ?? 0;
    if (c.k === "wild" || c.k === "wd4") return 50;
    if (c.k === "shuffle" || c.k === "swap") return 40;
    return 20;
  }

  // packages/rules/src/modes.ts
  var RULE_KEYS = ["stack", "sevenO", "jumpIn", "drawToPlay", "deck112", "target"];
  var OFFICIAL = { stack: false, sevenO: false, jumpIn: false, drawToPlay: false, deck112: false, target: 0 };
  var CASUAL_DEFAULT = { ...OFFICIAL, target: 500 };
  var LADDERS = {
    duel: { label: "Duel", desc: "One on one", min: 2, max: 2, quick: 2 },
    table: { label: "Table", desc: "3 or 4 players", min: 3, max: 4, quick: 4 },
    party: { label: "Party", desc: "5 to 10 players", min: 5, max: 10, quick: 6 }
  };
  var PRESETS = Object.fromEntries(
    Object.keys(LADDERS).map((k) => [k, { label: LADDERS[k].label, desc: LADDERS[k].desc, players: LADDERS[k].quick, rules: OFFICIAL }])
  );
  var isOfficial = (r) => RULE_KEYS.every((k) => r[k] === OFFICIAL[k]);
  function ladderForPlayers(n) {
    return n <= 2 ? "duel" : n <= 4 ? "table" : "party";
  }
  function ladderFor(r) {
    return isOfficial(r) ? ladderForPlayers(r.players) : null;
  }

  // packages/rules/src/engine.ts
  var fail = (error) => ({ ok: false, error });
  var OK = { ok: true };
  var MAX_TURNS = 2e3;
  function rand(s) {
    s.rng = s.rng + 1831565813 | 0;
    let t = s.rng;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  function shuffle(s, a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand(s) * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function buildDeck(rules) {
    let id = 0;
    const d = [];
    for (const c of COLORS) {
      d.push({ id: id++, c, k: "n", v: 0 });
      for (let v = 1; v <= 9; v++) for (let n = 0; n < 2; n++) d.push({ id: id++, c, k: "n", v });
      for (const k of ["skip", "rev", "d2"]) for (let n = 0; n < 2; n++) d.push({ id: id++, c, k });
    }
    for (let n = 0; n < 4; n++) {
      d.push({ id: id++, c: "w", k: "wild" });
      d.push({ id: id++, c: "w", k: "wd4" });
    }
    if (rules.deck112) {
      d.push({ id: id++, c: "w", k: "shuffle" });
      for (let n = 0; n < 3; n++) d.push({ id: id++, c: "w", k: "swap" });
    }
    return d;
  }
  var emptyStats = () => ({ cardsPlayed: 0, drawn: 0, wilds: 0, actions: 0, plus4: 0, challengesWon: 0, challengesLost: 0, caught: 0, caughtOthers: 0, calls: 0, roundsWon: 0 });
  function createGame(o, now = Date.now()) {
    const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
    const s = {
      rules: o.rules,
      ladder: o.ladder === void 0 ? ladderFor({ ...o.rules, players: o.players.length }) : o.ladder,
      seed,
      rng: seed,
      players: o.players.map((p) => ({ ...p, hand: [], score: 0, called: false })),
      deck: [],
      pile: [],
      color: "r",
      dir: 1,
      cur: 0,
      dealer: 0,
      phase: { k: "turn" },
      pending: 0,
      pendingKind: null,
      wd4Legal: true,
      exposed: null,
      round: 0,
      turns: 0,
      seq: 0,
      events: [],
      log: [],
      rounds: [],
      stats: o.players.map(emptyStats),
      startedAt: now,
      endedAt: null,
      final: null
    };
    s.dealer = Math.floor(rand(s) * s.players.length);
    deal(s, now);
    return s;
  }
  function deal(s, now) {
    s.round++;
    s.turns = 0;
    s.deck = shuffle(s, buildDeck(s.rules));
    s.pile = [];
    s.dir = 1;
    s.pending = 0;
    s.pendingKind = null;
    s.exposed = null;
    for (const p of s.players) {
      p.hand = s.deck.splice(0, 7);
      p.called = false;
    }
    let top2 = s.deck.shift();
    while (top2.k !== "n") {
      s.deck.splice(Math.floor(rand(s) * s.deck.length), 0, top2);
      top2 = s.deck.shift();
    }
    s.pile.push(top2);
    s.color = top2.c;
    s.cur = (s.dealer + 1) % s.players.length;
    s.phase = { k: "turn" };
    event(s, { k: "deal" });
    log(s, -1, `Round ${s.round}: 7 cards each. ${cardName(top2)} starts. ${s.players[s.cur].name} goes first.`, now);
  }
  function event(s, e) {
    s.events.push({ ...e, seq: ++s.seq });
    if (s.events.length > 40) s.events.shift();
  }
  function log(s, seat, text, now = Date.now()) {
    s.log.push({ at: now, seat, text });
    if (s.log.length > 200) s.log.shift();
  }
  var top = (s) => s.pile[s.pile.length - 1];
  var nextSeat = (s, from, steps = 1) => {
    const n = s.players.length;
    return ((from + s.dir * steps) % n + n) % n;
  };
  function fits(s, c) {
    const t = top(s);
    if (c.c === "w") return true;
    if (c.c === s.color) return true;
    if (t.c === "w") return false;
    if (c.k === "n") return t.k === "n" && c.v === t.v;
    return c.k === t.k;
  }
  var stacks = (s, c) => s.pending > 0 && c.k === s.pendingKind;
  var wd4Legal = (s, seat) => !s.players[seat].hand.some((c) => c.c === s.color);
  function playable(s, seat) {
    const p = s.players[seat];
    if (s.phase.k === "drawn" && seat === s.cur) return p.hand.filter((c) => c.id === s.phase.card && fits(s, c));
    if (s.phase.k !== "turn" || seat !== s.cur) return [];
    if (s.pending > 0) return p.hand.filter((c) => stacks(s, c));
    return p.hand.filter((c) => fits(s, c));
  }
  function canJump(s, seat, c) {
    if (!s.rules.jumpIn || s.phase.k !== "turn" || s.pending > 0 || seat === s.cur) return false;
    const t = top(s);
    return c.c !== "w" && c.c === t.c && c.k === t.k && c.v === t.v;
  }
  function canAct(s, seat) {
    if (s.phase.k === "over") return false;
    if (s.phase.k === "roundEnd") return !s.phase.ready[seat];
    return seat === s.cur;
  }
  function drawCards(s, seat, n) {
    const got = [];
    for (let i = 0; i < n; i++) {
      if (!s.deck.length) {
        const keep = s.pile.pop();
        s.deck = shuffle(s, s.pile);
        s.pile = [keep];
        if (s.deck.length) log(s, -1, "The draw pile ran out: the discards were shuffled into a new one.");
      }
      if (!s.deck.length) break;
      got.push(s.deck.shift());
    }
    const p = s.players[seat];
    p.hand.push(...got);
    if (p.hand.length > 1) p.called = false;
    if (s.exposed === seat && p.hand.length > 1) s.exposed = null;
    s.stats[seat].drawn += got.length;
    if (got.length) event(s, { k: "draw", seat, n: got.length });
    return got;
  }
  function closeWindow(s, actorSeat) {
    const x = s.exposed;
    if (x === null) return;
    s.exposed = null;
    const p = s.players[x], a = s.players[actorSeat];
    if (x === actorSeat || p.called || p.hand.length !== 1) return;
    if (a.bot && rand(s) < [0.3, 0.6, 0.85, 1][a.level]) {
      drawCards(s, x, 2);
      s.stats[x].caught++;
      s.stats[actorSeat].caughtOthers++;
      event(s, { k: "caught", seat: x, by: actorSeat });
      log(s, actorSeat, `${a.name} caught ${p.name} without a LAST CARD call: +2 cards.`);
    }
  }
  function endTurn(s, next) {
    s.cur = next;
    s.phase = { k: "turn" };
    s.turns++;
    if (s.turns >= MAX_TURNS) {
      let best = 0, bp = Infinity;
      s.players.forEach((p, i) => {
        const pts = p.hand.reduce((a, c) => a + cardPoints(c), 0);
        if (pts < bp) {
          bp = pts;
          best = i;
        }
      });
      log(s, -1, "This round has gone on very long: the player with the fewest points in hand takes it.");
      endRound(s, best, Date.now());
    }
  }
  function apply(s, seat, a, now = Date.now()) {
    if (s.phase.k === "over") return fail("The game is over");
    const p = s.players[seat];
    if (!p) return fail("No such seat");
    switch (a?.t) {
      case "call": {
        if (p.hand.length === 1 && !p.called) {
          p.called = true;
          if (s.exposed === seat) s.exposed = null;
          s.stats[seat].calls++;
          event(s, { k: "call", seat });
          log(s, seat, `${p.name} called LAST CARD!`, now);
          return OK;
        }
        return fail("You can call LAST CARD when you are down to one card");
      }
      case "catch": {
        const x = Number(a.seat);
        if (x === seat || s.exposed !== x || s.players[x].called || s.players[x].hand.length !== 1) return fail("Too late to catch them");
        s.exposed = null;
        drawCards(s, x, 2);
        s.stats[x].caught++;
        s.stats[seat].caughtOthers++;
        event(s, { k: "caught", seat: x, by: seat });
        log(s, seat, `${p.name} caught ${s.players[x].name} without a LAST CARD call: +2 cards.`, now);
        return OK;
      }
      case "next": {
        if (s.phase.k !== "roundEnd") return fail("Nothing to continue");
        s.phase.ready[seat] = true;
        if (s.phase.ready.every(Boolean)) {
          s.dealer = (s.dealer + 1) % s.players.length;
          deal(s, now);
        }
        return OK;
      }
      case "play":
        return play(s, seat, a, now);
      case "draw": {
        if (seat !== s.cur || s.phase.k !== "turn") return fail("It is not your turn");
        closeWindow(s, seat);
        if (s.pending > 0) {
          const n2 = s.pending;
          s.pending = 0;
          s.pendingKind = null;
          drawCards(s, seat, n2);
          log(s, seat, `${p.name} took the stack: +${n2} cards.`, now);
          endTurn(s, nextSeat(s, seat));
          return OK;
        }
        let card;
        let n = 0;
        do {
          card = drawCards(s, seat, 1)[0];
          if (card) n++;
        } while (card && s.rules.drawToPlay && !fits(s, card));
        if (card && fits(s, card)) {
          s.phase = { k: "drawn", card: card.id };
          log(s, seat, `${p.name} drew ${n > 1 ? `${n} cards` : "a card"}${p.bot ? "" : ""}.`, now);
          return OK;
        }
        log(s, seat, n ? `${p.name} drew ${n > 1 ? `${n} cards` : "a card"}.` : `${p.name} could not draw (no cards left) and passes.`, now);
        endTurn(s, nextSeat(s, seat));
        return OK;
      }
      case "keep": {
        if (seat !== s.cur || s.phase.k !== "drawn") return fail("Nothing to keep");
        log(s, seat, `${p.name} kept the card.`, now);
        endTurn(s, nextSeat(s, seat));
        return OK;
      }
      case "challenge": {
        if (seat !== s.cur || s.phase.k !== "challenge") return fail("Nothing to challenge");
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
          s.phase = { k: "turn" };
        } else {
          drawCards(s, seat, 6);
          s.stats[seat].challengesLost++;
          log(s, seat, `${p.name} challenged, but ${f.name}'s +4 was legal. ${p.name} draws 6 and loses the turn.`, now);
          endTurn(s, nextSeat(s, seat));
        }
        return OK;
      }
      default:
        return fail("Unknown move");
    }
  }
  function play(s, seat, a, now) {
    const p = s.players[seat];
    const card = p.hand.find((c) => c.id === Number(a.card));
    if (!card) return fail("That card is not in your hand");
    let jump = false;
    if (seat !== s.cur) {
      if (!canJump(s, seat, card)) return fail("It is not your turn");
      jump = true;
    } else if (s.phase.k === "drawn") {
      if (card.id !== s.phase.card) return fail("You can only play the card you just drew");
      if (!fits(s, card)) return fail("That card does not fit");
    } else if (s.phase.k === "turn") {
      if (s.pending > 0) {
        if (!stacks(s, card)) return fail(`Stack a ${s.pendingKind === "d2" ? "Draw Two" : "Wild +4"} or take the cards`);
      } else if (!fits(s, card)) return fail(`${cardName(card)} does not match ${COLOR_NAME[s.color]} or ${cardName(top(s))}`);
    } else return fail("Finish the current choice first");
    const wild = card.c === "w";
    const color = a.color;
    if (wild && !COLORS.includes(color)) return fail("Pick a colour for your wild");
    const needsTarget = card.k === "swap" || s.rules.sevenO && card.k === "n" && card.v === 7;
    const target = Number(a.target);
    if (needsTarget && (!Number.isInteger(target) || target === seat || !s.players[target])) return fail("Pick a player to swap hands with");
    closeWindow(s, seat);
    const legal4 = wd4Legal(s, seat);
    const prevColor = s.color;
    p.hand.splice(p.hand.indexOf(card), 1);
    s.pile.push(card);
    s.color = wild ? color : card.c;
    const st = s.stats[seat];
    st.cardsPlayed++;
    if (wild) st.wilds++;
    if (card.k !== "n") st.actions++;
    if (card.k === "wd4") st.plus4++;
    if (jump) s.cur = seat;
    event(s, { k: "play", seat, card, jump: jump || void 0 });
    let text = `${p.name} ${jump ? "jumped in with" : "played"} ${cardName(card)}${wild ? ` and picked ${COLOR_NAME[s.color]}` : ""}`;
    if (p.hand.length === 1) {
      p.called = !!a.call;
      if (p.called) {
        st.calls++;
        event(s, { k: "call", seat });
        text += " and called LAST CARD!";
      } else s.exposed = seat;
    } else p.called = false;
    const n = s.players.length;
    if (p.hand.length === 0) {
      const t = nextSeat(s, seat);
      const extra = s.pending + (card.k === "d2" ? 2 : card.k === "wd4" ? 4 : 0);
      if (extra) {
        drawCards(s, t, extra);
        text += `. ${s.players[t].name} draws ${extra}`;
      }
      s.pending = 0;
      s.pendingKind = null;
      log(s, seat, text + ".", now);
      endRound(s, seat, now);
      return OK;
    }
    switch (card.k) {
      case "skip": {
        const t = nextSeat(s, seat);
        text += `. ${s.players[t].name} is skipped`;
        log(s, seat, text + ".", now);
        endTurn(s, nextSeat(s, seat, 2));
        return OK;
      }
      case "rev": {
        if (n === 2) {
          text += ". With two players it acts as a Skip";
          log(s, seat, text + ".", now);
          endTurn(s, seat);
          return OK;
        }
        s.dir = s.dir === 1 ? -1 : 1;
        text += ". Direction flips";
        log(s, seat, text + ".", now);
        endTurn(s, nextSeat(s, seat));
        return OK;
      }
      case "d2":
      case "wd4": {
        const t = nextSeat(s, seat), amt = card.k === "d2" ? 2 : 4;
        if (s.rules.stack) {
          s.pending += amt;
          s.pendingKind = card.k;
          text += `. ${s.players[t].name} must stack or take ${s.pending}`;
          log(s, seat, text + ".", now);
          endTurn(s, t);
          return OK;
        }
        if (card.k === "d2") {
          drawCards(s, t, 2);
          text += `. ${s.players[t].name} draws 2 and loses the turn`;
          log(s, seat, text + ".", now);
          endTurn(s, nextSeat(s, seat, 2));
          return OK;
        }
        s.wd4Legal = legal4;
        log(s, seat, text + ".", now);
        endTurn(s, t);
        if (s.phase.k === "turn") s.phase = { k: "challenge", from: seat, prev: prevColor };
        return OK;
      }
      case "shuffle": {
        const all = s.players.flatMap((q) => q.hand);
        s.players.forEach((q) => {
          q.hand = [];
          q.called = false;
        });
        shuffle(s, all);
        let i = nextSeat(s, seat);
        for (const c of all) {
          s.players[i].hand.push(c);
          i = nextSeat(s, i);
        }
        s.exposed = null;
        event(s, { k: "swap", seats: s.players.map((_, j) => j) });
        text += ". All hands are shuffled and dealt out again";
        break;
      }
      case "swap": {
        const q = s.players[target];
        [p.hand, q.hand] = [q.hand, p.hand];
        p.called = false;
        q.called = false;
        s.exposed = null;
        event(s, { k: "swap", seats: [seat, target] });
        text += `. ${p.name} swaps hands with ${q.name}`;
        break;
      }
      case "n": {
        if (s.rules.sevenO && card.v === 7) {
          const q = s.players[target];
          [p.hand, q.hand] = [q.hand, p.hand];
          p.called = false;
          q.called = false;
          s.exposed = null;
          event(s, { k: "swap", seats: [seat, target] });
          text += `. Seven: swaps hands with ${q.name}`;
        } else if (s.rules.sevenO && card.v === 0) {
          const hands = s.players.map((q) => q.hand);
          s.players.forEach((q, i) => {
            q.hand = hands[nextSeat(s, i, -1)];
            q.called = false;
          });
          s.exposed = null;
          event(s, { k: "swap", seats: s.players.map((_, j) => j) });
          text += `. Zero: every hand passes ${s.dir === 1 ? "left" : "right"}`;
        }
        break;
      }
    }
    log(s, seat, text + ".", now);
    endTurn(s, nextSeat(s, seat));
    return OK;
  }
  function endRound(s, winner, now) {
    const hands = s.players.map((p, i) => ({ seat: i, cards: p.hand.slice(), points: p.hand.reduce((a, c) => a + cardPoints(c), 0) }));
    const points = hands.reduce((a, h) => a + (h.seat === winner ? 0 : h.points), 0);
    s.players[winner].score += points;
    s.stats[winner].roundsWon++;
    s.rounds.push({ round: s.round, winner, points, hands });
    s.exposed = null;
    const w = s.players[winner];
    log(s, winner, `${w.name} went out and scores ${points}${s.rules.target ? ` (${w.score} of ${s.rules.target})` : ""}.`, now);
    if (!s.rules.target) return finish(s, `${w.name} went out first`, now);
    if (w.score >= s.rules.target) return finish(s, `${w.name} reached ${s.rules.target} points`, now);
    s.phase = { k: "roundEnd", winner, points, ready: s.players.map((p) => p.bot) };
    if (s.phase.ready.every(Boolean)) {
      s.dealer = (s.dealer + 1) % s.players.length;
      deal(s, now);
    }
  }
  function finish(s, reason, now = Date.now()) {
    const last = s.rounds[s.rounds.length - 1];
    const rows = s.players.map((p, i) => ({
      seat: i,
      total: s.rules.target ? p.score : last?.winner === i ? last.points : 0,
      left: p.hand.reduce((a, c) => a + cardPoints(c), 0),
      cardsLeft: p.hand.length,
      roundsWon: s.stats[i].roundsWon
    }));
    const key = (r) => s.rules.target ? [-r.total, r.left] : [last?.winner === r.seat ? 0 : 1, r.left];
    const sorted = [...rows].sort((a, b) => {
      const ka = key(a), kb = key(b);
      return ka[0] - kb[0] || ka[1] - kb[1];
    });
    const final = [];
    sorted.forEach((r, i) => {
      const prev = sorted[i - 1];
      const tie = prev && key(prev).join() === key(r).join();
      final.push({ ...r, place: tie ? final[i - 1].place : i + 1 });
    });
    s.final = final;
    s.endedAt = now;
    s.phase = { k: "over", reason };
    log(s, -1, `Game over: ${reason}.`, now);
  }

  // packages/rules/src/bots.ts
  var FORGET = { 0: 0.35, 1: 0.15, 2: 0.05, 3: 0 };
  function botAction(s, level, seat = s.cur, rnd = Math.random) {
    if (!canAct(s, seat)) return null;
    const ph = s.phase;
    if (ph.k === "roundEnd") return { t: "next" };
    if (ph.k === "challenge") return { t: "challenge", yes: wantsChallenge(s, seat, level, rnd) };
    const p = s.players[seat];
    const call = () => p.hand.length === 2 && rnd() >= FORGET[level];
    if (ph.k === "drawn") {
      const c2 = p.hand.find((x) => x.id === ph.card);
      if (!c2 || !fits(s, c2) || c2.k === "wd4" && !wd4Legal(s, seat) || level === 0 && rnd() < 0.4) return { t: "keep" };
      return playMove(s, seat, level, c2, call(), rnd);
    }
    if (ph.k !== "turn") return null;
    let opts = playable(s, seat);
    if (s.pending > 0) {
      const st = opts.filter((c2) => stacks(s, c2));
      if (st.length && (level > 0 || rnd() < 0.7)) return playMove(s, seat, level, st[0], call(), rnd);
      return { t: "draw" };
    }
    if (!wd4Legal(s, seat) && !(level === 3 && rnd() < 0.1)) opts = opts.filter((c2) => c2.k !== "wd4");
    if (!opts.length) return { t: "draw" };
    const c = choose(s, seat, level, opts, rnd);
    return playMove(s, seat, level, c, call(), rnd);
  }
  function playMove(s, seat, level, c, call, rnd) {
    const a = { t: "play", card: c.id, call };
    if (c.c === "w") a.color = pickColor(s, seat, level, c, rnd);
    if (c.k === "swap" || s.rules.sevenO && c.k === "n" && c.v === 7) a.target = pickTarget(s, seat, level, rnd);
    return a;
  }
  function choose(s, seat, level, opts, rnd) {
    if (level === 0) return opts[Math.floor(rnd() * opts.length)];
    const p = s.players[seat];
    const next = s.players[nextSeat(s, seat)];
    const threat = next.hand.length <= 2;
    const anyLow = s.players.some((q, i) => i !== seat && q.hand.length <= 3);
    let best = opts[0], bs = -Infinity;
    for (const c of opts) {
      let sc = rnd() * 2;
      const same = p.hand.filter((x) => x.c === c.c).length;
      if (c.c !== "w") sc += 10 + same * 2;
      if (c.k === "n") sc += (c.v ?? 0) / 3;
      if (level >= 2) {
        if (threat && (c.k === "skip" || c.k === "d2" || c.k === "wd4")) sc += 30;
        if (c.c === "w" && !threat && p.hand.length > 2) sc -= 15;
        if (c.k !== "n" && c.c !== "w") sc += 3;
        if (c.k === "swap" || s.rules.sevenO && c.k === "n" && c.v === 7) sc += p.hand.length > Math.min(...s.players.filter((_, i) => i !== seat).map((q) => q.hand.length)) + 1 ? 25 : -25;
      }
      if (level === 3) {
        if (anyLow) sc += cardPoints(c) / 4;
        if (c.k === "wd4" && !threat) sc -= 20;
        if (c.c !== "w" && c.c !== s.color && threat) sc += 4;
      }
      if (sc > bs) {
        bs = sc;
        best = c;
      }
    }
    return best;
  }
  function pickColor(s, seat, level, played, rnd = Math.random) {
    if (level === 0) return COLORS[Math.floor(rnd() * 4)];
    const hand = s.players[seat].hand.filter((c) => c !== played && c.id !== played?.id);
    let best = COLORS[0], m = -1;
    for (const c of COLORS) {
      const k = hand.filter((x) => x.c === c).reduce((a, x) => a + 1 + (x.k !== "n" ? 0.3 : 0), 0) + rnd() * 0.5;
      if (k > m) {
        m = k;
        best = c;
      }
    }
    return best;
  }
  function pickTarget(s, seat, level, rnd) {
    const others = s.players.map((_, i) => i).filter((i) => i !== seat);
    if (level === 0) return others[Math.floor(rnd() * others.length)];
    return others.reduce((a, b) => s.players[b].hand.length < s.players[a].hand.length ? b : a);
  }
  function wantsChallenge(s, seat, level, rnd) {
    const ph = s.phase;
    if (ph.k !== "challenge") return false;
    const fromSize = s.players[ph.from].hand.length + 1;
    if (level === 0) return rnd() < 0.05;
    if (level === 3) return rnd() < Math.min(0.75, 0.1 + fromSize * 0.07);
    return rnd() < [0.05, 0.18, 0.3][level];
  }

  // car/src/kit.ts
  var sdk = () => window.BackseatGames;
  var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  var esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  var $ = (sel) => document.querySelector(sel);
  async function run(game2) {
    const m = await sdk().start();
    const ctx2 = {
      state: m.state ?? game2.create(m),
      seats: m.seats,
      options: m.options || {},
      busy: false,
      save: () => {
        void sdk().save(ctx2.state, game2.status(ctx2.state, ctx2.seats));
      },
      done: async () => {
        if (ctx2.busy) return;
        ctx2.busy = true;
        try {
          for (; ; ) {
            ctx2.save();
            const t = game2.turn(ctx2.state);
            if (t === null) {
              game2.render(ctx2.state, null);
              await sleep(900);
              await sdk().finish(game2.result(ctx2.state));
              return;
            }
            const seat = ctx2.seats[t];
            if (seat.bot) {
              game2.render(ctx2.state, null);
              await sleep(500);
              await game2.bot(ctx2.state, t, seat.level);
              continue;
            }
            game2.render(ctx2.state, null);
            if (!game2.noCover) await sdk().cover(t, game2.coverNote?.(ctx2.state, t));
            game2.render(ctx2.state, t);
            return;
          }
        } finally {
          ctx2.busy = false;
        }
      }
    };
    game2.ready?.(ctx2);
    await ctx2.done();
    return ctx2;
  }
  function seatsBar(seats, turn, extra = () => "") {
    return `<div class="k-seats">${seats.map((s, i) => `<div class="k-seat ${turn === i ? "on" : ""}" style="--sc:${esc(s.color)}">
    <span class="k-dot">${s.bot ? "🤖" : esc(s.name.slice(0, 1).toUpperCase())}</span><span class="k-nm">${esc(s.name)}</span>${extra(i)}</div>`).join("")}</div>`;
  }

  // car/src/main.ts
  var HEX = { r: "#ff4d5e", y: "#ffd23f", g: "#2fcf8a", b: "#3d9bff", w: "#1b1d33" };
  var LEVEL = { easy: 0, normal: 1, hard: 2 };
  var ctx;
  var wildFor = null;
  var callIt = false;
  var sym = (c) => ({ n: String(c.v), skip: "⊘", rev: "⇄", d2: "+2", wild: "★", wd4: "+4", shuffle: "⟳", swap: "⇆" })[c.k];
  var cardHtml = (c, o = {}) => `<button class="lc ${c.c === "w" ? "wild" : ""} ${o.dim ? "dim" : ""} ${o.play ? "can" : ""} ${o.big ? "big" : ""}" ${o.play ? `data-card="${c.id}"` : "disabled"} style="--cc:${HEX[c.c]}" aria-label="${esc(cardName(c))}">
    <span class="corner">${sym(c)}</span><span class="mid">${sym(c)}</span></button>`;
  function render(s, me) {
    const over = s.phase.k === "over";
    const ph = s.phase;
    const p = s.players[s.cur];
    const mine = me !== null ? s.players[me] : null;
    const can = mine && !over ? playable(s, me).filter((c) => (ph.k === "drawn" ? c.id === ph.card : true) && (c.k !== "wd4" || wd4Legal(s, me))) : [];
    const t = top(s);
    let msg = "";
    let actions = "";
    if (over) msg = `<b>${esc(ph.k === "over" ? ph.reason : "")}</b>!`;
    else if (!mine) msg = `${esc(p.name)} is playing…`;
    else if (wildFor !== null) msg = "Pick a colour for your wild card.";
    else if (ph.k === "challenge") {
      msg = `<b>${esc(s.players[ph.from].name)}</b> played a Wild +4 on you! Did they have a ${COLOR_NAME[ph.prev]} card they could have played?`;
      actions = '<button class="bsg-btn" data-ch="1">Challenge!</button><button class="bsg-btn2" data-ch="0">Take 4 cards</button>';
    } else if (ph.k === "drawn") {
      msg = "You drew a card that fits. Play it, or keep it?";
      actions = '<button class="bsg-btn2" id="keep">Keep it</button>';
    } else {
      msg = s.pending ? `Stack a ${s.pendingKind === "d2" ? "Draw Two" : "Wild +4"} or take ${s.pending} cards.` : can.length ? `<b>${esc(p.name)}</b>, play a card that matches ${COLOR_NAME[s.color]} or ${esc(sym(t))}.` : "No card fits. Draw one!";
      actions = `<button class="bsg-btn ${can.length ? "quiet" : ""}" id="draw">${s.pending ? `Take ${s.pending} cards` : "Draw a card"}</button>`;
      if (mine && mine.hand.length === 2 && can.length) actions = `<button class="bsg-btn2 call ${callIt ? "on" : ""}" id="call">📣 ${callIt ? "Last card! ✓" : "Last card!"}</button>` + actions;
    }
    const hand = mine && !over ? mine.hand.map((c) => cardHtml(c, { play: wildFor === null && ph.k !== "challenge" && can.some((x) => x.id === c.id), dim: !can.some((x) => x.id === c.id) })).join("") : "";
    document.body.innerHTML = `
    <div class="k-top"><div class="k-title">🃏 Last Card</div>${seatsBar(ctx.seats, over ? null : s.cur, (i) => `<b>${s.players[i].hand.length}</b>`)}</div>
    <div class="k-main">
      <div class="k-stage">
        <div class="table">
          <div class="pile deck"><span>${s.deck.length}</span></div>
          ${cardHtml(t, { big: true })}
          <div class="now" style="background:${HEX[s.color]}">${COLOR_NAME[s.color]}</div>
        </div>
        ${wildFor !== null ? `<div class="colors">${["r", "y", "g", "b"].map((c) => `<button data-color="${c}" style="background:${HEX[c]}">${COLOR_NAME[c]}</button>`).join("")}</div>` : ""}
        <div class="hand ${mine && mine.hand.length > 15 ? "tighter" : mine && mine.hand.length > 9 ? "tight" : ""}">${hand || (over ? "" : `<div class="hidden-hand">${esc(p.name)} has ${p.hand.length} cards</div>`)}</div>
      </div>
      <div class="k-side">
        <div class="k-msg">${msg}</div>
        <div class="k-log">${s.log.slice(-7).map((l) => `<div>${esc(l.text)}</div>`).join("")}</div>
        <div class="k-actions">${mine && !over ? actions : ""}</div>
      </div>
    </div>`;
    if (me === null) return;
    document.querySelectorAll("[data-card]").forEach((b) => b.addEventListener("click", () => {
      const c = mine.hand.find((x) => x.id === Number(b.dataset.card));
      if (c.c === "w") {
        wildFor = c.id;
        render(s, me);
        return;
      }
      act(me, { t: "play", card: c.id, call: callIt });
    }));
    document.querySelectorAll("[data-color]").forEach((b) => b.addEventListener("click", () => {
      const id = wildFor;
      wildFor = null;
      act(me, { t: "play", card: id, color: b.dataset.color, call: callIt });
    }));
    document.querySelectorAll("[data-ch]").forEach((b) => b.addEventListener("click", () => act(me, { t: "challenge", yes: b.dataset.ch === "1" })));
    $("#draw")?.addEventListener("click", () => act(me, { t: "draw" }));
    $("#keep")?.addEventListener("click", () => act(me, { t: "keep" }));
    $("#call")?.addEventListener("click", () => {
      callIt = !callIt;
      render(s, me);
    });
  }
  async function act(seat, a) {
    if (ctx.busy) return;
    const s = ctx.state;
    const r = apply(s, seat, a);
    if (!r.ok) {
      window.BackseatGames.toast(r.error);
      return;
    }
    if (s.cur === seat && s.phase.k !== "over" && (s.phase.k === "drawn" || s.phase.k === "turn" && a.t === "challenge")) {
      ctx.save();
      render(s, seat);
      return;
    }
    callIt = false;
    ctx.busy = true;
    render(s, null);
    await sleep(900);
    ctx.busy = false;
    await ctx.done();
  }
  var game = {
    ready: (c) => {
      ctx = c;
    },
    create: (m) => createGame({ rules: { ...OFFICIAL }, ladder: null, players: m.seats.map((x) => ({ id: `seat${x.seat}`, name: x.name, bot: x.bot, level: LEVEL[x.level || "normal"] ?? 1 })) }),
    turn: (s) => s.phase.k === "over" ? null : s.cur,
    result(s) {
      const places = s.players.map((_, i) => s.final.find((f) => f.seat === i).place);
      const stats = s.players.map((_, i) => ({ cardsPlayed: s.stats[i].cardsPlayed, drawn: s.stats[i].drawn, cardsLeft: s.players[i].hand.length }));
      return { places, stats, endReason: s.phase.k === "over" ? s.phase.reason : "" };
    },
    status: (s) => `${s.players[s.cur].name}’s turn · ${s.players.map((p) => `${p.name} ${p.hand.length}`).join(", ")} cards`,
    render,
    async bot(s, seat, level) {
      for (let guard = 0; guard < 10 && s.cur === seat && s.phase.k !== "over"; guard++) {
        const a = botAction(s, LEVEL[level || "normal"] ?? 1, seat);
        if (!a || !apply(s, seat, a).ok) {
          if (!apply(s, seat, { t: "draw" }).ok) apply(s, seat, { t: "keep" });
        }
        render(s, null);
        await sleep(1e3);
      }
    },
    coverNote(s, seat) {
      const l = s.log[s.log.length - 1];
      return `${l ? l.text + " " : ""}Pass the screen to ${s.players[seat].name}. No peeking at their cards!`;
    }
  };
  void run(game);
})();
