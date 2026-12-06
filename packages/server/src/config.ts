import path from 'node:path';

const env = process.env;
const list = (v: string | undefined) => (v ? v.split(',').map(s => s.trim()).filter(Boolean) : []);

export const config = {
  port: Number(env.PORT ?? 2567),
  /** Browser origins allowed to call the HTTP API. Empty means allow any (fine for local dev only). */
  clientOrigins: list(env.CLIENT_ORIGINS),
  dataDir: path.resolve(env.DATA_DIR ?? './data'),
  /** Built client to serve at / (one container for game server and client). Empty: API and WebSocket only. */
  clientDir: env.CLIENT_DIR ? path.resolve(env.CLIENT_DIR) : '',
  /** Accept unsigned "dev:<name>" tokens. Never enable in production. */
  devAuth: env.DEV_AUTH === '1',
  gameId: env.GAME_ID ?? 'last-card',
  /** Pause before each bot move, so people can follow the table. */
  botDelayMs: Number(env.BOT_DELAY_MS ?? 700),
  launcher: {
    /** Base URL of the launcher API, e.g. https://launcher.example.com/api */
    apiUrl: env.LAUNCHER_API_URL ?? '',
    /** Where the launcher publishes its public signing keys (RS256/ES256). Preferred. */
    jwksUrl: env.LAUNCHER_JWKS_URL ?? '',
    /** Shared HS256 secret, if the launcher signs player tokens that way instead. */
    jwtSecret: env.LAUNCHER_JWT_SECRET ?? '',
    issuer: env.LAUNCHER_ISSUER || undefined,
    audience: env.LAUNCHER_AUDIENCE ?? 'last-card',
    /** Shared secret used to sign match results sent to the launcher. */
    resultSecret: env.LAUNCHER_RESULT_SECRET ?? '',
  },
  livekit: {
    url: env.LIVEKIT_URL ?? '',
    apiKey: env.LIVEKIT_API_KEY ?? '',
    apiSecret: env.LIVEKIT_API_SECRET ?? '',
  },
};

export type Config = typeof config;
