import type { Room } from 'colyseus.js';
import { BOT_BLURB, LADDERS, PRESETS, type BotLevel, type LadderId } from '@lastcard/rules';
import { loadStats } from './launcher.js';
import { net, type ChatLine, type RoomListing } from './net.js';
import { enter, inTable } from './table.js';
import { app } from './state.js';
import { $, ask, esc, initials, toast } from './ui.js';
import { voice } from './voice.js';
import { bridge } from './launcher-bridge.js';

let lobby: Room | null = null;
let rooms: RoomListing[] = [];
let chat: ChatLine[] = [];
let retry = 0;
let QM: LadderId = 'table';

const ladderLabel = (l: string | null) => (l && l in PRESETS ? PRESETS[l as LadderId].label : null);
export const MODE_ART: Record<LadderId, string> = { duel: '#e0412e', table: '#1f63d6', party: '#e8a91c' };
const LADDER_BLURB: Record<LadderId, string> = { duel: 'Head to head. Reverse acts as a Skip.', table: 'The classic family table.', party: 'Big table chaos, up to 10 players.' };

export async function connectLobby() {
  if (lobby) return;
  try {
    lobby = await net.joinLobby();
    retry = 0;
    $('#lobbyState').textContent = 'Everyone signed in through the launcher shows up here.';
  } catch (e: any) {
    $('#lobbyState').textContent = `Can't reach the game server (${e.message ?? e}). Retrying…`;
    setTimeout(connectLobby, Math.min(30000, 2000 * 2 ** retry++));
    return;
  }
  lobby.onMessage('rooms', (rs: RoomListing[]) => { rooms = rs; renderRooms(); });
  lobby.onMessage('+', ([id, r]: [string, RoomListing]) => { const i = rooms.findIndex(x => x.roomId === id); if (i >= 0) rooms[i] = r; else rooms.push(r); renderRooms(); });
  lobby.onMessage('-', (id: string) => { rooms = rooms.filter(r => r.roomId !== id); renderRooms(); });
  lobby.onMessage('chat', (l: ChatLine) => { chat.push(l); chat = chat.slice(-200); renderChat(); });
  lobby.onMessage('chatHistory', (ls: ChatLine[]) => { chat = ls; renderChat(); });
  lobby.onMessage('online', (ps: { id: string; name: string }[]) => { $('#online').textContent = `${ps.length} online: ${ps.map(p => p.name).join(', ')}`; });
  lobby.onMessage('me', () => {});
  // Opened from a friend's invite: go straight to their table.
  const invitedTo = bridge.takeJoin();
  if (invitedTo) void joinRoom(net.joinTable(invitedTo));
  // A friend's Watch button or a paired TV: watch that table from a spectator seat (no hand).
  const watchTable = bridge.takeWatch();
  if (watchTable && !invitedTo) void joinRoom(net.joinTable(watchTable, true));
  lobby.onLeave(() => { lobby = null; $('#lobbyState').textContent = 'Lost connection to the lobby. Reconnecting…'; setTimeout(connectLobby, 2000); });
}

function renderRooms() {
  const open = rooms.filter(r => r.metadata?.status === 'waiting');
  const live = rooms.filter(r => r.metadata?.status === 'playing');
  const tag = (m: any) => (m.ranked ? `<span class="tag rk">Ranked · ${esc(ladderLabel(m.ladder))}</span>` : '<span class="tag">Casual</span>');
  $('#openTables').innerHTML = open.length ? open.map(r => {
    const m = r.metadata, people = m.seated.filter((s: any) => !s.bot).length;
    return `<div class="tbl"><div><b>${esc(m.name)}</b>${tag(m)}<small>${people} of ${m.players} seats taken · host ${esc(m.host)}</small></div><div class="row"><button data-rules="${r.roomId}">Rules</button><button class="pri" data-join="${r.roomId}" ${people >= m.players ? 'disabled' : ''}>Join</button></div></div>`;
  }).join('') : '<p class="note" style="margin:0">No open tables right now. Start a quick match or create one.</p>';
  $('#liveTables').innerHTML = live.length ? live.map(r => {
    const m = r.metadata;
    return `<div class="tbl"><div><span class="live"></span><b>${esc(m.name)}</b>${tag(m)}<small>Round ${m.round} · ${m.seated.map((s: any) => esc(s.name)).join(', ')}</small></div><button data-watch="${r.roomId}">Watch</button></div>`;
  }).join('') : '<p class="note" style="margin:0">No games in progress.</p>';
}

function renderChat() {
  const f = $('#lchat');
  f.innerHTML = chat.map(m => voice.blocked.has(m.id) ? '<div class="sys">Message from a blocked player hidden.</div>' : `<div><b>${esc(m.name)}</b> ${esc(m.text)}</div>`).join('');
  f.scrollTop = f.scrollHeight;
}

function renderVoice() {
  const inLobby = voice.key === 'lobby';
  $('#vjoin').textContent = inLobby ? 'Leave voice' : 'Join voice';
  $('#lptt').hidden = !inLobby;
  $('#vc').innerHTML = inLobby ? voice.people.map(p => {
    const talking = voice.isTalking(p.id, p.id === app.me?.id);
    return `<div class="av"><i class="${talking ? 'talk' : ''}">${esc(initials(p.name))}</i>${esc(p.name)}</div>`;
  }).join('') : '<p class="note" style="margin:0">Not in voice.</p>';
}

