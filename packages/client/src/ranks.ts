import { LADDERS, PRESETS, type LadderId } from '@lastcard/rules';
import { loadBoard, loadStats } from './launcher.js';
import { app } from './state.js';
import { $, $$, esc } from './ui.js';
import { rankTag } from './rank-badge.js';

let LAD = 'table';
const label = (l: string) => (l === 'overall' ? 'Family overall' : LADDERS[l as LadderId]?.label ?? l);

export async function renderRanks() {
  $('#ladTabs').innerHTML = [...Object.keys(PRESETS), 'overall'].map(l => `<button data-l="${l}" class="${l === LAD ? 'on' : ''}">${esc(label(l))}</button>`).join('');
  $('#lb').innerHTML = '<tr><td class="note">Loading…</td></tr>';
  try {
    const [rows, st] = await Promise.all([loadBoard(LAD), loadStats()]);
    const mine = LAD === 'overall' ? st.overall : st.ladders[LAD];
    const rank = rows.findIndex(r => r.playerId === app.me?.id) + 1;
    $('#profile').innerHTML = `<h3>${rankTag(app.me?.id, '2.2em')}${esc(app.me?.name ?? '')}</h3><div class="row" style="gap:20px"><div class="big">${mine?.rating ?? 1200}</div><div class="note">${esc(label(LAD))} rating${rank ? ` · #${rank} in the family` : ''}<br>${mine ? `${mine.wins} wins, ${mine.losses} losses` : 'No ranked games yet'}</div></div>
      <div class="stats"><div><span>Casual record</span><b>${st.casual.wins}–${st.casual.losses}</b></div><div><span>Ranked games</span><b>${mine?.games ?? 0}</b></div></div>`;
    $('#lb').innerHTML = '<tr><th>#</th><th>Player</th><th class="num">Rating</th><th class="num">W</th><th class="num">L</th></tr>' + (rows.length ? rows.map((r, i) =>
      `<tr class="${r.playerId === app.me?.id ? 'me' : ''}"><td>${i + 1}</td><td>${rankTag(r.playerId)}${esc(r.displayName)}</td><td class="num">${r.rating}</td><td class="num">${r.wins}</td><td class="num">${r.losses}</td></tr>`).join('') : '<tr><td colspan="5" class="note">No ranked games on this ladder yet. Ratings need at least two people at a ranked table.</td></tr>');
    $('#recent').innerHTML = '<tr><th>When</th><th>Ladder</th><th class="num">Place</th><th class="num">Score</th><th class="num">Rank</th></tr>' + (st.recent.length ? st.recent.map(g =>
      `<tr><td>${esc(new Date(g.at).toLocaleDateString())}</td><td>${g.ladder ? esc(label(g.ladder)) + ' ladder' : 'Casual'}</td><td class="num">${g.place} of ${g.players}</td><td class="num">${g.cash}</td><td class="num ${g.delta === null ? '' : g.delta >= 0 ? 'pos' : 'neg'}">${g.delta === null ? '–' : (g.delta >= 0 ? '+' : '') + g.delta}</td></tr>`).join('') : '<tr><td colspan="5" class="note">No games yet.</td></tr>');
    $('#lbNote').textContent = 'Duel, Table and Party each have their own ladder (official rules only). Ratings are kept by your game launcher; new players start at 1200.';
  } catch {
    $('#profile').innerHTML = `<h3>${rankTag(app.me?.id, '2.2em')}${esc(app.me?.name ?? '')}</h3><p class="note">Could not load rankings from the launcher.</p>`;
    $('#lb').innerHTML = '';
    $('#recent').innerHTML = '';
  }
}

export function initRanks() {
  $('#ladTabs').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-l]'); if (b) { LAD = b.dataset.l!; void renderRanks(); } });
  void $$;
}
