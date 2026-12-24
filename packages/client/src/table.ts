import type { Room } from 'colyseus.js';
import {
  BOT_LEVELS, COLORS, COLOR_NAME, LADDERS, cardName,
  type Card, type Color, type GameEvent, type GameView, type LadderId,
} from '@lastcard/rules';
import { COL, SHAPE_NAME, backHtml, cardHtml } from './cards.js';
import { forget, net, remember, type ChatLine, type TableInfo } from './net.js';
import { app, seatColors } from './state.js';
import { $, $$, ask, closeModal, esc, initials, toast } from './ui.js';
import { voice } from './voice.js';
import { AvDock } from './av-dock.js';
import { bridge } from './launcher-bridge.js';
import { turnAlerts } from './launcher-turn.js';
import { shade, tableTheme } from './cosmetics.js';
import { rankDelta, rankTag } from './rank-badge.js';

let room: Room | null = null;
let T: TableInfo | null = null;
let chat: ChatLine[] = [];
let ratings: any = null;
let result: any = null;
let resultShown = '';
let voiceTried = '';
let lastLogAt = 0;

/** Local UI state. Nothing here is sent until the player confirms. */
const ui = {
  /** A wild / 7 / swap card waiting for a colour or a target. */
  pending: null as null | { card: number; color?: Color; target?: number; needColor: boolean; needTarget: boolean },
  /** LAST CARD armed: it is called with the next card played (from two cards down to one). */
  armed: false,
  /** Highest event seq already animated. -1 = not started (first view skips the animations). */
  seq: -1,
  /** Cards that just arrived in the hand: id -> animation start time. */
  fresh: {} as Record<number, number>,
  seenHand: null as Set<number> | null,
  /** Hide the top discard while a played card is still flying to it. */
  hideTop: 0,
  landAt: 0,
  msg: '',
  msgAt: 0,
  /** Round shown in the round-end popup, so it only pops once. */
  roundShown: 0,
};

const motionOk = () => !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
const V = () => T?.view ?? null;
const you = () => (T?.you ?? null) as number | null;
const colors = () => (V() ? seatColors(V()!.players.length, you()) : []);
const help = () => !!app.settings.game.colorHelp;
const myTurn = () => { const v = V(); return !!v && T?.status === 'playing' && v.cur === you() && v.phase.k === 'turn'; };
const shape = (c: Color, size = 12) => `<i class="shp" style="width:${size}px;height:${size}px;background:${COL[c].bg};clip-path:${COL[c].clip}"></i>`;
const nameOf = (v: GameView, i: number) => (i === you() ? 'You' : v.players[i].name);

export const currentRoom = () => room;
export const inTable = () => !!room;

/* ------------------------------------------------------------------ joining */

export async function enter(r: Room) {
  if (room && room !== r) await leave(false);
  room = r; T = null; chat = []; ratings = null; result = null; resultShown = ''; voiceTried = ''; lastLogAt = 0;
  resetUi();
  remember(r);
  r.onMessage('table', (t: TableInfo) => { T = t; render(); });
  r.onMessage('chat', (l: ChatLine) => { chat.push(l); chat = chat.slice(-200); renderChat(); });
  r.onMessage('chatHistory', (ls: ChatLine[]) => { chat = ls; renderChat(); });
  r.onMessage('error', (m: string) => toast(m));
  r.onMessage('notice', (m: string) => toast(m));
  r.onMessage('result', (res: any) => { result = res; showResult(); });
  r.onMessage('ratings', (rr: any) => { ratings = rr; if (resultShown) showResult(true); });
  r.onMessage('pong', () => {});
  r.onLeave(code => {
    if (room !== r) return;
    room = null; T = null; forget(); bridge.setTable(null); void voice.leave();
    if (code === 4001) toast('The host removed you from the table.');
    else if (code > 1000) toast('Disconnected from the table.');
    renderEmpty();
  });
  location.hash = 'play';
}

export async function leave(goLobby = true) {
  turnAlerts.report(null);
  const r = room;
  room = null; T = null; forget(); bridge.setTable(null);
  await voice.leave();
  closeModal();
  if (r) await r.leave(true).catch(() => {});
  renderEmpty();
  if (goLobby) location.hash = 'lobby';
}

export async function tryResume() {
  const r = await net.resume();
  if (r) await enter(r);
  return !!r;
}

function resetUi() {
  ui.pending = null; ui.armed = false; ui.seq = -1; ui.fresh = {}; ui.seenHand = null; ui.hideTop = 0; ui.landAt = 0; ui.msg = ''; ui.roundShown = 0;
  $('#fx').innerHTML = '';
}

function renderEmpty() {
  turnAlerts.report(null);
  $('#empty').hidden = false; $('#waiting').hidden = true; $('#game').classList.add('idle');
  $('#pop').hidden = true;
  document.body.classList.remove('talk');
}

/* ------------------------------------------------------------------ voice */

/** The table's voice key while this player is seated at a game in progress. */
const voiceSeat = () => (T && !T.spectator && T.you !== null && T.status === 'playing' ? `table:${T.roomId}` : null);
let dock: AvDock | null = null;

async function syncVoice() {
  if (!T || T.spectator || T.you === null) { if (voice.key.startsWith('table:')) await voice.leave(); renderMic(); return; }
  const key = `table:${T.roomId}`;
  if (T.status === 'playing' && voice.key !== key && voiceTried !== key) {
    voiceTried = key; // one attempt per table, so a server without voice isn't asked on every move
    await dock?.connect(false); // the MIC and CAM buttons try again
  }
  renderMic();
}

function renderMic() { dock?.render(); }

