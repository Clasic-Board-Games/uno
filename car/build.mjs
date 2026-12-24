// Builds car/game.js from car/src (npm run build:car). The car player loads it from car/index.html.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
await build({
  entryPoints: [path.join(here, 'src', 'main.ts')],
  outfile: path.join(here, 'game.js'),
  bundle: true,
  format: 'iife',
  target: 'es2020',
  charset: 'utf8',
  legalComments: 'none',
  banner: { js: '// Built by car/build.mjs from car/src (npm run build:car). Do not edit.' },
  logLevel: 'warning',
});
