// Last Card on a car screen: match the colour or the number, first to empty their hand wins.
// Hands are secret: a kid's cards only show after they tap "I'm Milo" on the turn cover.
import { apply, botAction, cardName, COLOR_NAME, createGame, fits, OFFICIAL, playable, top, wd4Legal, type Action, type BotLevel, type Card, type Color, type GameState } from '../../packages/rules/src/index';
import { $, esc, run, seatsBar, sleep, type Ctx, type Game } from './kit';

const HEX: Record<string, string> = { r: '#ff4d5e', y: '#ffd23f', g: '#2fcf8a', b: '#3d9bff', w: '#1b1d33' };
const LEVEL: Record<string, BotLevel> = { easy: 0, normal: 1, hard: 2 };
let ctx: Ctx<GameState>;
let wildFor: number | null = null; // a wild card waiting for its colour
let callIt = false;                 // "Last card!" tapped before playing the second-to-last card

const sym = (c: Pick<Card, 'k' | 'v'>) => ({ n: String(c.v), skip: '⊘', rev: '⇄', d2: '+2', wild: '★', wd4: '+4', shuffle: '⟳', swap: '⇆' })[c.k];
const cardHtml = (c: Card, o: { play?: boolean; dim?: boolean; big?: boolean } = {}) =>
  `<button class="lc ${c.c === 'w' ? 'wild' : ''} ${o.dim ? 'dim' : ''} ${o.play ? 'can' : ''} ${o.big ? 'big' : ''}" ${o.play ? `data-card="${c.id}"` : 'disabled'} style="--cc:${HEX[c.c]}" aria-label="${esc(cardName(c))}">
    <span class="corner">${sym(c)}</span><span class="mid">${sym(c)}</span></button>`;

function render(s: GameState, me: number | null) {
  const over = s.phase.k === 'over';
  const ph = s.phase;
  const p = s.players[s.cur];
  const mine = me !== null ? s.players[me] : null;
  const can = mine && !over ? playable(s, me!).filter((c) => (ph.k === 'drawn' ? c.id === ph.card : true) && (c.k !== 'wd4' || wd4Legal(s, me!))) : [];
  const t = top(s);
  let msg = '';
  let actions = '';
  if (over) msg = `<b>${esc(ph.k === 'over' ? ph.reason : '')}</b>!`;
  else if (!mine) msg = `${esc(p.name)} is playing…`;
  else if (wildFor !== null) msg = 'Pick a colour for your wild card.';
  else if (ph.k === 'challenge') {
    msg = `<b>${esc(s.players[ph.from].name)}</b> played a Wild +4 on you! Did they have a ${COLOR_NAME[ph.prev]} card they could have played?`;
    actions = '<button class="bsg-btn" data-ch="1">Challenge!</button><button class="bsg-btn2" data-ch="0">Take 4 cards</button>';
  } else if (ph.k === 'drawn') {
    msg = 'You drew a card that fits. Play it, or keep it?';
    actions = '<button class="bsg-btn2" id="keep">Keep it</button>';
  } else {
    msg = s.pending ? `Stack a ${s.pendingKind === 'd2' ? 'Draw Two' : 'Wild +4'} or take ${s.pending} cards.` : can.length ? `<b>${esc(p.name)}</b>, play a card that matches ${COLOR_NAME[s.color]} or ${esc(sym(t))}.` : 'No card fits. Draw one!';
    actions = `<button class="bsg-btn ${can.length ? 'quiet' : ''}" id="draw">${s.pending ? `Take ${s.pending} cards` : 'Draw a card'}</button>`;
    if (mine && mine.hand.length === 2 && can.length) actions = `<button class="bsg-btn2 call ${callIt ? 'on' : ''}" id="call">📣 ${callIt ? 'Last card! ✓' : 'Last card!'}</button>` + actions;
  }
  const hand = mine && !over
    ? mine.hand.map((c) => cardHtml(c, { play: wildFor === null && ph.k !== 'challenge' && can.some((x) => x.id === c.id), dim: !can.some((x) => x.id === c.id) })).join('')
    : '';
  document.body.innerHTML = `
    <div class="k-top"><div class="k-title">🃏 Last Card</div>${seatsBar(ctx.seats, over ? null : s.cur, (i) => `<b>${s.players[i].hand.length}</b>`)}</div>
    <div class="k-main">
      <div class="k-stage">
        <div class="table">
          <div class="pile deck"><span>${s.deck.length}</span></div>
          ${cardHtml(t, { big: true })}
          <div class="now" style="background:${HEX[s.color]}">${COLOR_NAME[s.color]}</div>
        </div>
        ${wildFor !== null ? `<div class="colors">${(['r', 'y', 'g', 'b'] as Color[]).map((c) => `<button data-color="${c}" style="background:${HEX[c]}">${COLOR_NAME[c]}</button>`).join('')}</div>` : ''}
        <div class="hand ${mine && mine.hand.length > 15 ? 'tighter' : mine && mine.hand.length > 9 ? 'tight' : ''}">${hand || (over ? '' : `<div class="hidden-hand">${esc(p.name)} has ${p.hand.length} cards</div>`)}</div>
      </div>
      <div class="k-side">
        <div class="k-msg">${msg}</div>
        <div class="k-log">${s.log.slice(-7).map((l) => `<div>${esc(l.text)}</div>`).join('')}</div>
        <div class="k-actions">${mine && !over ? actions : ''}</div>
      </div>
    </div>`;
  if (me === null) return;
  document.querySelectorAll<HTMLElement>('[data-card]').forEach((b) => b.addEventListener('click', () => {
    const c = mine!.hand.find((x) => x.id === Number(b.dataset.card))!;
    if (c.c === 'w') { wildFor = c.id; render(s, me); return; }
    act(me, { t: 'play', card: c.id, call: callIt });
  }));
  document.querySelectorAll<HTMLElement>('[data-color]').forEach((b) => b.addEventListener('click', () => {
    const id = wildFor!;
    wildFor = null;
    act(me, { t: 'play', card: id, color: b.dataset.color as Color, call: callIt });
  }));
  document.querySelectorAll<HTMLElement>('[data-ch]').forEach((b) => b.addEventListener('click', () => act(me, { t: 'challenge', yes: b.dataset.ch === '1' })));
  $('#draw')?.addEventListener('click', () => act(me, { t: 'draw' }));
  $('#keep')?.addEventListener('click', () => act(me, { t: 'keep' }));
  $('#call')?.addEventListener('click', () => { callIt = !callIt; render(s, me); });
}