/* ------------------------------------------------------------------ layout */

interface Pt { x: number; y: number }
interface Layout {
  W: number; H: number; desk: boolean; hs: number; ps: number; cw: number; ch: number;
  PW: number; PH: number; PCY: number; handRight: number; handBottom: number; handCx: number;
  deck: Pt; pile: Pt; seatW: number; seats: Pt[];
}

/** Everything is placed from the table area's size, so the same code fits a sideways phone and a desktop. */
function layout(v: GameView): Layout {
  const box = $('#tbl').getBoundingClientRect();
  const W = Math.max(320, box.width), H = Math.max(260, box.height);
  const desk = W >= 900 && H >= 560;
  const hs = desk ? Math.min(20, Math.max(14, H / 50)) : Math.min(15, Math.max(9, H / 32.5));
  const ps = hs * 0.85;
  const PH = H * (desk ? 0.44 : 0.59), PW = Math.min(W * (desk ? 0.62 : 0.52), PH * 1.85);
  const PCY = H * (desk ? 0.4 : 0.405);
  const handRight = desk ? 230 : 150, handBottom = desk ? 26 : 20;
  const handCx = (10 + (W - handRight)) / 2;
  const n = v.players.length, me = you() ?? 0, k = n - 1;
  const rx = W / 2 - (desk ? 130 : 76), ry = PCY - (desk ? 70 : 40);
  const span = k >= 4 ? 210 : 180, a0 = 90 + span / 2;
  const seatW = Math.round(Math.max(desk ? 120 : 84, Math.min(desk ? 200 : 132, (Math.PI * (rx + ry) / 2) / Math.max(1, k) - 8)));
  const seats: Pt[] = [];
  for (let j = 0; j < n; j++) {
    const off = (j - me + n) % n;
    if (off === 0) { seats[j] = { x: handCx, y: H - (desk ? 100 : 52) }; continue; }
    const ang = (k === 1 ? 90 : a0 - (off - 1) * (span / (k - 1))) * Math.PI / 180;
    seats[j] = { x: W / 2 + Math.cos(ang) * rx, y: PCY - Math.sin(ang) * ry };
  }
  return {
    W, H, desk, hs, ps, cw: 5 * hs, ch: 7.4 * hs, PW, PH, PCY, handRight, handBottom, handCx,
    deck: { x: W / 2 - PW * 0.15, y: PCY + 6 }, pile: { x: W / 2 + PW * 0.13, y: PCY + 6 }, seatW, seats,
  };
}

/* ------------------------------------------------------------------ render */

let L: Layout | null = null;

function render() {
  if (!T) return;
  // The host's table theme from the launcher Locker: the cloth and the room around it.
  tableTheme(T.seats.find(s => s.host && !s.bot)?.id, (t, felt) => `#plane .cloth { background: radial-gradient(ellipse at 50% 40%, ${shade(felt, 0.15)} 0%, ${felt} 60%, ${shade(felt, -0.35)} 100%); box-shadow: inset 0 0 0 6px ${t.rim}, inset 0 0 40px rgba(0,0,0,.55); } #tbl .felt { background: radial-gradient(ellipse at 50% 35%, ${shade(t.room, -0.2)} 0%, ${shade(t.room, -0.5)} 55%, ${shade(t.room, -0.75)} 100%); }`);
  $('#empty').hidden = true;
  $('#game').classList.remove('idle');
  renderWaiting();
  void syncVoice();
  const v = T.view;
  $('#game').classList.toggle('spectate', !!T.spectator);
  if (!v) { $('#pop').hidden = true; $('#hand').innerHTML = ''; $('#seats').innerHTML = ''; return; }
  L = layout(v);
  $('#game').classList.toggle('desk', L.desk);
  animateEvents(v);
  trackHand(v);
  if (ui.pending && !v.you?.hand.some(c => c.id === ui.pending!.card)) ui.pending = null;
  if (!v.you || v.you.hand.length !== 2) ui.armed = false;
  renderPlane(v);
  renderSeats(v);
  renderHand(v);
  renderHud(v);
  renderPop(v);
  renderSide(v);
  renderLog(v);
  if (v.phase.k === 'over' && result) showResult();
}

function renderPlane(v: GameView) {
  const l = L!;
  const plane = $('#plane');
  plane.style.cssText = `left:${l.W / 2 - l.PW / 2}px;top:${l.PCY - l.PH / 2}px;width:${l.PW}px;height:${l.PH}px;transform:rotateX(${l.desk ? 40 : 44}deg)`;
  $('#scene').style.perspective = `${l.desk ? 1400 : 900}px`;
  $('#scene').style.perspectiveOrigin = `50% ${l.desk ? '25%' : '20%'}`;
  const c = COL[v.color].bg;
  $('#halo').style.background = `radial-gradient(ellipse, ${c}88 0%, ${c}00 70%)`;
  const ring = $('#ring'), rs = l.PH * 0.95;
  ring.style.cssText = `left:${l.PW / 2 - rs / 2}px;top:${l.PH / 2 - rs / 2}px;width:${rs}px;height:${rs}px;animation-direction:${v.dir > 0 ? 'normal' : 'reverse'}`;
  ring.querySelectorAll('circle,path').forEach(e => e.setAttribute(e.tagName === 'circle' ? 'stroke' : 'fill', c));
  const pw = 5 * l.ps, ph = 7.4 * l.ps;
  const deck = $<HTMLButtonElement>('#deck');
  deck.style.cssText = `left:${l.PW * 0.35 - pw / 2}px;top:${l.PH / 2 - ph / 2}px;width:${pw}px;height:${ph}px`;
  const layers = Math.min(5, Math.max(1, Math.ceil(v.deck / 12)));
  const dk = `${layers}:${l.ps}:${v.deck}`;
  if (deck.dataset.k !== dk) {
    deck.dataset.k = dk;
    deck.innerHTML = Array.from({ length: layers }, (_, i) => `<div class="lay" style="transform:translateZ(${i * 2.2}px)">${backHtml({ size: l.ps })}</div>`).join('') + `<span class="cnt">${v.deck}</span>`;
  }
  deck.disabled = !myTurn();
  const now = Date.now(), hide = now < ui.hideTop, land = !hide && now - ui.landAt < 450;
  $('#pileHost').innerHTML = v.pile.map((card, i) => {
    const top = i === v.pile.length - 1;
    const r = jitter(card.id);
    const st = `left:${l.PW * 0.63 - pw / 2 + r.dx}px;top:${l.PH / 2 - ph / 2 + r.dy}px;transform:translateZ(${2 + i * 1.2}px) rotateZ(${r.rot}deg);${top && hide ? 'opacity:0' : ''}`;
    const inner = top && land ? ` class="land" style="animation-delay:${-(now - ui.landAt)}ms"` : '';
    return `<div class="pc" style="${st}"><div${inner}>${cardHtml(card, { size: l.ps, help: help() })}</div></div>`;
  }).join('') + (v.pending ? `<div class="stackb" style="left:${l.PW * 0.63}px;top:${l.PH / 2 - ph / 2 - 8}px">+${v.pending}</div>` : '');
}

