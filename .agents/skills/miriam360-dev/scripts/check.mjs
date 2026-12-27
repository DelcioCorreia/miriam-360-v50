#!/usr/bin/env node
// Verificação automática de integridade da Miriam 360 (sem dependências externas).
// Valida: sintaxe JS/MJS, sincronização de versões (5 ficheiros), completude do sw.js (SHELL),
// JSON válidos e invariantes básicos de segurança.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const root = process.cwd();
let errors = 0;
let warnings = 0;

const ok = msg => console.log(`  ✓ ${msg}`);
const warn = msg => { warnings++; console.warn(`  ! AVISO: ${msg}`); };
const fail = msg => { errors++; console.error(`  ✗ ERRO: ${msg}`); };

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name === 'vendor') continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

console.log('\n[1/5] Sintaxe JavaScript (www/js, www/sw.js, tools/, tests/)');
const jsFiles = [
  ...walk(join(root, 'www', 'js')).filter(f => f.endsWith('.js')),
  join(root, 'www', 'sw.js'),
  ...walk(join(root, 'tools')).filter(f => f.endsWith('.mjs') || f.endsWith('.js')),
  ...(existsSync(join(root, 'tests')) ? walk(join(root, 'tests')).filter(f => f.endsWith('.mjs') || f.endsWith('.js')) : [])
];
for (const file of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    fail(`Erro de sintaxe em ${relative(root, file)}: ${err.stderr?.toString().trim() || err.message}`);
  }
}
ok(`${jsFiles.length} ficheiros JS/MJS verificados sem erros de sintaxe.`);

console.log('\n[2/5] Sincronização de versões (5 ficheiros obrigatórios)');
const versions = {};
try {
  versions['package.json'] = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  versions['src-tauri/tauri.conf.json'] = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8')).version;
  const cargo = readFileSync(join(root, 'src-tauri/Cargo.toml'), 'utf8');
  versions['src-tauri/Cargo.toml'] = cargo.match(/^version\s*=\s*"([^"]+)"/m)?.[1] || null;
  const cfg = readFileSync(join(root, 'www/js/config.js'), 'utf8');
  versions['www/js/config.js'] = cfg.match(/version:\s*'([^']+)'/)?.[1] || null;
  const sw = readFileSync(join(root, 'www/sw.js'), 'utf8');
  versions['www/sw.js'] = sw.match(/const VERSION = 'miriam360-v([^']+)'/)?.[1] || null;
} catch (err) {
  fail(`Falha ao ler ficheiros de versão: ${err.message}`);
}
const uniqueVersions = new Set(Object.values(versions));
if (uniqueVersions.size === 1 && !uniqueVersions.has(null)) {
  ok(`Versão consistente em todos os 5 ficheiros: v${[...uniqueVersions][0]}`);
} else {
  fail(`Versões dessincronizadas: ${JSON.stringify(versions)}`);
}

console.log('\n[3/5] Service Worker (www/sw.js SHELL vs ficheiros em www/)');
const swText = readFileSync(join(root, 'www/sw.js'), 'utf8');
const shellMatch = swText.match(/const SHELL = \[([\s\S]*?)\];/);
if (!shellMatch) {
  fail('Array SHELL não encontrado em www/sw.js.');
} else {
  const listed = [...shellMatch[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  const listedSet = new Set(listed);
  // Verificar se todos os caminhos listados existem
  for (const entry of listed) {
    if (entry === './') continue;
    const diskPath = join(root, 'www', entry.replace(/^\.\//, ''));
    if (!existsSync(diskPath)) fail(`SHELL em www/sw.js referencia ficheiro inexistente: ${entry}`);
  }
  // Verificar se há ficheiros JS/CSS/fontes/manifest em www/ fora do SHELL
  const allWww = [];
  (function scanWww(dir) {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) scanWww(full);
      else allWww.push(full);
    }
  })(join(root, 'www'));

  const mustCacheExts = new Set(['.js', '.css', '.woff2', '.html', '.webmanifest']);
  for (const file of allWww) {
    const rel = './' + relative(join(root, 'www'), file).replace(/\\/g, '/');
    if (rel === './sw.js') continue;
    if (mustCacheExts.has(extname(file)) && !listedSet.has(rel)) {
      fail(`Ficheiro em www/ não incluído no SHELL de www/sw.js: ${rel}`);
    }
  }
  ok(`SHELL de www/sw.js verificado (${listed.length} entradas).`);
}

console.log('\n[4/5] Ficheiros JSON e manifest');
for (const rel of ['package.json', 'capacitor.config.json', 'src-tauri/tauri.conf.json', 'www/manifest.webmanifest']) {
  try {
    JSON.parse(readFileSync(join(root, rel), 'utf8'));
    ok(`${rel} é JSON válido.`);
  } catch (err) {
    fail(`${rel} tem JSON inválido: ${err.message}`);
  }
}

console.log('\n[5/5] Invariantes rápidos de segurança');
const indexHtml = readFileSync(join(root, 'www/index.html'), 'utf8');
if (!indexHtml.includes('Content-Security-Policy')) fail('CSP em falta em www/index.html.');
else ok('CSP presente em www/index.html.');

const storeJs = readFileSync(join(root, 'www/js/core/store.js'), 'utf8');
if (/idb\.set\([^)]*['"]rh['"]/i.test(storeJs)) fail('Detetada tentativa de persistir dados RH em IndexedDB!');
else ok('Sem persistência de dados RH em IndexedDB.');

const tauriConf = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
if (tauriConf?.app?.security?.csp === null) {
  warn('src-tauri/tauri.conf.json tem security.csp = null (recomenda-se definir CSP explícita).');
}

console.log(`\nResumo: ${errors} erro(s), ${warnings} aviso(s).`);
process.exit(errors > 0 ? 1 : 0);
