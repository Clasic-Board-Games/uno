# Last Card

A colour-matching, shed-your-hand card game for family nights, on a 3D table with animations. Original name and art
(hex-centred cards, a corner shape per colour for colour-blind players); the rules follow the classic printed game.

* **Ranked**: official rules, one round, first out wins. Three ladders by table size: Duel (2), Table (3 to 4),
  Party (5 to 10). Ratings live in the family game launcher.
* **Casual**: race to 250 or 500 points plus house rules: stacking, Seven-O, jump-in, draw until you can play, and
  the modern 112-card deck (Shuffle Hands and three Swap Hands wilds).
* **Rules covered**: 108-card deck, 7 cards each, first card flipped until it is a number (2022 rule), draw one and
  optionally play it, Reverse acts as Skip with 2 players, Wild +4 legality and challenge (bluffer draws 4, otherwise
  the challenger draws 6), LAST CARD call and catch (+2), going out on a Draw card still makes the next player draw,
  scoring (numbers face value, actions 20, wilds 50).
* 2 to 10 players, bots at four levels (Easy, Normal, Hard, Expert), lobby, quick match, create table, spectators,
  chat and LiveKit voice. Plays on phones held sideways and on computers (side panel with players, chat and log).

## Layout

| Package | What |
| --- | --- |
| `packages/rules` | Pure TypeScript rules engine, bots and per-seat views (tests in `test/`). |
| `packages/server` | Colyseus server: lobby, tables, bots, signed results to the launcher, voice tokens. Also serves the built client. |
| `packages/client` | Vite + plain TypeScript client: lobby, create table, 3D table, rankings, profile. |
| `packages/launcher-mock` | A small dev launcher (sign-in, settings, OpenSkill ratings) for local play. |

The launcher contract is in [`docs/launcher-sync.md`](docs/launcher-sync.md). In production the game runs as its own
container behind the launcher at `/play/last-card/` (see the launcher repo's `games/last-card/`).

## Develop

```bash
npm install
npm run dev      # dev launcher :4000, game server :2567, client :5173 (dev name sign-in)
npm test         # rules + server tests
npm run build
```

Docker: `docker build -f deploy/Dockerfile --build-arg VITE_BASE=/play/last-card/ .`
