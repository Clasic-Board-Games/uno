import { getToken } from './auth.js';
import { GAME_ID, LAUNCHER_API } from './config.js';

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(LAUNCHER_API + path, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${getToken()}`, ...(init.headers ?? {}) } });
  if (!r.ok) throw new Error(`Launcher ${r.status}`);
  return r.json();
}

export interface SharedSettings { micVolume: number; speakerVolume: number; noiseSuppression: boolean }
export interface GameSettings { seatColor: string; layout: string; colorHelp: boolean; savedPresets?: { name: string; rules: unknown }[] }
export interface Settings { shared: SharedSettings; game: GameSettings }
export interface LadderStat { rating: number; games: number; wins: number; losses: number }
export interface Stats { ladders: Record<string, LadderStat>; overall: LadderStat | null; casual: { wins: number; losses: number }; recent: { matchId: string; ladder: string | null; place: number; players: number; cash: number; delta: number | null; at: string }[] }
export interface BoardRow { playerId: string; displayName: string; rating: number; games: number; wins: number; losses: number }

export const DEFAULTS: Settings = {
  shared: { micVolume: 80, speakerVolume: 70, noiseSuppression: true },
  game: { seatColor: '#ff5a36', layout: 'auto', colorHelp: false, savedPresets: [] },
};

export async function loadSettings(): Promise<Settings> {
  const s = await call<Partial<Settings>>(`/v1/me/settings?game=${GAME_ID}`);
  return { shared: { ...DEFAULTS.shared, ...(s.shared ?? {}) }, game: { ...DEFAULTS.game, ...(s.game ?? {}) } };
}
export const saveSettings = (patch: { shared?: Partial<SharedSettings>; game?: Partial<GameSettings> }) =>
  call<Settings>(`/v1/me/settings?game=${GAME_ID}`, { method: 'PUT', body: JSON.stringify(patch) });
export const loadStats = () => call<Stats>(`/v1/me/stats?game=${GAME_ID}`);
export const loadBoard = (ladder: string) => call<BoardRow[]>(ladder === 'overall' ? '/v1/leaderboards/all/overall' : `/v1/leaderboards/${GAME_ID}/${ladder}`);
