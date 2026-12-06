import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Room } from 'colyseus.js';
import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { config } from '../src/config.js';

let port = 0;
let shutdown: () => Promise<void>;
let launcherHits: any[] = [];

beforeAll(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lastcard-'));
  // A fake launcher that records results.
  const fake = createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
      launcherHits.push({ url: req.url, headers: req.headers, body: JSON.parse(body || '{}') });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ratings: [] }));
    });
  });
  await new Promise<void>(r => fake.listen(0, r));
  Object.assign(config, { devAuth: true, dataDir: dir, botDelayMs: 0 });
  Object.assign(config.launcher, { apiUrl: `http://127.0.0.1:${(fake.address() as any).port}`, resultSecret: 'test-secret' });
  const { Outbox } = await import('../src/outbox.js');
  const ob = await import('../src/outbox.js');
  // rebind the shared outbox to the test settings
  Object.assign((ob.outbox as any).opts, { dataDir: dir, apiUrl: config.launcher.apiUrl, secret: 'test-secret' });
  (ob.outbox as any).dir = path.join(dir, 'outbox');
  await ob.outbox.start(200);
  void Outbox;
  const { createApp } = await import('../src/app.js');
  const { gameServer } = createApp();
  port = 30000 + Math.floor(Math.random() * 20000);
  await gameServer.listen(port);
  shutdown = async () => { ob.outbox.stop(); await gameServer.gracefullyShutdown(false); fake.close(); };
});

afterAll(async () => { await shutdown?.(); });

function client(name: string) {
  const c = new Client(`ws://127.0.0.1:${port}`);
  c.auth.token = `dev:${name}`;
  return c;
}

/** Plays whatever is asked of this seat with simple legal moves: play the first card that fits, else draw, else keep. */
function autoplay(room: Room) {
  let last: any = null, tries = 0, key = '';
  const moves = (t: any) => {
    const v = t.view, ph = v.phase, me = v.you;
    if (ph.k === 'roundEnd') return [{ t: 'next' }];
    if (ph.k === 'challenge') return [{ t: 'challenge', yes: false }];
    const target = (me.seat + 1) % v.players.length;
    const playIt = (id: number) => ({ t: 'play', card: id, color: 'r', target, call: true });
    if (ph.k === 'drawn') return [playIt(ph.card), { t: 'keep' }];
    if (v.cur !== me.seat) return [];
    return [...me.playable.slice(0, 4).map(playIt), { t: 'draw' }];
  };
  const go = () => {
    const list = moves(last);
    if (tries < list.length) room.send('act', list[tries]);
  };
  room.onMessage('error', () => { if (last) { tries++; go(); } });
  room.onMessage('table', (t: any) => {
    if (!t.view || t.status !== 'playing' || !t.view.you?.canAct) return;
    const k = JSON.stringify([t.view.phase, t.view.cur, t.view.log.at(-1)?.at, t.view.log.length]);
    if (k === key) return;
    key = k; last = t; tries = 0; go();
  });
}

describe('table room', () => {
  it('rejects players without a token', async () => {
    const c = new Client(`ws://127.0.0.1:${port}`);
    await expect(c.create('table', {})).rejects.toBeTruthy();
  });

  it('plays a full ranked quick game with two people and bots, hides hands, and reports the result', async () => {
    const a = await client('Ana').create('table', { quickLadder: 'table', settings: { players: 4 }, botLevel: 'mix' });
    const b = await client('Ben').joinById(a.roomId);
    const spec = await client('Cy').joinById(a.roomId, { spectate: true });
    const errors: string[] = [];
    [a, b].forEach(r => r.onMessage('error', (e: string) => errors.push(e)));
    expect(a.roomId).toBeTruthy();
    let specView: any = null;
    spec.onMessage('table', (t: any) => (specView = t));
    for (const r of [spec]) { r.onMessage('chat', () => {}); r.onMessage('chatHistory', () => {}); r.onMessage('result', () => {}); }
    for (const r of [a, b]) { r.onMessage('chat', () => {}); r.onMessage('chatHistory', () => {}); r.onMessage('ratings', () => {}); }
    autoplay(a);
    autoplay(b);
    const done = new Promise<any>(res => a.onMessage('result', res));
    b.onMessage('result', () => {});
    let lastA: any = null;
    a.onMessage('table', (t: any) => (lastA = t));
    await new Promise(r => setTimeout(r, 200));
    expect(lastA.hostId).toBe('dev-ana');
    b.send('start'); // not host: ignored
    await new Promise(r => setTimeout(r, 100));
    expect(errors).toContain('Only the host can do that');
    a.send('start');
    const result = await done;
    expect(result.ranked).toBe(true);
    expect(result.ladder).toBe('table');
    expect(result.seats.every((s: any) => typeof s.finalCash === 'number' && typeof s.stats.cardsPlayed === 'number')).toBe(true);
    expect(result.seats).toHaveLength(4);
    expect(result.seats.filter((s: any) => s.bot)).toHaveLength(2);
    expect(result.seats.find((s: any) => s.playerId === 'dev-ben')).toBeTruthy();
    expect(specView.spectator).toBe(true);
    expect(specView.view.you).toBeNull();
    expect(JSON.stringify(specView.view.players)).not.toContain('"hand"');
    // outbox delivered it, signed, with an idempotency key
    for (let i = 0; i < 50 && !launcherHits.length; i++) await new Promise(r => setTimeout(r, 100));
    const hit = launcherHits.find(h => h.url === '/v1/matches');
    expect(hit.body.matchId).toBe(result.matchId);
    expect(hit.headers['idempotency-key']).toBe(result.matchId);
    expect(hit.headers['x-game-signature']).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    await Promise.all([a.leave(), b.leave(), spec.leave()]);
  }, 60000);

  it('voice tokens are refused to non-seated players', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/voice-token`, { method: 'POST', headers: { authorization: 'Bearer dev:Zed', 'content-type': 'application/json' }, body: JSON.stringify({ room: 'table:nope' }) });
    expect([403, 503]).toContain(res.status);
  });
});
