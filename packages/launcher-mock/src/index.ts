/**
 * Development stand-in for the Game Launcher. It implements the launcher side of docs/launcher-sync.md so the game
 * can be played end to end locally, and doubles as a reference for building those endpoints in the real launcher.
 * Not for production: logins are just a name, and data lives in one JSON file.
 */
import cors from 'cors';
import express from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SignJWT, jwtVerify } from 'jose';
import { ordinal, rate, rating, type Rating } from 'openskill';
import { mockLook } from './looks.js';

const PORT = Number(process.env.PORT ?? 4000);
const JWT_SECRET = new TextEncoder().encode(process.env.LAUNCHER_JWT_SECRET ?? 'dev-launcher-secret');
const RESULT_SECRET = process.env.LAUNCHER_RESULT_SECRET ?? 'dev-result-secret';
const AUDIENCE = 'last-card';
const ISSUER = 'lastcard-dev-launcher';
const FILE = path.resolve(process.env.DATA_FILE ?? './data/launcher.json');

/** Rating shown to players: OpenSkill's conservative estimate (mu - 3 sigma) scaled so new players start at 1200. */
const display = (r: Rating) => Math.round(1200 + 40 * ordinal(r));

interface Ladder { r: Rating; games: number; wins: number; losses: number }
interface PlayerRec {
  id: string; name: string;
  /** Shared across every launcher game: mic, camera and volume. */
  shared: Record<string, unknown>;
  /** Per-game settings, e.g. games['last-card'] = { avatar, seatColor, graphics, layout }. */
  games: Record<string, Record<string, unknown>>;
  /** key "game:ladder" or "overall". */
  ladders: Record<string, Ladder>;
  casual: Record<string, { wins: number; losses: number }>;
  recent: { matchId: string; game: string; ladder: string | null; place: number; players: number; cash: number; delta: number | null; at: string }[];
}
interface Db { players: Record<string, PlayerRec>; matches: Record<string, unknown>; reports: unknown[] }

const db: Db = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { players: {}, matches: {}, reports: [] };
const save = () => { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(db, null, 1)); };

const player = (id: string, name = 'Player'): PlayerRec =>
  (db.players[id] ??= { id, name, shared: { micVolume: 80, speakerVolume: 70, noiseSuppression: true }, games: {}, ladders: {}, casual: {}, recent: [] });
const ladder = (p: PlayerRec, key: string): Ladder => (p.ladders[key] ??= { r: rating(), games: 0, wins: 0, losses: 0 });

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '64kb', verify: (req: any, _res, buf) => { req.rawBody = buf.toString('utf8'); } }));

async function auth(req: express.Request): Promise<PlayerRec> {
  const h = req.header('authorization');
  if (!h?.startsWith('Bearer ')) throw new Error('missing token');
  const { payload } = await jwtVerify(h.slice(7), JWT_SECRET, { audience: AUDIENCE, issuer: ISSUER });
  return player(payload.sub!, String(payload.name));
}
const guard = (fn: (req: express.Request, res: express.Response, p: PlayerRec) => unknown) =>
  async (req: express.Request, res: express.Response) => {
    let p: PlayerRec;
    try { p = await auth(req); } catch { return res.status(401).json({ error: 'Sign in again' }); }
    try { await fn(req, res, p); } catch (e: any) { res.status(400).json({ error: e.message }); }
  };

async function issue(p: PlayerRec) {
  return new SignJWT({ name: p.name }).setProtectedHeader({ alg: 'HS256' }).setSubject(p.id).setIssuer(ISSUER).setAudience(AUDIENCE)
    .setIssuedAt().setExpirationTime('1h').sign(JWT_SECRET);
}