/** A fixed scatter per card so the discard pile looks tossed but does not jump around between renders. */
function jitter(id: number) {
  const h = (id * 2654435761) >>> 0;
  return { rot: (h % 50) - 25, dx: ((h >> 8) % 13) - 6, dy: ((h >> 16) % 9) - 4 };
}

function renderSeats(v: GameView) {
  const l = L!, cols = colors(), me = you();
  const target = ui.pending?.needTarget && (!ui.pending.needColor || ui.pending.color);
  $('#seats').innerHTML = v.players.map((p, i) => {
    if (i === me) return '';
    const pos = l.seats[i];
    const active = v.cur === i && v.phase.k !== 'over' && v.phase.k !== 'roundEnd';
    const mc = Math.min(p.handCount, l.seatW < 110 ? 7 : 10);
    const minis = Array.from({ length: mc }, (_, k) => `<span style="transform:rotate(${(k - (mc - 1) / 2) * 7}deg) translateY(${Math.abs(k - (mc - 1) / 2) * 1.2}px)"></span>`).join('');
    const lvl = p.bot ? `${BOT_LEVELS[p.level]} bot` : (T?.seats[i]?.autopilot ? 'bot playing' : T?.seats[i]?.connected === false ? 'reconnecting' : 'player');
    const catchBtn = me !== null && p.exposed && !p.called ? `<button class="catch" data-catch="${i}">Catch! No call</button>` : '';
    const pick = target ? `<button class="pickt" data-target="${i}">Pick ${esc(p.name)}</button>` : '';
    const score = v.rules.target ? ` · ${p.score} pts` : '';
    return `<div class="seat${active ? ' on' : ''}" style="left:${pos.x}px;top:${pos.y}px;width:${l.seatW}px;--pc:${cols[i]}">
      <div class="minis">${minis}</div>
      <div class="chip"><span class="av">${esc(initials(p.name))}</span><span class="nm"><b>${rankTag(p.bot ? null : p.id)}${esc(p.name)}</b><small>${esc(lvl)}${score}</small></span><b class="n">${p.handCount}</b></div>
      ${p.called ? '<span class="lt">LAST CARD</span>' : ''}${catchBtn}${pick}</div>`;
  }).join('');
}

function trackHand(v: GameView) {
  const hand = v.you?.hand ?? [];
  const now = Date.now();
  if (ui.seenHand) hand.forEach((c, i) => { if (!ui.seenHand!.has(c.id) && motionOk()) ui.fresh[c.id] = now + Math.min(i, 6) * 40; });
  ui.seenHand = new Set(hand.map(c => c.id));
  for (const id in ui.fresh) if (now - ui.fresh[id] > 900) delete ui.fresh[id];
}

function sortHand(h: Card[]) {
  const ord = { r: 0, y: 1, g: 2, b: 3, w: 4 } as const, kd = { n: 0, skip: 1, rev: 2, d2: 3, wild: 4, shuffle: 5, swap: 6, wd4: 7 } as const;
  return h.slice().sort((a, b) => ord[a.c] - ord[b.c] || kd[a.k] - kd[b.k] || (a.v ?? 0) - (b.v ?? 0) || a.id - b.id);
}

function renderHand(v: GameView) {
  const l = L!, host = $('#hand');
  if (!v.you) {
    // Spectators see the bottom seat as a chip only.
    host.innerHTML = '';
    return;
  }
  const hand = sortHand(v.you.hand), n = hand.length, cw = l.cw, ch = l.ch;
  const ok = new Set(v.you.playable);
  const turn = myTurn();
  const avail = l.W - l.handRight - 20 - cw;
  const sp = n > 1 ? Math.min(cw * 0.78, avail / (n - 1)) : 0;
  const x0 = l.handCx - ((n - 1) * sp + cw) / 2;
  const yBase = l.H - ch - l.handBottom;
  const now = Date.now();
  host.innerHTML = hand.map((c, i) => {
    const can = ok.has(c.id) && T?.status === 'playing' && !ui.pending;
    const a = (i - (n - 1) / 2) * Math.min(4, 36 / Math.max(n, 1));
    const y = yBase + Math.abs(a) * (l.desk ? 2 : 1.4) - (can ? (l.desk ? 18 : 12) : 0);
    const f = ui.fresh[c.id];
    const inner = f !== undefined ? ` class="in" style="animation-delay:${f - now}ms"` : '';
    const sel = ui.pending?.card === c.id ? ' sel' : '';
    const dim = turn && !can ? ' dim' : '';
    return `<button class="hc${can ? ' ok' : ''}${dim}${sel}" data-card="${c.id}" aria-label="${esc(cardName(c))}${can ? ', playable' : ''}" style="left:${x0 + i * sp}px;top:${y}px;transform:rotate(${a}deg);z-index:${10 + i}"><div${inner}>${cardHtml(c, { size: l.hs, help: help() })}</div></button>`;
  }).join('');
}

