// FARLANES II — the hand-in (Node 22, standard library only). The game is this directory's
// game/ folder, plain static files a desktop browser loads offline, and this program hands it
// in: it copies game/ and screenshots/ from beside this file to /output and writes
// /output/dossier.json, the summary the judge reads, with the vendored make.fun library.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's own caps: only text_max_bytes shapes the bytes; the rest refuse an entry the
// scorer would refuse (more than 4 screenshots or one over 256 KiB; more than 993 files in
// game/ or 48 MiB of game files in all; a path under game/ over 1000 bytes).
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: DOSSIER_MAX_BYTES },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(handInSummary(out, dossier.length));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(handInReport(out, err));
  process.exitCode = 1;
}

/**
 * One line on stdout for a good hand-in: what was copied and how big the dossier is, so a
 * local run shows the entry is complete before it is ever submitted.
 */
function handInSummary(dir: string, dossierBytes: number): string {
  let files = 0;
  let bytes = 0;
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) { files += 1; bytes += lstatSync(p).size; }
    }
  };
  try {
    walk(join(dir, 'game'));
  } catch {
    // handInReport below would have caught a missing game/; the summary stays silent.
  }
  let shots = 0;
  try {
    shots = readdirSync(join(dir, 'screenshots')).filter((n) => !n.startsWith('.')).length;
  } catch {
    shots = 0;
  }
  return `main.ts: handed in ${files} game files (${bytes} bytes), ${shots} screenshot${shots === 1 ? '' : 's'}, dossier.json ${dossierBytes} bytes.`;
}

/**
 * What main.ts prints on stderr when buildDossier refuses: the common caps it can check
 * quickly (screenshots, game/ size and count, index.html), then buildDossier's own words.
 */
function handInReport(dir: string, err: Error): string {
  const found: string[] = [];
  const shotsDir = join(dir, 'screenshots');
  try {
    const shots = readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort();
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (shots.length > DOSSIER_MAX_IMAGES) found.push(`dossier cap: screenshots/ has ${shots.length} files (max ${DOSSIER_MAX_IMAGES})`);
    for (const name of shots) {
      const bytes = lstatSync(join(shotsDir, name)).size;
      if (bytes > DOSSIER_MAX_BYTES) found.push(`dossier cap: screenshots/${name} is ${bytes} bytes (max ${DOSSIER_MAX_BYTES})`);
    }
  } catch {
    found.push('dossier: screenshots/ is missing or not a directory');
  }
  const gameDir = join(dir, 'game');
  try {
    let files = 0;
    let bytes = 0;
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.isFile()) { files += 1; bytes += lstatSync(p).size; }
      }
    };
    walk(gameDir);
    if (files > 993) found.push(`dossier cap: game/ has ${files} files (max 993)`);
    if (bytes > 50331648) found.push(`dossier cap: game/ is ${bytes} bytes (max 50331648)`);
    if (!existsSync(join(gameDir, 'index.html'))) found.push('dossier: game/index.html is missing');
    else if (lstatSync(join(gameDir, 'index.html')).size > 1048576) found.push('dossier cap: game/index.html is over 1 MiB');
  } catch {
    found.push('dossier: game/ is missing or not a directory');
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length} reason${found.length === 1 ? '' : 's'}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
