import { canAct, playable, canJump, top, type FinalSeat, type GameEvent, type GameState, type LogLine, type Phase, type RoundResult } from './engine.js';
import type { LadderId, Rules } from './modes.js';
import type { Card, Color } from './types.js';

export interface SeatView {
  id: string; name: string; bot: boolean; level: number;
  handCount: number; score: number;
  /** Down to one card and called it. */
  called: boolean;
  /** Down to one card, not called, and still catchable. */
  exposed: boolean;
}

export interface YourView {
  seat: number;
  hand: Card[];
  /** Card ids you can play now (on your turn, or jump-in). */
  playable: number[];
  canAct: boolean;
}

export interface GameView {
  rules: Rules;
  ladder: LadderId | null;
  players: SeatView[];
  you: YourView | null;
  top: Card;
  /** The top few discards, oldest first, for the 3D pile. */
  pile: Card[];
  color: Color;
  dir: 1 | -1;
  cur: number;
  phase: Phase;
  pending: number;
  pendingKind: 'd2' | 'wd4' | null;
  deck: number;
  round: number;
  events: GameEvent[];
  log: LogLine[];
  rounds: RoundResult[];
  final: FinalSeat[] | null;
}

/** What one seat (or a spectator, seat null) may see. Other hands stay private until a round is scored. */
export function viewFor(s: GameState, seat: number | null): GameView {
  const me = seat !== null ? s.players[seat] : null;
  const play = seat !== null ? playable(s, seat).map(c => c.id) : [];
  if (seat !== null && seat !== s.cur && s.rules.jumpIn) me!.hand.forEach(c => { if (canJump(s, seat, c)) play.push(c.id); });
  return {
    rules: s.rules,
    ladder: s.ladder,
    players: s.players.map((p, i) => ({
      id: p.id, name: p.name, bot: p.bot, level: p.level, handCount: p.hand.length, score: p.score,
      called: p.hand.length === 1 && p.called, exposed: s.exposed === i,
    })),
    you: me && seat !== null ? { seat, hand: me.hand.slice(), playable: play, canAct: canAct(s, seat) } : null,
    top: top(s),
    pile: s.pile.slice(-6),
    color: s.color,
    dir: s.dir,
    cur: s.cur,
    phase: s.phase,
    pending: s.pending,
    pendingKind: s.pendingKind,
    deck: s.deck.length,
    round: s.round,
    events: s.events.slice(),
    log: s.log.slice(-60),
    rounds: s.rounds.slice(-12),
    final: s.final,
  };
}