/* ---------------- dev sign-in (the real launcher has its own accounts) */
app.post('/dev/login', async (req, res) => {
  const name = String(req.body?.name ?? '').trim().slice(0, 24);
  if (!name) return res.status(400).json({ error: 'name required' });
  const p = player('p_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name);
  p.name = name; save();
  res.json({ token: await issue(p), player: { id: p.id, name: p.name } });
});

/* ---------------- token refresh: the game calls this before its token expires */
app.post('/v1/games/:game/token', guard(async (_req, res, p) => res.json({ token: await issue(p) })));

/* ---------------- profile and settings */
app.get('/v1/me', guard((_req, res, p) => res.json({ id: p.id, displayName: p.name })));
app.get('/v1/looks', guard((req, res) => {
  const ids = String(req.query.ids ?? '').split(',').filter(Boolean).slice(0, 20);
  res.json({ looks: Object.fromEntries(ids.map((id) => [id, mockLook(id, (db.players as Record<string, { name?: string }>)[id]?.name ?? id)])) });
}));

app.get('/v1/me/settings', guard((req, res, p) => {
  const game = String(req.query.game ?? '');
  res.json({ shared: p.shared, game: game ? p.games[game] ?? {} : {} });
}));

app.put('/v1/me/settings', guard((req, res, p) => {
  const game = String(req.query.game ?? '');
  const { shared, game: g } = req.body ?? {};
  if (shared && typeof shared === 'object') Object.assign(p.shared, shared);
  if (game && g && typeof g === 'object') p.games[game] = { ...(p.games[game] ?? {}), ...g };
  save();
  res.json({ shared: p.shared, game: game ? p.games[game] ?? {} : {} });
}));

app.get('/v1/me/stats', guard((req, res, p) => {
  const game = String(req.query.game ?? '');
  const lad = Object.fromEntries(Object.entries(p.ladders).filter(([k]) => k.startsWith(game + ':')).map(([k, l]) => [k.split(':')[1], { rating: display(l.r), games: l.games, wins: l.wins, losses: l.losses }]));
  const o = p.ladders.overall;
  res.json({ ladders: lad, overall: o ? { rating: display(o.r), games: o.games, wins: o.wins, losses: o.losses } : null, casual: p.casual[game] ?? { wins: 0, losses: 0 }, recent: p.recent.filter(r => r.game === game).slice(0, 25) });
}));

/* ---------------- leaderboards: /v1/leaderboards/last-card/table, or /v1/leaderboards/all/overall */
app.get('/v1/leaderboards/:game/:ladder', guard((req, res) => {
  const key = req.params.ladder === 'overall' ? 'overall' : `${req.params.game}:${req.params.ladder}`;
  const rows = Object.values(db.players).filter(p => p.ladders[key]).map(p => ({ playerId: p.id, displayName: p.name, rating: display(p.ladders[key].r), games: p.ladders[key].games, wins: p.ladders[key].wins, losses: p.ladders[key].losses }))
    .sort((a, b) => b.rating - a.rating).slice(0, 100);
  res.json(rows);
}));

/* ---------------- signed calls from game servers */
function verifySignature(req: any): boolean {
  const sig = String(req.header('x-game-signature') ?? '');
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(sig);
  if (!m) return false;
  if (Math.abs(Date.now() / 1000 - Number(m[1])) > 300) return false;
  const want = createHmac('sha256', RESULT_SECRET).update(`${m[1]}.${req.rawBody}`).digest();
  return timingSafeEqual(want, Buffer.from(m[2], 'hex'));
}

app.post('/v1/matches', (req, res) => {
  if (!verifySignature(req)) return res.status(401).json({ error: 'bad signature' });
  const r = req.body;
  if (r?.schema !== 1 || !r.matchId || !Array.isArray(r.seats)) return res.status(422).json({ error: 'bad result' });
  if (db.matches[r.matchId]) return res.status(200).json(db.matches[r.matchId]); // idempotent replay

  const humans = r.seats.filter((s: any) => s.playerId && !s.bot);
  const recs = humans.map((s: any) => player(s.playerId, s.displayName));
  const ratings: any[] = [];
  // Ratings move only for ranked matches with at least two people. Bots never count.
  if (r.ranked && r.ladder && humans.length >= 2) {
    for (const key of [`${r.game}:${r.ladder}`, 'overall']) {
      const before = recs.map((p: PlayerRec) => ladder(p, key).r);
      const after = rate(before.map((x: Rating) => [x]), { rank: humans.map((s: any) => s.place) });
      recs.forEach((p: PlayerRec, i: number) => {
        const l = ladder(p, key);
        const row = ratings.find(x => x.playerId === p.id) ?? (ratings.push({ playerId: p.id, ladder: r.ladder }), ratings[ratings.length - 1]);
        if (key === 'overall') { row.overallBefore = display(l.r); row.overallAfter = display(after[i][0]); }
        else { row.before = display(l.r); row.after = display(after[i][0]); }
        l.r = after[i][0]; l.games++;
        humans[i].place === 1 ? l.wins++ : l.losses++;
      });
    }
  } else {
    humans.forEach((s: any, i: number) => {
      const c = (recs[i].casual[r.game] ??= { wins: 0, losses: 0 });
      s.place === 1 ? c.wins++ : c.losses++;
    });
  }
  humans.forEach((s: any, i: number) => {
    const d = ratings.find(x => x.playerId === s.playerId);
    recs[i].recent.unshift({ matchId: r.matchId, game: r.game, ladder: r.ranked ? r.ladder : null, place: s.place, players: r.seats.length, cash: s.finalCash, delta: d ? d.after - d.before : null, at: r.endedAt });
    recs[i].recent = recs[i].recent.slice(0, 50);
  });
  const reply = { matchId: r.matchId, ratings };
  db.matches[r.matchId] = reply;
  save();
  res.status(201).json(reply);
});

app.post('/v1/reports', (req, res) => {
  if (!verifySignature(req)) return res.status(401).json({ error: 'bad signature' });
  db.reports.push(req.body);
  save();
  res.status(202).json({ ok: true });
});

app.listen(PORT, () => console.log(`Dev launcher on :${PORT} (JWT secret and result secret are dev defaults unless set)`));