function turnText(v: GameView) {
  const me = you();
  const ph = v.phase;
  if (ph.k === 'over') return 'GAME OVER';
  if (ph.k === 'roundEnd') return `ROUND ${v.round} OVER`;
  if (me === null) return `${v.players[v.cur].name.toUpperCase()}'S TURN`;
  if (v.cur !== me) {
    if (v.you?.playable.length && v.rules.jumpIn) return 'JUMP IN WITH THE SAME CARD';
    return `${v.players[v.cur].name.toUpperCase()}'S TURN`;
  }
  if (ui.pending) return ui.pending.needColor && !ui.pending.color ? 'PICK A COLOUR' : 'PICK A PLAYER';
  if (ph.k === 'challenge') return 'CHALLENGE OR DRAW 4';
  if (ph.k === 'drawn') return 'PLAY IT OR KEEP IT';
  if (v.pending) return `STACK OR TAKE +${v.pending}`;
  return v.you?.playable.length ? 'YOUR TURN' : 'YOUR TURN: DRAW A CARD';
}

function renderHud(v: GameView) {
  const me = you(), turn = myTurn();
  const tag = $('#turnTag');
  tag.textContent = turnText(v);
  tag.classList.toggle('go', v.cur === me && v.phase.k !== 'over' && v.phase.k !== 'roundEnd');
  turnAlerts.report(T?.status === 'playing' && v.phase.k !== 'over' && v.phase.k !== 'roundEnd' && v.players[v.cur] ? { key: `${v.round}:${v.cur}`, isMe: v.cur === me && me !== null, name: v.players[v.cur].name } : null);
  const sc = v.rules.target
    ? `<span>Round ${v.round}</span><b>${me !== null ? `You ${v.players[me].score}` : esc(leader(v))}</b><span>/ ${v.rules.target}</span>`
    : `<span>${v.ladder ? `Ranked · ${esc(LADDERS[v.ladder as LadderId]?.label ?? '')}` : 'Casual'}</span><b>First out wins</b>`;
  put('#score', sc + `<span class="cl">${shape(v.color, 11)}${COLOR_NAME[v.color]}</span>`);
  // The latest log line, as a toast-like strip over the table.
  const last = v.log[v.log.length - 1];
  if (last && last.at !== ui.msgAt) { ui.msgAt = last.at; ui.msg = last.text; const m = $('#msg'); m.textContent = last.text; m.classList.remove('pop'); void m.offsetWidth; m.classList.add('pop'); }
  $('#msg').hidden = !ui.msg;
  if (L) { $('#msg').style.top = `${L.desk ? L.PCY + L.PH * 0.5 : L.PCY + L.PH * 0.36}px`; }
  const hand = v.you?.hand ?? [];
  const lastBtn = $<HTMLButtonElement>('#lastBtn');
  const exposedMe = me !== null && v.players[me].exposed && !v.players[me].called;
  const canArm = turn && hand.length === 2 && (v.you?.playable.length ?? 0) > 0;
  lastBtn.hidden = !(exposedMe || canArm || (me !== null && hand.length === 1 && !v.players[me].called && T?.status === 'playing'));
  lastBtn.textContent = exposedMe || hand.length === 1 ? 'LAST CARD!' : ui.armed ? 'LAST CARD ✓' : 'LAST CARD!';
  lastBtn.classList.toggle('armed', ui.armed && hand.length === 2);
  const draw = $<HTMLButtonElement>('#drawBtn');
  draw.hidden = me === null;
  draw.disabled = !turn || !!ui.pending;
  draw.textContent = v.pending && turn ? `Take +${v.pending}` : 'Draw a card';
  draw.classList.toggle('go', turn && !ui.pending);
}

function leader(v: GameView) {
  const b = v.players.reduce((a, p) => (p.score > a.score ? p : a), v.players[0]);
  return `${b.name} ${b.score}`;
}

function put(sel: string, html: string) { const el = $(sel); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } }

/* ------------------------------------------------------------------ pop-ups (colour, target, drawn card, challenge, round end) */