async function act(seat: number, a: Action) {
  if (ctx.busy) return;
  const s = ctx.state;
  const r = apply(s, seat, a);
  if (!r.ok) { window.BackseatGames.toast(r.error); return; }
  if (s.cur === seat && s.phase.k !== 'over' && (s.phase.k === 'drawn' || s.phase.k === 'turn' && a.t === 'challenge')) {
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

const game: Game<GameState> = {
  ready: (c) => { ctx = c; },
  create: (m) => createGame({ rules: { ...OFFICIAL }, ladder: null, players: m.seats.map((x) => ({ id: `seat${x.seat}`, name: x.name, bot: x.bot, level: LEVEL[x.level || 'normal'] ?? 1 })) }),
  turn: (s) => (s.phase.k === 'over' ? null : s.cur),
  result(s) {
    const places = s.players.map((_, i) => s.final!.find((f) => f.seat === i)!.place);
    const stats = s.players.map((_, i) => ({ cardsPlayed: s.stats[i].cardsPlayed, drawn: s.stats[i].drawn, cardsLeft: s.players[i].hand.length }));
    return { places, stats, endReason: s.phase.k === 'over' ? s.phase.reason : '' };
  },
  status: (s) => `${s.players[s.cur].name}’s turn · ${s.players.map((p) => `${p.name} ${p.hand.length}`).join(', ')} cards`,
  render,
  async bot(s, seat, level) {
    for (let guard = 0; guard < 10 && s.cur === seat && s.phase.k !== 'over'; guard++) {
      const a = botAction(s, LEVEL[level || 'normal'] ?? 1, seat);
      if (!a || !apply(s, seat, a).ok) { if (!apply(s, seat, { t: 'draw' }).ok) apply(s, seat, { t: 'keep' }); }
      render(s, null);
      await sleep(1000);
    }
  },
  coverNote(s, seat) {
    const l = s.log[s.log.length - 1];
    return `${l ? l.text + ' ' : ''}Pass the screen to ${s.players[seat].name}. No peeking at their cards!`;
  },
};
void fits;
void run(game);
