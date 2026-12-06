import { BOT_BLURB, CASUAL_DEFAULT, MAX_PLAYERS, MIN_PLAYERS, OFFICIAL, LADDERS, isOfficial, ladderFor, rulesSummary, sanitizeTable, type BotLevel, type Rules, type TableSettings } from '@lastcard/rules';
import { joinRoom } from './lobby.js';
import { net } from './net.js';
import { app, setSetting } from './state.js';
import { $, esc, toast } from './ui.js';

/** Rule sets offered as cards. Official can be ranked; the rest always play casual. */
const SETS: { id: string; label: string; blurb: string; color: string; rules: Rules }[] = [
  { id: 'official', label: 'Official', blurb: 'The printed rules, one round, first out wins. Can be ranked.', color: '#ff5a36', rules: OFFICIAL },
  { id: 'race', label: 'Race to 500', blurb: 'Official play over several rounds. Going out scores the cards left in everyone else\'s hands.', color: '#1f63d6', rules: CASUAL_DEFAULT },
  { id: 'party', label: 'House party', blurb: 'Stacking, Seven-O and jump-in. Loud and chaotic.', color: '#e8a91c', rules: { ...CASUAL_DEFAULT, stack: true, sevenO: true, jumpIn: true, target: 250 } },
  { id: 'modern', label: 'Modern deck', blurb: '112 cards with Shuffle Hands and three Swap Hands wilds.', color: '#1f9d55', rules: { ...CASUAL_DEFAULT, deck112: true } },
];

const HOUSE: { k: keyof Rules; label: string }[] = [
  { k: 'stack', label: 'Stacking: answer a +2 with a +2, or a +4 with a +4' },
  { k: 'sevenO', label: 'Seven-O: a 7 swaps hands, a 0 passes every hand along' },
  { k: 'jumpIn', label: 'Jump-in: play the exact same card out of turn' },
  { k: 'drawToPlay', label: 'Draw until you can play' },
  { k: 'deck112', label: 'Modern 112-card deck (Shuffle Hands + 3 Swap Hands wilds)' },
];

let S: TableSettings = sanitizeTable({ ...OFFICIAL, name: '', players: 4 });
let wantRanked = true;

function set(patch: Partial<TableSettings>) {
  S = sanitizeTable({ ...S, ...patch });
  render();
}

function pickSet(id: string) {
  const r = SETS.find(x => x.id === id);
  if (!r) return;
  S = sanitizeTable({ ...r.rules, name: S.name, players: S.players });
  render();
}

function render() {
  const cur = SETS.find(x => (Object.keys(x.rules) as (keyof Rules)[]).every(k => x.rules[k] === S[k]))?.id ?? 'custom';
  $('#modeCards').innerHTML = SETS.map(x => `<button type="button" class="mode${x.id === cur ? ' on' : ''}" data-set="${x.id}" role="radio" aria-checked="${x.id === cur}" style="--mc:${x.color}"><b>${x.label}</b><small>${esc(x.blurb)}</small><span class="meta">${x.id === 'official' ? 'Ranked or casual' : 'Casual'}</span></button>`).join('');
  const f: string[] = [];
  f.push(`<label class="field"><span>Seats</span><select data-k="players">${Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => i + MIN_PLAYERS).map(n => `<option ${n === S.players ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`);
  f.push(`<label class="field"><span>Bots fill empty seats at</span><select id="setDiff">${([0, 1, 2, 3] as BotLevel[]).map(l => `<option value="${l}" ${l === 1 ? 'selected' : ''}>${BOT_BLURB[l]}</option>`).join('')}<option value="mix">Mixed table</option></select></label>`);
  f.push(`<label class="field"><span>How long</span><select data-k="target"><option value="0" ${S.target === 0 ? 'selected' : ''}>One round: first out wins</option><option value="250" ${S.target === 250 ? 'selected' : ''}>Race to 250 points</option><option value="500" ${S.target === 500 ? 'selected' : ''}>Race to 500 points</option></select></label>`);
  f.push(`<label class="field"><span>Table name</span><input data-k="name" maxlength="40" value="${esc(S.name)}" placeholder="Last Card table"></label>`);
  f.push(`<div class="field" style="grid-column:1/-1"><span>House rules (casual only)</span>${HOUSE.map(h => `<label class="chk"><input type="checkbox" data-k="${h.k}" ${S[h.k] ? 'checked' : ''}> ${esc(h.label)}</label>`).join('')}</div>`);
  f.push(`<label class="chk" style="grid-column:1/-1"><input type="checkbox" id="setRanked" ${wantRanked ? 'checked' : ''}> Ranked (only with the official rules)</label>`);
  $('#form').innerHTML = f.join('');
  const lad = ladderFor(S);
  const ranked = wantRanked && !!lad;
  $('#sumStatus').innerHTML = ranked ? `<span class="tag rk">Ranked · ${esc(LADDERS[lad!].label)} ladder</span>` : `<span class="tag">Casual</span> <span class="note">${wantRanked && !isOfficial(S) ? 'House rules play casual. ' : ''}Wins count, ratings don't move.</span>`;
  $('#sumList').innerHTML = rulesSummary(S).map(x => `<li>${esc(x)}</li>`).join('');
  const saved = app.settings.game.savedPresets ?? [];
  $('#saved').innerHTML = saved.length ? saved.map((p, i) => `<button data-saved="${i}">${esc(p.name)}</button>`).join('') : '';
}

export function renderPresets() { render(); }

export function initSetup() {
  $('#modeCards').addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-set]'); if (b) pickSet(b.dataset.set!); });
  $('#form').addEventListener('change', e => {
    const t = e.target as HTMLInputElement;
    if (t.id === 'setRanked') { wantRanked = t.checked; return render(); }
    const k = t.dataset.k as keyof TableSettings | undefined;
    if (!k) return;
    if (t.type === 'checkbox') return set({ [k]: t.checked } as any);
    if (k === 'name') return set({ [k]: t.value } as any);
    set({ [k]: +t.value } as any);
  });
  $('#create').addEventListener('click', () => {
    const lvl = ($('#setDiff') as HTMLSelectElement | null)?.value ?? '1';
    const settings = { ...S, name: S.name || 'Last Card table', ranked: wantRanked && !!ladderFor(S) };
    void joinRoom(net.createTable(settings, (lvl === 'mix' ? 'mix' : +lvl) as BotLevel | 'mix'));
  });
  $('#saveForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $<HTMLInputElement>('#presetName').value.trim();
    if (!name) return;
    const list = [...(app.settings.game.savedPresets ?? []).filter(p => p.name !== name), { name, rules: { ...S } }].slice(-8);
    setSetting('game', 'savedPresets', list);
    $<HTMLInputElement>('#presetName').value = '';
    toast(`Saved "${name}"`);
    render();
  });
  $('#saved').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-saved]');
    const p = b && app.settings.game.savedPresets?.[+b.dataset.saved!];
    if (p) { S = sanitizeTable(p.rules); render(); }
  });
  render();
}