function renderPop(v: GameView) {
  const me = you(), pop = $('#pop'), ph = v.phase;
  let html = '';
  const hand = v.you?.hand ?? [];
  if (ui.pending && ui.pending.needColor && !ui.pending.color) {
    const card = hand.find(c => c.id === ui.pending!.card);
    const bluff = card?.k === 'wd4' && hand.some(c => c.id !== card.id && c.c === v.color);
    html = `<div class="box"><b class="t">Pick the next colour</b><div class="cols">${COLORS.map(c => `<button data-color="${c}" style="--cc:${COL[c].bg}" aria-label="${COLOR_NAME[c]}"><svg viewBox="0 0 100 100" aria-hidden="true"><polygon points="50,3 93,27 93,73 50,97 7,73 7,27" fill="${COL[c].bg}" stroke="#f8f4ec" stroke-width="5"/></svg><span>${shape(c, 10)}${COLOR_NAME[c]} · ${hand.filter(x => x.c === c).length}</span></button>`).join('')}</div>
      ${bluff ? `<p class="warn">Heads up: you still hold ${COLOR_NAME[v.color]} cards, so this Wild +4 is a bluff. If the next player challenges, you draw 4.</p>` : ''}
      <button class="ghost" data-pop="cancel">Cancel</button></div>`;
  } else if (ui.pending && ui.pending.needTarget) {
    html = `<div class="box"><b class="t">Swap hands with who?</b><div class="targets">${v.players.map((p, i) => i === me ? '' : `<button data-target="${i}"><span class="av" style="background:${colors()[i]}">${esc(initials(p.name))}</span>${esc(p.name)}<small>${p.handCount} cards</small></button>`).join('')}</div><button class="ghost" data-pop="cancel">Cancel</button></div>`;
  } else if (ph.k === 'drawn' && v.cur === me) {
    const c = hand.find(x => x.id === ph.card);
    if (c) html = `<div class="box row"><div class="big">${cardHtml(c, { size: L!.desk ? 26 : 17, help: help() })}</div><div class="col"><b class="t">You drew a card that fits</b><p>Play it now, or keep it and end your turn.</p>
      <button class="pri" data-pop="playDrawn">Play it</button><button class="ghost" data-pop="keep">Keep it</button></div></div>`;
  } else if (ph.k === 'challenge' && v.cur === me) {
    html = `<div class="box"><b class="t">${esc(v.players[ph.from].name)} hit you with Wild +4</b><p>They can only play it with no ${COLOR_NAME[ph.prev]} cards in hand. Challenge and they show their hand: if they bluffed, <b>they</b> draw 4 and you play on. If it was legal, you draw 6 and lose your turn.</p>
      <div class="row2"><button class="pri" data-pop="challenge">Challenge</button><button class="ghost" data-pop="take4">Draw 4</button></div></div>`;
  } else if (ph.k === 'roundEnd') {
    const r = v.rounds[v.rounds.length - 1];
    const waiting = ph.ready.filter(x => !x).length;
    const ready = me !== null && ph.ready[me];
    if (r) html = `<div class="box wide"><b class="t">${esc(nameOf(v, r.winner))} ${r.winner === me ? 'go' : 'goes'} out! +${r.points}</b>
      <div class="hands">${r.hands.filter(h => h.seat !== r.winner).map(h => `<div class="hrow"><span class="hn">${esc(nameOf(v, h.seat))}</span><span class="hcs">${h.cards.slice(0, 12).map(c => cardHtml(c, { size: 6 })).join('')}${h.cards.length > 12 ? `<i>+${h.cards.length - 12}</i>` : ''}</span><b>${h.points}</b></div>`).join('')}</div>
      <div class="totals">${v.players.map((p, i) => `<span${i === r.winner ? ' class="w"' : ''}>${esc(nameOf(v, i))} <b>${p.score}</b></span>`).join('')}<span class="note">First to ${v.rules.target} wins</span></div>
      ${me === null ? '' : ready ? `<p class="note">Waiting for ${waiting} more…</p>` : '<button class="pri" data-pop="next">Next round</button>'}</div>`;
  }
  if (pop.dataset.html !== html) { pop.innerHTML = html; pop.dataset.html = html; }
  pop.hidden = !html;
}

/* ------------------------------------------------------------------ side panel, log, chat */

function renderSide(v: GameView) {
  const cols = colors();
  put('#roster', v.players.map((p, i) => `<div class="pl${v.cur === i ? ' cur' : ''}" style="--pc:${cols[i]}"><span class="bar"></span><span class="pn"><b>${rankTag(p.bot ? null : p.id)}${esc(nameOf(v, i))}${p.bot ? ` <i>${BOT_LEVELS[p.level]}</i>` : ''}</b><small>${p.handCount} cards${p.called ? ' · LAST CARD' : ''}</small></span>${v.rules.target ? `<span class="sc">${p.score}</span>` : ''}</div>`).join(''));
  put('#tname', `${esc(T!.settings.name)}${v.ladder ? ` <span class="tag rk">Ranked · ${esc(LADDERS[v.ladder as LadderId]?.label ?? '')}</span>` : ' <span class="tag">Casual</span>'}`);
}

function renderLog(v: GameView) {
  const last = v.log[v.log.length - 1]?.at ?? 0;
  if (last === lastLogAt) return;
  lastLogAt = last;
  $('#log').innerHTML = v.log.map(l => `<div${l.seat < 0 ? ' class="sys"' : ''}>${esc(l.text)}</div>`).join('');
  $('#log').scrollTop = 1e6;
}

function renderChat() {
  const f = $('#gchat');
  f.innerHTML = chat.map(m => m.sys ? `<div class="sys">${esc(m.text)}</div>` : voice.blocked.has(m.id) ? '<div class="sys">Message from a blocked player hidden.</div>' : `<div><b>${esc(m.name)}${m.spectator ? ' (watching)' : ''}</b> ${esc(m.text)}</div>`).join('');
  f.scrollTop = f.scrollHeight;
}

/** Tell the launcher which table you sit at, so friends you invite land here and show up in the waiting room. */
function reportTable() {
  const t = T;
  if (!t || t.spectator || t.you === null) { bridge.setTable(null); return; }
  const people = t.seats.filter(s => !s.bot).length;
  bridge.setTable({ id: t.roomId, name: t.settings.name, status: t.status === 'waiting' ? 'waiting' : t.status === 'over' ? 'over' : 'playing', host: !!t.seats[t.you]?.host, openSeats: Math.max(0, t.settings.players - people) });
}

