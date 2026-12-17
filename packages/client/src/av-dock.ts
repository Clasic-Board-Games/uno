import { voice } from './voice.js';

/**
 * Always-visible mic and camera buttons for a seated player, in a small floating dock that the player
 * can drag anywhere (the spot is remembered per game). The same file is used by every game.
 *
 * - MIC and CAM show their state: green "ON", plain "OFF", or dashed red when voice isn't connected
 *   (the tooltip says why, and a tap tries to connect again).
 * - With `strip: true` the dock also shows the cameras of everyone who has theirs on, for games that
 *   don't draw cameras on the table themselves. Tap a camera to make it bigger.
 */
export interface AvDockOptions {
  /** Short game id, used to remember where the dock was dragged to. */
  game: string;
  /** Show the players' cameras in the dock (for games without camera cards of their own). */
  strip: boolean;
  /** The table's voice key while this player is seated at a game in progress, otherwise null. */
  seat: () => string | null;
  /** Connect voice (and the camera, if the launcher says to start with it on). Throws with a reason. */
  join: () => Promise<void>;
  /** True when the game's own push-to-talk is on: MIC then works as hold-to-talk. */
  ptt?: () => boolean;
  /** Called after the dock changed the mic or camera, so the game can update its own controls. */
  after?: () => void;
  /** Where the dock starts before it's dragged: desktop, upright phone, sideways phone (both default to desktop). */
  corner?: 'tl' | 'tr' | 'bl' | 'br';
  phoneCorner?: 'tl' | 'tr' | 'bl' | 'br';
  landCorner?: 'tl' | 'tr' | 'bl' | 'br';
  /** Extra offset from that corner, in px (e.g. to sit clear of a top bar): desktop, upright phone (p), sideways phone (l). */
  offset?: { x: number; y: number; px?: number; py?: number; lx?: number; ly?: number };
  /** Start with the cameras folded away on phones, where this game has no free space for them. */
  foldOnPhone?: boolean;
  /** Short text for the toast helper of the game. */
  toast?: (msg: string) => void;
}

const MIC = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const MIC_OFF = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16"/></svg>';
const CAM = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h12v10H3zM15 10l6-3v10l-6-3"/></svg>';
const CAM_OFF = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M3 7h12v10H3zM15 10l6-3v10l-6-3M3 4l18 16"/></svg>';
const GRIP = '<svg viewBox="0 0 10 16" width="8" height="14" fill="currentColor" aria-hidden="true"><circle cx="2.5" cy="3" r="1.4"/><circle cx="7.5" cy="3" r="1.4"/><circle cx="2.5" cy="8" r="1.4"/><circle cx="7.5" cy="8" r="1.4"/><circle cx="2.5" cy="13" r="1.4"/><circle cx="7.5" cy="13" r="1.4"/></svg>';

