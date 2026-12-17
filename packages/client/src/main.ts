import './style.css';
import { devLogin, readLaunchToken, type Me } from './auth.js';
import { DEV_LOGIN } from './config.js';
import { DEV } from './device.js';
import { loadSettings } from './launcher.js';
import { connectLobby, initLobby, renderRatings } from './lobby.js';
import { enterProfile, initProfile, leaveProfile } from './profile.js';
import { initRanks, renderRanks } from './ranks.js';
import { initSetup, renderPresets } from './setup.js';
import { app, layout } from './state.js';
import { cardBack, gameLook, onLooksChange, styleTag, wantLooks } from './cosmetics.js';
import { initTable, tryResume } from './table.js';
import { $, $$ } from './ui.js';
import { av } from './launcher-av.js';

const VIEWS = ['play', 'lobby', 'setup', 'ranks', 'player'];

function route() {
  const h = location.hash.slice(1);
  const v = VIEWS.includes(h) ? h : 'lobby';
  $$('.view').forEach(s => s.classList.toggle('on', s.id === v));
  $$('nav a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  document.body.classList.toggle('playing', v === 'play');
  if (v !== 'player') leaveProfile();
  if (v === 'player') void enterProfile();
  if (v === 'ranks') void renderRanks();
  if (v === 'lobby' && app.me) void renderRatings();
  if (v !== 'play') document.body.classList.remove('talk');
}

/** Body classes pick the layout: phone, tablet or desktop, plus touch. */
function applyDisplay() {
  const b = document.body;
  (['phone', 'tablet', 'desktop'] as const).forEach(k => b.classList.toggle('lay-' + k, layout() === k));
  b.classList.toggle('touch', DEV.input === 'touch');
}

async function signIn(): Promise<Me> {
  const me = readLaunchToken();
  if (me) return me;
  const box = $('#login');
  box.hidden = false;
  if (!DEV_LOGIN) return new Promise(() => {});
  $('#devLogin').hidden = false;
  $('#loginMsg').textContent = 'No launcher sign-in found. This build allows a quick dev sign-in with just a name.';
  return new Promise(res => {
    $('#devLogin').addEventListener('submit', async e => {
      e.preventDefault();
      const n = $<HTMLInputElement>('#devName').value.trim();
      if (!n) return;
      try { const m = await devLogin(n); box.hidden = true; res(m); }
      catch (err: any) { $('#loginMsg').textContent = err.message; }
    });
  });
}

async function boot() {
  applyDisplay();
  app.me = await signIn();
  // Card backs picked in the launcher Locker: this game's deck, else the player's table card back.
  if (app.me) {
    wantLooks([app.me.id]);
    onLooksChange(() => {
      const deck = gameLook(app.me?.id)?.a as string[] | undefined;
      const back = cardBack(app.me?.id);
      styleTag('lcLooks', deck
        ? `.lcc.back .fc { background: ${deck[0]}; } .lcc.back .slash { background: ${deck[1]}; } .lcc.back .lg polygon { fill: ${deck[0]}; stroke: ${deck[1]}; } .lcc.back .lg text { fill: ${deck[1]}; }`
        : back ? `.lcc.back .fc { background: url("${back.url}") center / 100% 100%; } .lcc.back .stripe, .lcc.back .slash, .lcc.back .lg { display: none; }` : null);
    });
  }
  try { app.settings = await loadSettings(); } catch { app.offline = true; }
  av.useAccount(app.settings.shared);
  applyDisplay();
  initTable(); initLobby(); initSetup(); initRanks(); initProfile(applyDisplay);
  renderPresets();
  addEventListener('hashchange', route);
  addEventListener('auth-expired', () => { $('#login').hidden = false; $('#loginMsg').textContent = 'Your sign-in expired. Open the game from your launcher again.'; });
  route();
  void connectLobby();
  if (await tryResume()) location.hash = 'play';
  if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {});
}

void boot();