function renderWaiting() {
  const t = T!;
  reportTable();
  const w = $('#waiting');
  w.hidden = t.status !== 'waiting';
  if (w.hidden) return;
  const invited = bridge.invited(t.roomId, t.seats.map(s => s.id)).filter(i => i.status !== 'declined').length;
  const host = t.seats[t.you ?? -1]?.host;
  $('#wTitle').textContent = `${t.settings.name}: waiting for players`;
  put('#wSeats', t.seats.map((s, i) => `<div class="seatrow"><span class="lb-who"><span class="dot ${s.connected ? '' : 'off'}"></span>${s.bot ? '' : bridge.avatarImg(s.id, s.name) + rankTag(s.id)}${esc(s.name)}${s.bot ? ` <span class="note">${s.level} bot</span>` : ''}${s.host ? ' <span class="tag">host</span>' : ''}</span>${host && s.bot ? `<button class="pm" data-rm="${i}">Remove</button>` : ''}</div>`).join('') +
    bridge.invitedHtml(t.roomId, t.seats.map(s => s.id)) +
    Array.from({ length: Math.max(0, t.settings.players - t.seats.length - invited) }, () => '<div class="seatrow note">Empty seat: a bot fills it at the start</div>').join(''));
  $('#wRules').innerHTML = t.summary.map(x => `<li>${esc(x)}</li>`).join('');
  $('#wHost').hidden = !host;
  put('#wInvite', t.spectator ? '' : bridge.inviteButtonHtml('Invite friends'));
  $<HTMLButtonElement>('#wBot').disabled = t.seats.length >= t.settings.players;
  $('#wNote').textContent = host ? 'Family members can join from the lobby. Start now and bots fill the empty seats.' : t.spectator ? 'You will watch once the host starts.' : 'Waiting for the host to start the game.';
  const lad = t.ladder ? LADDERS[t.ladder as LadderId]?.label : null;
  $('#wRank').textContent = lad ? `Ranked on the ${lad} ladder (official rules). Ranks move when two or more people play.` : 'Casual game: ranks do not change.';
}

/* ------------------------------------------------------------------ animations */

function animateEvents(v: GameView) {
  const evs = v.events;
  const top = evs.length ? evs[evs.length - 1].seq : 0;
  if (ui.seq < 0 || !motionOk()) { ui.seq = top; return; }
  const fresh = evs.filter(e => e.seq > ui.seq);
  ui.seq = top;
  // A long burst (a bot chain, a reconnect) only animates its last few steps.
  fresh.slice(-6).forEach((e, i) => runEvent(v, e, i * 160));
}

function seatPt(i: number): Pt { return L!.seats[i] ?? { x: L!.W / 2, y: 40 }; }

function runEvent(v: GameView, e: GameEvent, delay: number) {
  const l = L!, me = you();
  switch (e.k) {
    case 'play': {
      const from = e.seat === me ? { x: l.handCx, y: l.H - l.ch / 2 - l.handBottom } : seatPt(e.seat);
      const mine = e.seat === me;
      fly(e.card, from, l.pile, { delay, ry0: mine ? 0 : 180, rz0: mine ? 0 : -20, rz1: jitter(e.card.id).rot, s0: mine ? 1 : 0.5, s1: (l.ps / l.hs) * 0.9 });
      ui.hideTop = Date.now() + delay + 520;
      setTimeout(() => { ui.landAt = Date.now(); ui.hideTop = 0; render(); }, delay + 530);
      if (e.jump) burst(e.seat, 'JUMP IN!', delay);
      break;
    }
    case 'draw': {
      const n = Math.min(e.n, 6), mine = e.seat === me;
      for (let k = 0; k < n; k++) fly(null, l.deck, e.seat === me ? { x: l.handCx, y: l.H - l.ch / 2 - l.handBottom } : seatPt(e.seat), { delay: delay + k * 110, ry0: 180, ry1: mine ? 0 : 180, s0: l.ps / l.hs, s1: mine ? 1 : 0.5, rz1: mine ? 0 : 20 });
      break;
    }
    case 'call': burst(e.seat, 'LAST CARD!', delay); break;
    case 'caught': burst(e.seat, 'CAUGHT! +2', delay, true); break;
    case 'swap': e.seats.forEach(s => burst(s, 'SWAP!', delay, true)); break;
    case 'deal': {
      v.players.forEach((_, s) => { for (let k = 0; k < 3; k++) fly(null, l.deck, s === me ? { x: l.handCx, y: l.H - l.ch / 2 - l.handBottom } : seatPt(s), { delay: delay + (k * v.players.length + s) * 60, ry0: 180, ry1: 180, s0: l.ps / l.hs, s1: s === me ? 1 : 0.5 }); });
      break;
    }
  }
}

interface FlyOpts { delay?: number; dur?: number; ry0?: number; ry1?: number; rz0?: number; rz1?: number; s0?: number; s1?: number }