const CSS = `
#avDock { position: fixed; z-index: 45; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; touch-action: none; user-select: none; -webkit-user-select: none; font: 700 12px/1 system-ui, -apple-system, "Segoe UI", sans-serif; }
#avDock[hidden] { display: none; }
#avDock.up { flex-direction: column-reverse; }
#avDock.right { align-items: flex-end; }
#avDock .avd-bar { display: flex; align-items: center; gap: 5px; padding: 4px; border-radius: 999px; background: rgba(12, 16, 24, .82); border: 1px solid rgba(255, 255, 255, .16); box-shadow: 0 6px 18px rgba(0, 0, 0, .35); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
#avDock .avd-grip { display: grid; place-items: center; width: 18px; height: 34px; color: rgba(255, 255, 255, .5); cursor: grab; }
#avDock.drag .avd-grip { cursor: grabbing; }
#avDock button.avd { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; border-radius: 999px; cursor: pointer; letter-spacing: .06em; color: #e8edf5; background: rgba(255, 255, 255, .08); border: 1px solid rgba(255, 255, 255, .22); white-space: nowrap; }
#avDock button.avd:hover { background: rgba(255, 255, 255, .16); }
#avDock button.avd:focus-visible { outline: 2px solid #8fc1ff; outline-offset: 2px; }
#avDock button.avd.on { color: #04150b; background: #3ddc84; border-color: #3ddc84; box-shadow: 0 0 10px rgba(61, 220, 132, .45); }
#avDock button.avd.down { color: #ffb3bf; background: rgba(255, 77, 109, .12); border: 1px dashed rgba(255, 77, 109, .75); }
#avDock button.avd.hold { color: #04150b; background: #ffd34d; border-color: #ffd34d; }
#avDock button.avd-fold { padding: 0 9px; letter-spacing: 0; }
#avDock .avd-strip { display: flex; flex-wrap: wrap; gap: 6px; max-width: min(340px, calc(100vw - 16px)); }
#avDock.right .avd-strip { justify-content: flex-end; }
#avDock .avd-strip[hidden] { display: none; }
#avDock .avt { position: relative; width: 104px; height: 78px; border-radius: 10px; overflow: hidden; background: #0d1119; border: 2px solid rgba(255, 255, 255, .2); box-shadow: 0 4px 12px rgba(0, 0, 0, .35); cursor: zoom-in; }
#avDock .avt.big { width: 232px; height: 174px; cursor: zoom-out; }
#avDock .avt.talk { border-color: #3ddc84; box-shadow: 0 0 0 2px rgba(61, 220, 132, .5), 0 4px 12px rgba(0, 0, 0, .35); }
#avDock .avt video { position: absolute; inset: 0; width: 100% !important; height: 100% !important; object-fit: cover; display: block; }
#avDock .avt.me video { transform: scaleX(-1); }
#avDock .avt b { position: absolute; left: 4px; bottom: 4px; max-width: calc(100% - 8px); padding: 3px 6px; border-radius: 6px; background: rgba(0, 0, 0, .6); color: #fff; font-size: 11px; font-weight: 700; letter-spacing: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 760px), (max-height: 520px) {
  /* Phones: round icon buttons (the colour still shows on, off or not connected). */
  #avDock .avd-bar { gap: 4px; padding: 3px; }
  #avDock button.avd { width: 34px; height: 34px; padding: 0; justify-content: center; }
  #avDock button.avd span { display: none; }
  #avDock button.avd.avd-fold { width: auto; padding: 0 8px; }
  #avDock button.avd.avd-fold span { display: inline; }
  #avDock .avd-grip { height: 34px; width: 12px; }
  #avDock .avt { width: 72px; height: 54px; border-radius: 8px; }
  #avDock .avt.big { width: 168px; height: 126px; }
  #avDock .avt b { font-size: 10px; padding: 2px 4px; }
  /* Cameras stack in a column at the edge, so they cover less of the game. */
  #avDock .avd-strip { flex-direction: column; flex-wrap: wrap; max-width: none; max-height: 58vh; gap: 4px; }
  #avDock.up .avd-strip { flex-direction: column-reverse; }
  #avDock.right .avd-strip { align-items: flex-end; }
}
`;

export class AvDock {
  private o: AvDockOptions;
  private el: HTMLElement;
  private mic: HTMLButtonElement;
  private cam: HTMLButtonElement;
  private fold: HTMLButtonElement;
  private strip: HTMLElement;
  private err = '';
  private busy = false;
  private folded = false;
  private big = '';
  private held = false;
  private pos: { x: number; y: number; r?: boolean; u?: boolean } | null = null;
  private tiles = new Map<string, HTMLElement>();

