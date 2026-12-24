# Car screen build

This folder is the game for **car screens**: the family's car media player (BackseatCinema), where kids play
with no internet and pass the touch screen around. The game site (Family Game Launcher) fetches this folder
(its `car-games.json`) and sends it to paired cars. Finished games go back to the site when the car is online
and count for XP, badges and history, never ranks.

- `src/main.ts`: the car game, using the same rules as the online game (`packages/rules`).
- `src/kit.ts`, `kit.css`: the car kit, the same in every game. Save after every move, robots, the
  "It's Milo's turn!" cover between kids, and the result card all come from the car player's SDK
  (`/ui/car-sdk.js`, see BackseatCinema `docs/CAR_GAMES.md`).
- `game.js`: built from `src` with `npm run build:car`. It is committed; CI checks it is up to date.
- `car.json`: name, colour, icon, player counts for the car's Games tab.

To try it, run the car player locally (BackseatCinema `docs/CAR_GAMES.md`, "Trying a game").