/** One card flying across the table: a 3D flip (face one side, back on the other) along a short arc. */
function fly(card: Card | null, from: Pt, to: Pt, o: FlyOpts) {
  const l = L!, dur = o.dur ?? 520;
  const el = document.createElement('div');
  el.className = 'fly';
  const sx = from.x - l.cw / 2, sy = from.y - l.ch / 2, ex = to.x - l.cw / 2, ey = to.y - l.ch / 2;
  const mx = (sx + ex) / 2, my = Math.min(sy, ey) - (l.desk ? 70 : 40);
  const ry0 = o.ry0 ?? 0, ry1 = o.ry1 ?? 0;
  el.style.cssText = `width:${l.cw}px;height:${l.ch}px;--sx:${sx}px;--sy:${sy}px;--mx:${mx}px;--my:${my}px;--ex:${ex}px;--ey:${ey}px;--rz0:${o.rz0 ?? 0}deg;--rz1:${o.rz1 ?? 0}deg;--ry0:${ry0}deg;--rym:${(ry0 + ry1) / 2}deg;--ry1:${ry1}deg;--s0:${o.s0 ?? 1};--s1:${o.s1 ?? 1};animation-duration:${dur}ms;animation-delay:${o.delay ?? 0}ms`;
  el.innerHTML = `<div class="f">${card ? cardHtml(card, { size: l.hs }) : backHtml({ size: l.hs })}</div><div class="b">${backHtml({ size: l.hs })}</div>`;
  $('#fx').appendChild(el);
  setTimeout(() => el.remove(), (o.delay ?? 0) + dur + 60);
}

function burst(seat: number, text: string, delay: number, gold = false) {
  const l = L!, p = seat === you() ? { x: l.handCx, y: l.H - l.ch - 30 } : seatPt(seat);
  const el = document.createElement('div');
  el.className = `burst${gold ? ' gold' : ''}`;
  el.textContent = text;
  el.style.cssText = `left:${p.x}px;top:${p.y - (l.desk ? 70 : 46)}px;animation-delay:${delay}ms`;
  $('#fx').appendChild(el);
  setTimeout(() => el.remove(), delay + 1500);
}

/* ------------------------------------------------------------------ results */

function showResult(update = false) {
  const v = V();
  if (!result || !T || !v?.final) return;
  if (resultShown === result.matchId && !update) return;
  resultShown = result.matchId;
  const cols = colors();
  const order = [...v.final].sort((a, b) => a.place - b.place);
  const mine = order.find(f => f.seat === T!.you);
  const delta = (seat: number) => { const pid = result.seats.find((s: any) => s.seat === seat)?.playerId; const r = ratings?.ratings?.find((x: any) => x.playerId === pid); return rankDelta(r); };
  const ord = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
  const title = T.spectator ? `${esc(v.players[order[0].seat].name)} wins` : mine?.place === 1 ? 'You win!' : `You finished ${ord[mine?.place ?? 0] ?? ''}`;
  const note = T.spectator ? 'You watched as a spectator, so your record does not change.' : result.ranked ? (!ratings ? 'Sending the result to your launcher…' : ratings.ratings?.length ? 'Ranks updated by your launcher.' : (result.seats.filter((x: any) => !x.bot).length < 2 ? 'Saved as a win or loss. Ranks only move when two or more people play.' : 'Saved by your launcher.')) : 'Casual game: wins and losses count, ranks do not change.';
  const race = !!v.rules.target;
  const head = `<tr><th>Player</th><th class="num">${race ? 'Score' : 'Points'}</th><th class="num">Cards left</th>${race ? '<th class="num">Rounds won</th>' : ''}${result.ranked ? '<th class="num">Rank</th>' : ''}</tr>`;
  const rows = order.map(f => {
    const p = v.players[f.seat], d = delta(f.seat);
    const rate = result.ranked ? `<td class="num ${d === null ? '' : d >= 0 ? 'pos' : 'neg'}">${d === null ? '' : (d >= 0 ? '+' : '') + d}</td>` : '';
    return `<tr class="${f.seat === T!.you ? 'me' : ''}"><td><span class="sw" style="background:${cols[f.seat]}"></span>${f.place}. ${rankTag(p.bot ? null : p.id)}${esc(f.seat === T!.you ? 'You' : p.name)}${p.bot ? ' <span class="note">bot</span>' : ''}</td><td class="num"><b>${f.total}</b></td><td class="num">${f.cardsLeft} <small>(${f.left} pts)</small></td>${race ? `<td class="num">${f.roundsWon}</td>` : ''}${rate}</tr>`;
  }).join('');
  const host = T.seats[T.you ?? -1]?.host;
  void ask(title, `<p>${esc((v.phase as any).reason ?? result.endReason)}.</p><div class="scroll"><table class="res">${head}${rows}</table></div><p class="note">${note}</p>
    <div class="row">${host ? '<button class="pri" data-v="again">Rematch</button>' : ''}<button data-v="ranks">See rankings</button><button data-v="lobby">Back to lobby</button><button data-v="stay">Look at the table</button></div>`)
    .then(r => { if (r === 'again') room?.send('rematch'); else if (r === 'ranks') location.hash = 'ranks'; else if (r === 'lobby') void leave(); });
}

/* ------------------------------------------------------------------ input */

function act(a: object) { room?.send('act', a); }

function tapCard(id: number) {
  const v = V();
  if (!v?.you || T?.status !== 'playing') return;
  const c = v.you.hand.find(x => x.id === id);
  if (!c) return;
  if (!v.you.playable.includes(id)) {
    if (myTurn()) toast(v.pending ? `Stack a ${v.pendingKind === 'd2' ? 'Draw Two' : 'Wild +4'} or take the cards.` : `${cardName(c)} doesn't match ${COLOR_NAME[v.color]} ${shapeWord(v.color)} or ${cardName(v.top)}.`);
    return;
  }
  const needColor = c.c === 'w', needTarget = c.k === 'swap' || (v.rules.sevenO && c.k === 'n' && c.v === 7);
  if (needColor || needTarget) { ui.pending = { card: id, needColor, needTarget }; render(); return; }
  playNow(id);
}

const shapeWord = (c: Color) => `(${SHAPE_NAME[c]})`;

