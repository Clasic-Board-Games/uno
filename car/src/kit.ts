// Car screen kit: the same in every game's car/ folder (copied, not shared, so each repo builds alone).
// The car player (BackseatCinema) gives window.BackseatGames: players, saving, the "It's Milo's turn!" cover and
// the result card. A game supplies its rules (from packages/rules) and how to draw a turn; run() does the rest:
// save after every move, robots take their turns, a cover when a different kid is up, the result at the end.

export interface Seat { seat: number; name: string; color: string; bot: boolean; level?: 'easy' | 'normal' | 'hard'; kid?: string }
export interface Match<S> { matchId: string; seats: Seat[]; options: Record<string, unknown>; state: S | null }
interface SDK {
  start<S>(): Promise<Match<S>>;
  save(state: unknown, turn?: string): Promise<void>;
  cover(seat: number, note?: string, o?: { force?: boolean }): Promise<void>;
  resetCover(): void;
  finish(r: { places: number[]; stats?: Record<string, number>[]; endReason?: string; rounds?: number; title?: string }): Promise<unknown>;
  menu(): void;
  wait(ms: number): Promise<void>;
  toast(msg: string): void;
}
declare global { interface Window { BackseatGames: SDK } }

export const sdk = (): SDK => window.BackseatGames;
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

export interface Game<S> {
  /** A new game for these seats (seat order = turn order). */
  create(m: Match<S>): S;
  /** Whose turn it is (a seat number), or null when the game is over. */
  turn(s: S): number | null;
  /** Places for every seat (1 = winner) and a line about how it ended; called once the game is over. */
  result(s: S): { places: number[]; stats?: Record<string, number>[]; endReason?: string; rounds?: number };
  /** "Milo's turn · round 3", for "Keep playing?" on the Games tab. */
  status(s: S, seats: Seat[]): string;
  /** Draw everything. me: the seat whose kid has the screen (null while robots play or after the game). */
  render(s: S, me: number | null): void;
  /** A robot plays its whole turn (animating as it goes). Return when its turn is done. */
  bot(s: S, seat: number, level: Seat['level']): Promise<void>;
  /** Nothing on screen is secret (everyone flips their own pile): no turn cover between kids. */
  noCover?: boolean;
  /** Called once with the game's context, before anything is drawn. */
  ready?(ctx: Ctx<S>): void;
  /** Shown on the cover card for the next kid ("Ava drew a purple card."). */
  coverNote?(s: S, seat: number): string | undefined;
}

export interface Ctx<S> { state: S; seats: Seat[]; options: Record<string, unknown>; done(): Promise<void>; save(): void; busy: boolean }

/** Start the game. Call ctx.done() after a kid finishes their turn (or after any move that changes whose turn it is). */
export async function run<S>(game: Game<S>): Promise<Ctx<S>> {
  const m = await sdk().start<S>();
  const ctx: Ctx<S> = {
    state: m.state ?? game.create(m),
    seats: m.seats,
    options: m.options || {},
    busy: false,
    save: () => { void sdk().save(ctx.state, game.status(ctx.state, ctx.seats)); },
    done: async () => {
      if (ctx.busy) return;
      ctx.busy = true;
      try {
        for (;;) {
          ctx.save();
          const t = game.turn(ctx.state);
          if (t === null) {
            game.render(ctx.state, null);
            await sleep(900);
            await sdk().finish(game.result(ctx.state));
            return;
          }
          const seat = ctx.seats[t];
          if (seat.bot) {
            game.render(ctx.state, null);
            await sleep(500);
            await game.bot(ctx.state, t, seat.level);
            continue;
          }
          game.render(ctx.state, null);
          if (!game.noCover) await sdk().cover(t, game.coverNote?.(ctx.state, t));
          game.render(ctx.state, t);
          return;
        }
      } finally {
        ctx.busy = false;
      }
    },
  };
  game.ready?.(ctx);
  await ctx.done();
  return ctx;
}

/** The strip of players along the top: name chips in each kid's colour, the one whose turn it is lit up. */
export function seatsBar(seats: Seat[], turn: number | null, extra: (i: number) => string = () => ''): string {
  return `<div class="k-seats">${seats.map((s, i) => `<div class="k-seat ${turn === i ? 'on' : ''}" style="--sc:${esc(s.color)}">
    <span class="k-dot">${s.bot ? '🤖' : esc(s.name.slice(0, 1).toUpperCase())}</span><span class="k-nm">${esc(s.name)}</span>${extra(i)}</div>`).join('')}</div>`;
}

/** Places from scores: higher (or lower, with low = true) is better; ties share a place. */
export function placesFrom(scores: number[], low = false): number[] {
  return scores.map((x) => 1 + scores.filter((y) => (low ? y < x : y > x)).length);
}
