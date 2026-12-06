import { COLOR_NAME, cardName, type Card, type CardColor } from '@lastcard/rules';

/** Card colours. Every colour also has its own corner shape so colour-blind players can tell them apart. */
export const COL: Record<CardColor, { bg: string; ink: string; clip: string }> = {
  r: { bg: '#e0412e', ink: '#c2321f', clip: 'polygon(50% 8%,94% 88%,6% 88%)' },
  y: { bg: '#f4b400', ink: '#9a6f00', clip: 'polygon(50% 0,100% 50%,50% 100%,0 50%)' },
  g: { bg: '#1f9d55', ink: '#14753d', clip: 'inset(10%)' },
  b: { bg: '#1f63d6', ink: '#1a4fae', clip: 'circle(46%)' },
  w: { bg: '#14161b', ink: '#14161b', clip: 'polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 92%,50% 70%,21% 92%,32% 57%,2% 35%,39% 35%)' },
};
export const SHAPE_NAME: Record<CardColor, string> = { r: 'triangle', y: 'diamond', g: 'square', b: 'circle', w: 'star' };

const HEX = '50,3 93,27 93,73 50,97 7,73 7,27';
const SKIP = (ink: string) => `<svg viewBox="0 0 100 100" class="gl sym" aria-hidden="true"><circle cx="50" cy="50" r="34" fill="none" stroke="${ink}" stroke-width="13"/><path d="M26 74 L74 26" stroke="${ink}" stroke-width="13" stroke-linecap="round"/></svg>`;
const REV = (ink: string) => `<svg viewBox="0 0 100 100" class="gl sym" aria-hidden="true"><path d="M22 58 C22 34 40 24 62 26 L62 14 L84 34 L62 54 L62 42 C48 40 38 46 38 58 Z" fill="${ink}"/><path d="M78 42 C78 66 60 76 38 74 L38 86 L16 66 L38 46 L38 58 C52 60 62 54 62 42 Z" fill="${ink}"/></svg>`;
const WHEEL = `<svg viewBox="0 0 100 100" class="hx" aria-hidden="true"><path d="M50 50 L50 3 L93 27 L93 50 Z" fill="#e0412e"/><path d="M50 50 L93 50 L93 73 L50 97 Z" fill="#1f63d6"/><path d="M50 50 L50 97 L7 73 L7 50 Z" fill="#1f9d55"/><path d="M50 50 L7 50 L7 27 L50 3 Z" fill="#f4b400"/><polygon points="${HEX}" fill="none" stroke="#f8f4ec" stroke-width="4"/></svg>`;
const SWAPS = '<svg viewBox="0 0 100 100" class="gl sym" aria-hidden="true"><path d="M20 38 H72 L60 26 M80 62 H28 L40 74" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SHUF = '<svg viewBox="0 0 100 100" class="gl sym" aria-hidden="true"><path d="M16 30 H34 L66 70 H82 M16 70 H34 L66 30 H82 M72 20 L84 30 L72 40 M72 60 L84 70 L72 80" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function corner(c: Pick<Card, 'k' | 'v'>) {
  switch (c.k) {
    case 'n': return String(c.v);
    case 'd2': return '+2';
    case 'wd4': return '+4';
    case 'skip': return '⊘';
    case 'rev': return '⇄';
    case 'wild': return 'W';
    case 'shuffle': return 'SH';
    case 'swap': return 'SW';
  }
}

export interface CardOpts { size?: number; cls?: string; style?: string; help?: boolean }

/** A card face as HTML, sized in px through font-size (a card is 5em x 7.4em). */
export function cardHtml(c: Card, o: CardOpts = {}) {
  const m = COL[c.c], k = c.k, cn = corner(c);
  let mid = '';
  if (k === 'n') mid = `<b class="gl num${c.v === 6 || c.v === 9 ? ' ul' : ''}" style="color:${m.ink}">${c.v}</b>`;
  else if (k === 'd2') mid = `<b class="gl drw" style="color:${m.ink}">+2</b>`;
  else if (k === 'wd4') mid = '<b class="gl drw w4">+4</b>';
  else if (k === 'skip') mid = SKIP(m.ink);
  else if (k === 'rev') mid = REV(m.ink);
  else if (k === 'swap') mid = SWAPS;
  else if (k === 'shuffle') mid = SHUF;
  const hex = c.c === 'w' ? WHEEL : `<svg viewBox="0 0 100 100" class="hx" aria-hidden="true"><polygon points="${HEX}" fill="#fff8ec" stroke="rgba(0,0,0,.22)" stroke-width="3"/></svg>`;
  const tag = o.help && c.c !== 'w' ? `<i class="ltr">${COLOR_NAME[c.c][0]}</i>` : '';
  const cnr = `<span class="cr"><b>${cn}</b><i style="clip-path:${m.clip}"></i></span>`;
  return `<span class="lcc ${o.cls ?? ''}" style="${o.size ? `font-size:${o.size}px;` : ''}${o.style ?? ''}" title="${cardName(c)}"><span class="fc" style="background:${m.bg}">`
    + `<span class="sh"></span>${cnr}${cnr.replace('class="cr"', 'class="cr br"')}<span class="ct">${hex}${mid}</span>${tag}</span></span>`;
}

/** The card back: black with an orange slash and the gold LC hex. */
export function backHtml(o: CardOpts = {}) {
  return `<span class="lcc back ${o.cls ?? ''}" style="${o.size ? `font-size:${o.size}px;` : ''}${o.style ?? ''}"><span class="fc"><span class="stripe"></span><span class="slash"></span>`
    + `<svg viewBox="0 0 100 100" class="lg" aria-hidden="true"><polygon points="50,4 92,28 92,72 50,96 8,72 8,28" fill="#14161b" stroke="#e8a91c" stroke-width="6"/><text x="50" y="66" text-anchor="middle" font-family="Big Shoulders Display,Impact,sans-serif" font-weight="900" font-size="46" fill="#f4efe6">LC</text></svg></span></span>`;
}
