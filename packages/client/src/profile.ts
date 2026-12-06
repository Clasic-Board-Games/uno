import { PRESETS, type LadderId } from '@lastcard/rules';
import { DEV, KIND_LABEL } from './device.js';
import { av } from './launcher-av.js';
import { loadStats } from './launcher.js';
import { PCOL, app, layout, setSetting } from './state.js';
import { $, esc, initials } from './ui.js';

export function fillProfile() {
  const g = app.settings.game;
  $('#pName').textContent = app.me?.name ?? '';
  $('#pAv').textContent = initials(app.me?.name ?? '?');
  $('#pAv').style.background = PCOL.includes(g.seatColor) ? g.seatColor : PCOL[0];
  $('#colSeg').innerHTML = PCOL.map(c => `<button class="swatch ${c === g.seatColor ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="Seat colour ${c}"></button>`).join('');
  $<HTMLInputElement>('#colorHelp').checked = !!g.colorHelp;
  $<HTMLSelectElement>('#selLay').value = g.layout;
  $('#devInfo').innerHTML = `<span>This device: <b>${KIND_LABEL[DEV.kind]}</b>, ${DEV.input}</span><span>Layout in use: <b>${KIND_LABEL[layout() as keyof typeof KIND_LABEL] ?? layout()}</b></span>`;
}

export async function enterProfile() {
  fillProfile();
  try {
    const st = await loadStats();
    const cell = (l: string, x?: { rating: number; wins: number; losses: number } | null) => `<div><span>${l}</span><b>${x ? x.rating : 1200}</b><span>${x ? `${x.wins} W · ${x.losses} L` : 'no games yet'}</span></div>`;
    $('#pStats').innerHTML = (Object.keys(PRESETS) as LadderId[]).map(k => cell(PRESETS[k].label, st.ladders[k])).join('') + cell('Family overall', st.overall);
  } catch { $('#pStats').innerHTML = '<p class="note" style="margin:0">Stats load from your launcher.</p>'; }
}

export function leaveProfile() { /* nothing running */ }

export function initProfile(onDisplay: () => void) {
  av.showSummary($('#avSum'));
  $('#avOpen').addEventListener('click', () => av.open());
  $('#colSeg').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-c]'); if (b) { setSetting('game', 'seatColor', b.dataset.c); fillProfile(); } });
  $('#colorHelp').addEventListener('change', e => setSetting('game', 'colorHelp', (e.target as HTMLInputElement).checked));
  $('#selLay').addEventListener('change', e => { setSetting('game', 'layout', (e.target as HTMLSelectElement).value); onDisplay(); fillProfile(); });
  document.addEventListener('settings-saved', e => { $('#saveState').textContent = (e as CustomEvent).detail ? 'Saved to your launcher account.' : 'Could not save to the launcher. Changes apply on this device for now.'; });
}