  constructor(o: AvDockOptions) {
    this.o = o;
    if (!document.getElementById('avDockCss')) {
      const s = document.createElement('style'); s.id = 'avDockCss'; s.textContent = CSS; document.head.appendChild(s);
    }
    const el = document.createElement('div');
    el.id = 'avDock'; el.hidden = true;
    el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', 'Microphone and camera');
    el.innerHTML = `<div class="avd-bar"><span class="avd-grip" title="Drag to move">${GRIP}</span>`
      + '<button class="avd" data-k="mic" aria-label="Microphone"></button><button class="avd" data-k="cam" aria-label="Camera"></button>'
      + '<button class="avd avd-fold" data-k="fold" hidden></button></div><div class="avd-strip"></div>';
    document.body.appendChild(el);
    this.el = el;
    this.mic = el.querySelector('[data-k=mic]')!;
    this.cam = el.querySelector('[data-k=cam]')!;
    this.fold = el.querySelector('[data-k=fold]')!;
    this.strip = el.querySelector('.avd-strip')!;
    try {
      const p = JSON.parse(localStorage.getItem(`avdock-${o.game}`) ?? 'null');
      if (p && typeof p.x === 'number' && typeof p.y === 'number') this.pos = p;
      const f = localStorage.getItem(`avdock-${o.game}-fold`);
      this.folded = f === null ? !!o.foldOnPhone && (innerWidth <= 760 || innerHeight <= 520) : f === "1";
    } catch { /* fresh start */ }

    this.cam.addEventListener('click', () => void this.tap(true));
    this.fold.addEventListener('click', () => { this.folded = !this.folded; localStorage.setItem(`avdock-${o.game}-fold`, this.folded ? '1' : '0'); this.render(); });
    // MIC: a tap toggles it; with push-to-talk on, holding it talks.
    this.mic.addEventListener('click', () => { if (!this.o.ptt?.() || !this.live()) void this.tap(false); });
    const hold = (on: boolean) => {
      if (!this.o.ptt?.() || !this.live() || this.held === on) return;
      this.held = on; void voice.setMic(on).then(() => { this.render(); this.o.after?.(); });
    };
    this.mic.addEventListener('pointerdown', () => hold(true));
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => this.mic.addEventListener(ev, () => hold(false)));
    this.strip.addEventListener('click', e => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('.avt'); if (!t) return;
      this.big = this.big === t.dataset.id ? '' : t.dataset.id!;
      this.render();
    });
    this.dragging();
    voice.onChange(() => this.render());
    addEventListener('resize', () => this.place());
  }

  /** Voice is connected to this player's table. */
  private live() { const k = this.o.seat(); return !!k && !!voice.room && voice.key === k; }

  /** Why voice last failed to connect ('' when it didn't). */
  get error() { return this.err; }

  /** Connect (again), showing the reason when it fails. */
  async connect(manual: boolean) {
    if (this.busy || !this.o.seat()) return;
    this.busy = true; this.render();
    try { await this.o.join(); this.err = ''; }
    catch (e: any) {
      this.err = e?.message ?? 'Voice is unavailable';
      if (manual) this.o.toast?.(`Voice and cameras couldn't connect: ${this.err}. Tap MIC or CAM to try again.`);
    }
    this.busy = false; this.render(); this.o.after?.();
  }

  private async tap(cam: boolean) {
    if (!this.live()) return this.connect(true);
    if (cam) {
      const want = !voice.camOn;
      await voice.setCamera(want);
      if (want && !voice.camOn) this.o.toast?.('Your camera did not start. Allow camera access for this site in your browser, then tap CAM again.');
    } else {
      const want = !voice.micOn;
      await voice.setMic(want);
      if (want && !voice.micOn) this.o.toast?.('Your microphone did not start. Allow microphone access for this site in your browser, then tap MIC again.');
    }
    this.render(); this.o.after?.();
  }

  render() {
    const seated = !!this.o.seat();
    this.el.hidden = !seated;
    if (!seated) { this.clearTiles(); return; }
    const live = this.live();
    const ptt = !!this.o.ptt?.();
    const set = (b: HTMLButtonElement, on: boolean, what: 'MIC' | 'CAM') => {
      b.classList.toggle('on', live && on && !(what === 'MIC' && ptt && this.held));
      b.classList.toggle('hold', live && what === 'MIC' && ptt && this.held);
      b.classList.toggle('down', !live);
      b.setAttribute('aria-pressed', String(live && on));
      const icon = what === 'MIC' ? (live && on ? MIC : MIC_OFF) : (live && on ? CAM : CAM_OFF);
      const label = this.busy ? `${what} …` : what === 'MIC' && live && ptt ? (this.held ? 'TALKING' : 'HOLD TO TALK') : `${what} ${live && on ? 'ON' : 'OFF'}`;
      b.innerHTML = `${icon}<span>${label}</span>`;
      const name = what === 'MIC' ? 'Microphone' : 'Camera';
      b.title = !live ? (this.err ? `Voice isn't connected (${this.err}). Tap to try again.` : 'Voice isn\'t connected. Tap to connect.')
        : what === 'MIC' && ptt ? 'Push-to-talk is on: hold this button (or your talk key) to talk.'
        : `${name} is ${on ? 'on' : 'off'}. Tap to turn it ${on ? 'off' : 'on'}.`;
    };
    set(this.mic, voice.micOn, 'MIC');
    // A launcher party has the mic: say so instead of a plain "MIC OFF".
    if (live && voice.partyHasMic) {
      this.mic.classList.add('on'); this.mic.classList.remove('hold');
      this.mic.innerHTML = `${MIC}<span>${ptt ? 'PARTY · HOLD' : 'MIC: PARTY'}</span>`;
      this.mic.title = ptt ? 'You are talking in your launcher party. Hold this button (or your talk key) to talk in the party.'
        : 'You are talking in your launcher party, so the table can\'t hear you. Tap to talk at this table instead.';
    }
    set(this.cam, voice.camOn, 'CAM');
    this.renderTiles(live);
    this.place();
  }

  private renderTiles(live: boolean) {
    if (!this.o.strip || !live) { this.clearTiles(); this.fold.hidden = true; this.strip.hidden = true; return; }
    const me = voice.room?.localParticipant.identity ?? '';
    const names = new Map(voice.people.map(p => [p.id, p.name]));
    const want: { id: string; video: HTMLVideoElement; name: string; me: boolean }[] = [];
    if (voice.camOn && voice.localVideo) want.push({ id: me, video: voice.localVideo, name: 'You', me: true });
    voice.videos.forEach((video, id) => { if (!voice.blocked.has(id) && id !== me) want.push({ id, video, name: names.get(id) ?? 'Player', me: false }); });
    const ids = new Set(want.map(w => w.id));
    this.tiles.forEach((t, id) => { if (!ids.has(id)) { this.release(t); t.remove(); this.tiles.delete(id); } });
    for (const w of want) {
      let t = this.tiles.get(w.id);
      if (!t) {
        t = document.createElement('div'); t.className = 'avt'; t.dataset.id = w.id;
        t.innerHTML = '<b></b>';
        this.strip.appendChild(t); this.tiles.set(w.id, t);
      }
      // Move the live <video> into the tile (once): moving it again would restart it.
      if (w.video.parentElement !== t) { t.querySelectorAll('video').forEach(v => v !== w.video && v.remove()); t.prepend(w.video); void w.video.play().catch(() => {}); }
      t.querySelector('b')!.textContent = w.name;
      t.classList.toggle('me', w.me);
      t.classList.toggle('big', this.big === w.id);
      t.classList.toggle('talk', voice.isTalking(w.id, w.me));
      t.title = this.big === w.id ? 'Tap to make smaller' : 'Tap to make bigger';
    }
    this.fold.hidden = want.length === 0;
    this.fold.innerHTML = this.folded ? `<span>${want.length} ▸</span>` : '<span>▾</span>';
    this.fold.title = this.folded ? 'Show cameras' : 'Hide cameras';
    this.fold.setAttribute('aria-label', this.fold.title);
    this.strip.hidden = this.folded || want.length === 0;
  }

  /** Hand a video element back to the hidden host so it keeps playing (voice.ts owns it). */
  private release(t: HTMLElement) {
    const host = document.getElementById('lt-video-host');
    t.querySelectorAll('video').forEach(v => { if (host) host.appendChild(v); else v.remove(); });
  }

  private clearTiles() { this.tiles.forEach(t => { this.release(t); t.remove(); }); this.tiles.clear(); }

  /** Put the dock at its saved spot, or the game's default corner, kept inside the window. */
  private place() {
    if (this.el.hidden) return;
    const mode = innerWidth <= 760 ? 'p' : innerHeight <= 520 ? 'l' : 'd';
    const r = this.el.getBoundingClientRect();
    const o = this.o.offset ?? { x: 0, y: 0 };
    const c = (mode === 'p' ? this.o.phoneCorner : mode === 'l' ? this.o.landCorner : undefined) ?? this.o.corner ?? 'bl';
    let x: number, y: number;
    if (this.pos) { x = this.pos.x * innerWidth; y = this.pos.y * innerHeight; }
    else {
      const ox = (mode === 'p' ? o.px : mode === 'l' ? o.lx : undefined) ?? o.x;
      const oy = (mode === 'p' ? o.py : mode === 'l' ? o.ly : undefined) ?? o.y;
      x = c.endsWith('r') ? innerWidth - r.width - 8 - ox : 8 + ox;
      y = c.startsWith('b') ? innerHeight - r.height - 8 - oy : 8 + oy;
    }
    // Grow away from the nearest edges, so the cameras stay on screen.
    const right = this.pos ? !!this.pos.r : c.endsWith('r');
    const up = this.pos ? !!this.pos.u : c.startsWith('b');
    this.el.classList.toggle('right', right);
    this.el.classList.toggle('up', up);
    const w = this.el.offsetWidth, h = this.el.offsetHeight;
    if (this.pos) {
      // Keep the bar where it was dragged; the strip grows from it.
      if (right) x = Math.min(x, innerWidth - 8) - w; // stored x is the right edge for right-side docks
      if (up) y = Math.min(y, innerHeight - 8) - h;
    }
    x = Math.max(8, Math.min(innerWidth - w - 8, x));
    y = Math.max(2, Math.min(innerHeight - h - 8, y));
    this.el.style.left = `${Math.round(x)}px`;
    this.el.style.top = `${Math.round(y)}px`;
  }

  private dragging() {
    const grip = this.el.querySelector<HTMLElement>('.avd-grip')!;
    let sx = 0, sy = 0, ox = 0, oy = 0, on = false;
    grip.addEventListener('pointerdown', e => {
      on = true; sx = e.clientX; sy = e.clientY;
      const r = this.el.getBoundingClientRect(); ox = r.left; oy = r.top;
      grip.setPointerCapture(e.pointerId); this.el.classList.add('drag'); e.preventDefault();
    });
    grip.addEventListener('pointermove', e => {
      if (!on) return;
      const w = this.el.offsetWidth, h = this.el.offsetHeight;
      const x = Math.max(8, Math.min(innerWidth - w - 8, ox + e.clientX - sx));
      const y = Math.max(8, Math.min(innerHeight - h - 8, oy + e.clientY - sy));
      this.el.style.left = `${x}px`; this.el.style.top = `${y}px`;
    });
    const end = () => {
      if (!on) return;
      on = false; this.el.classList.remove('drag');
      const r = this.el.getBoundingClientRect();
      const right = r.left + r.width / 2 > innerWidth / 2, up = r.top + r.height / 2 > innerHeight / 2;
      this.pos = { x: (right ? r.right : r.left) / innerWidth, y: (up ? r.bottom : r.top) / innerHeight, r: right, u: up };
      localStorage.setItem(`avdock-${this.o.game}`, JSON.stringify(this.pos));
      this.place();
    };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    // Double-click the grip to put the dock back in its usual corner.
    grip.addEventListener('dblclick', () => { this.pos = null; localStorage.removeItem(`avdock-${this.o.game}`); this.place(); });
  }
}