export async function joinRoom(p: Promise<Room>) {
  if (inTable()) {
    const ok = await ask('Leave your current table?', '<p>You are already at a table. Joining another one leaves it.</p><div class="row"><button class="pri" data-v="go">Leave and join</button><button data-v="x">Stay</button></div>');
    if (ok !== 'go') return;
  }
  try {
    if (voice.key === 'lobby') await voice.leave();
    await enter(await p);
  } catch (e: any) { toast(e.message ?? 'Could not join that table'); }
}

/** Your rating on each mode's ladder plus the family overall, from the launcher. */
export async function renderRatings() {
  const box = $('#rkChips');
  try {
    const st = await loadStats();
    const chip = (label: string, l: { rating: number; wins: number; losses: number } | null | undefined) =>
      `<div class="rkchip"><span>${label}</span><b>${l ? l.rating : '–'}</b><small>${l ? `${l.wins} W · ${l.losses} L` : 'No ranked games'}</small></div>`;
    box.innerHTML = (Object.keys(PRESETS) as LadderId[]).map(k => chip(PRESETS[k].label, st.ladders[k])).join('') + chip('Family overall', st.overall);
  } catch { box.innerHTML = '<p class="note" style="margin:0">Your ratings could not be loaded from the launcher.</p>'; }
}

function renderModes() {
  $('#qmModes').innerHTML = (Object.keys(LADDERS) as LadderId[]).map(k => {
    const M = LADDERS[k];
    return `<button type="button" class="mode${k === QM ? ' on' : ''}" data-qm="${k}" role="radio" aria-checked="${k === QM}" style="--mc:${MODE_ART[k]}">
      <b>${M.label}</b><small>${esc(LADDER_BLURB[k])}</small><span class="meta">${M.min === M.max ? `${M.min} players` : `${M.min} to ${M.max} players`} · official rules · one round</span></button>`;
  }).join('');
  const M = LADDERS[QM], sel = $<HTMLSelectElement>('#qmCount'), cur = +sel.value || M.quick;
  const pick = cur >= M.min && cur <= M.max ? cur : M.quick;
  sel.innerHTML = Array.from({ length: M.max - M.min + 1 }, (_, i) => i + M.min).map(n => `<option ${n === pick ? 'selected' : ''}>${n}</option>`).join('');
  sel.disabled = M.min === M.max;
  $('#quick').textContent = `Find a ${M.label} match`;
}

export function initLobby() {
  $<HTMLSelectElement>('#qmDiff').innerHTML = ([0, 1, 2, 3] as BotLevel[]).map(l => `<option value="${l}" ${l === 1 ? 'selected' : ''}>${BOT_BLURB[l]}</option>`).join('') + '<option value="mix">Mixed table</option>';
  renderModes();
  $('#qmModes').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-qm]'); if (b) { QM = b.dataset.qm as LadderId; renderModes(); } });
  $('#quick').addEventListener('click', () => {
    const lvl = $<HTMLSelectElement>('#qmDiff').value;
    void joinRoom(net.quickMatch(QM, +$<HTMLSelectElement>('#qmCount').value, (lvl === 'mix' ? 'mix' : +lvl) as BotLevel | 'mix', rooms));
  });
  void renderRatings();
  $('#lobby').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-join],[data-watch],[data-rules]');
    if (!b) return;
    if (b.dataset.join) void joinRoom(net.joinTable(b.dataset.join));
    else if (b.dataset.watch) void joinRoom(net.joinTable(b.dataset.watch, true));
    else {
      const r = rooms.find(x => x.roomId === b.dataset.rules);
      if (r) void ask(`Rules for ${esc(r.metadata.name)}`, `<ul>${r.metadata.summary.map((x: string) => `<li>${esc(x)}</li>`).join('')}</ul><div class="row"><button class="pri" data-v="join">Join</button><button data-v="x">Close</button></div>`)
        .then(v => { if (v === 'join') void joinRoom(net.joinTable(r.roomId)); });
    }
  });
  $('#lsay').addEventListener('submit', e => { e.preventDefault(); const i = $<HTMLInputElement>('#lmsg'); if (i.value.trim()) lobby?.send('chat', { text: i.value }); i.value = ''; });
  $('#vjoin').addEventListener('click', async () => {
    try {
      if (voice.key === 'lobby') await voice.leave();
      else if (inTable()) toast('You are at a table. Table voice is on the game screen.');
      else await voice.join('lobby', { mic: false });
    } catch (e: any) { $('#vnote').textContent = e.message; }
    renderVoice();
  });
  const ptt = (on: boolean) => { if (voice.key !== 'lobby') return; $('#lptt').classList.toggle('hold', on); void voice.setMic(on); };
  (['pointerdown', 'pointerup', 'pointerleave'] as const).forEach(ev => $('#lptt').addEventListener(ev, () => ptt(ev === 'pointerdown')));
  voice.onChange(renderVoice);
  renderVoice();
  renderRooms();
}