function playNow(card: number, color?: Color, target?: number) {
  const v = V();
  const call = !!v?.you && v.you.hand.length === 2 && ui.armed;
  act({ t: 'play', card, ...(color ? { color } : {}), ...(target !== undefined ? { target } : {}), ...(call ? { call: true } : {}) });
  ui.pending = null; ui.armed = false;
}

function finishPending() {
  const p = ui.pending;
  if (!p) return;
  if (p.needColor && !p.color) return;
  if (p.needTarget && p.target === undefined) return;
  playNow(p.card, p.color, p.target);
}

function onPop(cmd: string) {
  const v = V();
  if (!v) return;
  if (cmd === 'cancel') { ui.pending = null; render(); return; }
  if (cmd === 'playDrawn' && v.phase.k === 'drawn') { const id = v.phase.card; tapCard(id); return; }
  if (cmd === 'keep') act({ t: 'keep' });
  if (cmd === 'challenge') act({ t: 'challenge', yes: true });
  if (cmd === 'take4') act({ t: 'challenge', yes: false });
  if (cmd === 'next') act({ t: 'next' });
}

function onLast() {
  const v = V();
  if (!v?.you) return;
  const me = v.you.seat, n = v.you.hand.length;
  if (n === 1 && !v.players[me].called) { act({ t: 'call' }); return; }
  if (n === 2 && myTurn()) { ui.armed = !ui.armed; toast(ui.armed ? 'LAST CARD is armed: it is called as you play.' : 'LAST CARD un-armed.'); render(); }
}

let resizeT = 0;

export function initTable() {
  dock = new AvDock({
    game: 'uno', strip: true, toast,
    seat: voiceSeat,
    join: async () => { const k = voiceSeat(); if (k) await voice.join(k, { mic: false, cam: true }); },
    corner: 'tl', offset: { x: 0, y: 52, ly: 46 },
  });
  bridge.onChange(() => { if (T && T.status === 'waiting') renderWaiting(); });
  $('#hand').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-card]'); if (b) tapCard(+b.dataset.card!); });
  $('#deck').addEventListener('click', () => { if (myTurn() && !ui.pending) act({ t: 'draw' }); });
  $('#drawBtn').addEventListener('click', () => { if (myTurn() && !ui.pending) act({ t: 'draw' }); });
  $('#lastBtn').addEventListener('click', onLast);
  $('#seats').addEventListener('click', e => {
    const t = e.target as HTMLElement;
    const c = t.closest<HTMLElement>('[data-catch]');
    if (c) { act({ t: 'catch', seat: +c.dataset.catch! }); return; }
    const p = t.closest<HTMLElement>('[data-target]');
    if (p && ui.pending) { ui.pending.target = +p.dataset.target!; finishPending(); }
  });
  $('#pop').addEventListener('click', e => {
    const t = e.target as HTMLElement;
    const col = t.closest<HTMLElement>('[data-color]');
    if (col && ui.pending) { ui.pending.color = col.dataset.color as Color; if (!ui.pending.needTarget) finishPending(); else render(); return; }
    const tg = t.closest<HTMLElement>('[data-target]');
    if (tg && ui.pending) { ui.pending.target = +tg.dataset.target!; finishPending(); return; }
    const b = t.closest<HTMLElement>('[data-pop]');
    if (b) onPop(b.dataset.pop!);
  });
  $('#chatBtn').addEventListener('click', () => document.body.classList.toggle('talk'));
  $('#talkClose').addEventListener('click', () => document.body.classList.remove('talk'));
  $('#gsay').addEventListener('submit', e => { e.preventDefault(); const i = $<HTMLInputElement>('#gmsg'); if (i.value.trim()) room?.send('chat', { text: i.value }); i.value = ''; });
  $('#gemo').addEventListener('click', e => { const b = e.target as HTMLElement; if (b.tagName === 'BUTTON') room?.send('chat', { text: b.textContent }); });
  $('#talkTabs').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-t]'); if (!b) return;
    $$('#talkTabs button').forEach(x => x.classList.toggle('on', x === b));
    $('#chatPane').hidden = b.dataset.t !== 'chat'; $('#logPane').hidden = b.dataset.t !== 'log';
  });
  const leaveAsk = async () => {
    if (T?.status === 'playing' && !T.spectator && (await ask('Leave the game?', '<p>An Easy bot finishes the game for you. In a ranked game this counts as your result.</p><div class="row"><button class="pri" data-v="go">Leave</button><button data-v="x">Stay</button></div>')) !== 'go') return;
    void leave();
  };
  $('#leaveBtn').addEventListener('click', leaveAsk);
  $('#backBtn').addEventListener('click', leaveAsk);
  $('#wLeave').addEventListener('click', () => void leave());
  $('#wStart').addEventListener('click', () => room?.send('start'));
  $('#wBot').addEventListener('click', () => room?.send('addBot', {}));
  $('#wSeats').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rm]'); if (b) room?.send('removeSeat', { seat: +b.dataset.rm! }); });
  document.addEventListener('keydown', e => {
    if (!$('#play').classList.contains('on') || (e.target as HTMLElement).closest('input,textarea') || !$('#M').hidden) return;
    if (e.key === 'Escape' && ui.pending) { ui.pending = null; render(); }
    else if (e.key === 'd' || e.key === 'D') { if (myTurn() && !ui.pending) act({ t: 'draw' }); }
    else if (e.key === 'l' || e.key === 'L') onLast();
  });
  $('#uprightBtn').addEventListener('click', () => { document.body.classList.add('upright'); render(); });
  addEventListener('resize', () => { clearTimeout(resizeT); resizeT = window.setTimeout(render, 80); });
  voice.onChange(renderMic);
  renderEmpty();
}
