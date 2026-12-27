#!/usr/bin/env node
// Atualiza a versão da Miriam 360 nos 5 ficheiros obrigatórios (e no mock-server.mjs).
// Uso: node .agents/skills/miriam360-dev/scripts/bump-version.mjs 50.0.27
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const next = process.argv[2];
if (!next || !/^\d+\.\d+\.\d+$/.test(next)) {
  console.error('Uso: node bump-version.mjs <X.Y.Z>  (ex.: 50.0.27)');
  process.exit(1);
}

const root = process.cwd();
const targets = [
  ['package.json', /("version"\s*:\s*")[^"]+(")/, `$1${next}$2`],
  ['src-tauri/tauri.conf.json', /("version"\s*:\s*")[^"]+(")/, `$1${next}$2`],
  ['src-tauri/Cargo.toml', /^(version\s*=\s*")[^"]+(")/m, `$1${next}$2`],
  ['www/js/config.js', /(version:\s*')[^']+(')/, `$1${next}$2`],
  ['www/sw.js', /(const VERSION = 'miriam360-v)[^']+(')/, `$1${next}$2`],
  ['tools/mock-server.mjs', /(let appVersion = ')[^']+(')/, `$1${next}$2`]
];

for (const [rel, pattern, replacement] of targets) {
  const full = join(root, rel);
  const before = readFileSync(full, 'utf8');
  const after = before.replace(pattern, replacement);
  if (before === after) {
    console.warn(`! Sem alteração em ${rel} (já estava em ${next} ou padrão não encontrado).`);
  } else {
    writeFileSync(full, after, 'utf8');
    console.log(`✓ ${rel} → ${next}`);
  }
}
