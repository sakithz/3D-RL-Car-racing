// Analyses every take in assets/audio/generatedManifest.json and picks one per clip.
// Writes assets/audio/selection.json, docs/audio-selection.md, the audition page data and
// src/audio/clipUrls.generated.js. Run with: node tools/audio/analyse.js
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyseAll } from './lib/loadTakes.js';
import { buildSelection } from './lib/buildSelection.js';
import { renderDoc } from './lib/renderDoc.js';
import { renderClipUrls, renderAuditionData } from './lib/renderGenerated.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const selectionPath = resolve(root, 'assets/audio/selection.json');

function previousOverrides() {
  if (!existsSync(selectionPath)) return {};
  const old = JSON.parse(readFileSync(selectionPath, 'utf8'));
  return Object.fromEntries(
    Object.entries(old.clips ?? {}).filter(([, c]) => c.override).map(([clip, c]) => [clip, { override: c.override }]),
  );
}

function write(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  console.log(`wrote ${path.slice(root.length + 1).replace(/\\/g, '/')}`);
}

const { takes, missing } = analyseAll(root, (line) => console.log(line));
if (missing.length) console.warn(`Missing files (skipped): ${missing.join(', ')}`);

const selection = buildSelection(takes, previousOverrides());
if (selection.errors.length) {
  console.error(selection.errors.join('\n'));
  process.exit(1);
}

const out = {
  version: 1,
  generatedBy: 'tools/audio/analyse.js',
  note: 'Edit only the "override" fields by hand. Everything else is rewritten on each run.',
  clips: selection.clips,
  engineCombos: selection.engineCombos,
  takes: takes.map((t) => ({
    clip: t.clip,
    file: t.file,
    take: t.take,
    kind: t.kind,
    passesChecks: t.checks.passed,
    failures: t.checks.failures,
    metrics: t.metrics,
  })),
};

write(selectionPath, JSON.stringify(out, null, 2) + '\n');
write(resolve(root, 'docs/audio-selection.md'), renderDoc(selection, takes) + '\n');
write(resolve(root, 'tools/audio/audition-data.js'), renderAuditionData(selection, takes));
write(resolve(root, 'src/audio/clipUrls.generated.js'), renderClipUrls(selection));
