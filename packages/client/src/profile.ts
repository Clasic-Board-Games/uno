import { PRESETS, type LadderId } from '@lastcard/rules';
import { DEV, KIND_LABEL, local } from './device.js';
import { loadStats } from './launcher.js';
import { PCOL, app, layout, setSetting } from './state.js';
import { $, esc, initials } from './ui.js';
import { voice } from './voice.js';

async function fillDevices() {
  let devs: MediaDeviceInfo[] = [];
  try { devs = await navigator.mediaDevices.enumerateDevices(); } catch { /* not allowed */ }
  const dl = local.get();
  const list = devs.filter(d => d.kind === 'audioinput');
  $('#selMic').innerHTML = '<option value="">Default microphone</option>' + list.filter(d => d.deviceId && d.deviceId !== 'default').map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || `Microphone ${i + 1}`)}</option>`).join('');
  $<HTMLSelectElement>('#selMic').value = dl.mic && list.some(d => d.deviceId === dl.mic) ? dl.mic : '';
}

export function fillProfile() {
  const g = app.settings.game, s = app.settings.shared;
  $('#pName').textContent = app.me?.name ?? '';
  $('#pAv').textContent = initials(app.me?.name ?? '?');
  $('#pAv').style.background = PCOL.includes(g.seatColor) ? g.seatColor : PCOL[0];
  $('#colSeg').innerHTML = PCOL.map(c => `<button class="swatch ${c === g.seatColor ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="Seat colour ${c}"></button>`).join('');
  $<HTMLInputElement>('#colorHelp').checked = !!g.colorHelp;
  $<HTMLSelectElement>('#selLay').value = g.layout;
  $<HTMLInputElement>('#micVol').value = String(s.micVolume); $('#micVolO').textContent = s.micVolume + '%';
  $<HTMLInputElement>('#spkVol').value = String(s.speakerVolume); $('#spkVolO').textContent = s.speakerVolume + '%';
  $<HTMLInputElement>('#noise').checked = s.noiseSuppression;
  $('#devInfo').innerHTML = `<span>This device: <b>${KIND_LABEL[DEV.kind]}</b>, ${DEV.input}</span><span>Layout in use: <b>${KIND_LABEL[layout() as keyof typeof KIND_LABEL] ?? layout()}</b></span>`;
}

export async function enterProfile() {
  fillProfile();
  void fillDevices();
  try {
    const st = await loadStats();
    const cell = (l: string, x?: { rating: number; wins: number; losses: number } | null) => `<div><span>${l}</span><b>${x ? x.rating : 1200}</b><span>${x ? `${x.wins} W · ${x.losses} L` : 'no games yet'}</span></div>`;
    $('#pStats').innerHTML = (Object.keys(PRESETS) as LadderId[]).map(k => cell(PRESETS[k].label, st.ladders[k])).join('') + cell('Family overall', st.overall);
  } catch { $('#pStats').innerHTML = '<p class="note" style="margin:0">Stats load from your launcher.</p>'; }
}

export function leaveProfile() { /* nothing running */ }

export function initProfile(onDisplay: () => void) {
  $('#colSeg').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-c]'); if (b) { setSetting('game', 'seatColor', b.dataset.c); fillProfile(); } });
  $('#colorHelp').addEventListener('change', e => setSetting('game', 'colorHelp', (e.target as HTMLInputElement).checked));
  $('#selLay').addEventListener('change', e => { setSetting('game', 'layout', (e.target as HTMLSelectElement).value); onDisplay(); fillProfile(); });
  $('#selMic').addEventListener('change', e => local.set({ mic: (e.target as HTMLSelectElement).value }));
  $('#micVol').addEventListener('input', e => { const v = +(e.target as HTMLInputElement).value; setSetting('shared', 'micVolume', v); voice.prefs.micVolume = v; $('#micVolO').textContent = v + '%'; });
  $('#spkVol').addEventListener('input', e => { const v = +(e.target as HTMLInputElement).value; setSetting('shared', 'speakerVolume', v); voice.prefs.speakerVolume = v; voice.reapply();$('#spkVolO').textContent = v + '%'; });
  $('#noise').addEventListener('change', e => { const v = (e.target as HTMLInputElement).checked; setSetting('shared', 'noiseSuppression', v); voice.prefs.noiseSuppression = v; });
  document.addEventListener('settings-saved', e => { $('#saveState').textContent = (e as CustomEvent).detail ? 'Saved to your launcher account.' : 'Could not save to the launcher. Changes apply on this device for now.'; });
}
