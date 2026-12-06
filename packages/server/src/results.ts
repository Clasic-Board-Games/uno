import { type GameState, type LadderId, type Rules } from '@lastcard/rules';

/** One finished match, as sent to the launcher. Schema documented in docs/launcher-sync.md. */
export interface MatchResult {
  schema: 1;
  matchId: string;
  game: string;
  ranked: boolean;
  ladder: LadderId | null;
  tableName: string;
  rules: Rules;
  startedAt: string;
  endedAt: string;
  endReason: string;
  rounds: number;
  seed: number;
  seats: SeatResult[];
}

export interface SeatResult {
  seat: number;
  /** Launcher player id, or null for a bot seat. */
  playerId: string | null;
  displayName: string;
  bot: boolean;
  botLevel: number | null;
  /** 1 = winner. Equal score (and equal tie-breaks) shares a place. */
  place: number;
  /** Final score. Named finalCash because that is the launcher's shared score field. */
  finalCash: number;
  /** Always 0: Last Card has no turn timer. Kept for the launcher's shared schema. */
  timedOutTurns: number;
  /** The player left or dropped and a bot finished the game for them. */
  leftEarly: boolean;
  /** Extra per-seat stats. The launcher stores every numeric key; its manifest decides which it shows. */
  stats: {
    finalScore: number; pointsLeft: number; cardsLeft: number; roundsWon: number; cardsPlayed: number; cardsDrawn: number;
    wilds: number; actions: number; plus4: number; challengesWon: number; challengesLost: number; caught: number;
    caughtOthers: number; calls: number; won: number;
  };
}

export interface SeatMeta { left: boolean }

export function buildResult(opts: { matchId: string; game: string; tableName: string; state: GameState; seats: SeatMeta[] }): MatchResult {
  const { state: s } = opts;
  if (s.phase.k !== 'over' || !s.final) throw new Error('Game is not over');
  return {
    schema: 1,
    matchId: opts.matchId,
    game: opts.game,
    ranked: s.ladder !== null,
    ladder: s.ladder,
    tableName: opts.tableName,
    rules: s.rules,
    startedAt: new Date(s.startedAt).toISOString(),
    endedAt: new Date(s.endedAt ?? Date.now()).toISOString(),
    endReason: s.phase.reason,
    rounds: s.round,
    seed: s.seed,
    seats: s.final.map(f => {
      const p = s.players[f.seat], m = opts.seats[f.seat], st = s.stats[f.seat];
      return {
        seat: f.seat, playerId: p.bot ? null : p.id, displayName: p.name, bot: p.bot,
        botLevel: p.bot ? p.level : null, place: f.place, finalCash: f.total, timedOutTurns: 0, leftEarly: m?.left ?? false,
        stats: {
          finalScore: f.total, pointsLeft: f.left, cardsLeft: f.cardsLeft, roundsWon: f.roundsWon,
          cardsPlayed: st.cardsPlayed, cardsDrawn: st.drawn, wilds: st.wilds, actions: st.actions, plus4: st.plus4,
          challengesWon: st.challengesWon, challengesLost: st.challengesLost, caught: st.caught, caughtOthers: st.caughtOthers,
          calls: st.calls, won: f.place === 1 ? 1 : 0,
        },
      };
    }).sort((a, b) => a.seat - b.seat),
  };
}
