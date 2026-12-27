#!/usr/bin/env node
// Valida e restaura uma cópia de segurança JSON (desencriptada) da Miriam 360 via miriam_backup_restore.
// Uso:
//   Pré-visualizar (seguro): node tools/restaurar-backup.mjs Miriam360-backup.json
//   Aplicar no servidor:     SUPABASE_SECRET_KEY=... node tools/restaurar-backup.mjs Miriam360-backup.json --apply
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const file = args.find(a => !a.startsWith('--'));

if (!file) {
  console.error('Uso: node tools/restaurar-backup.mjs <Miriam360-backup.json> [--apply]');
  process.exit(1);
}

let backup;
try {
  backup = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  console.error('Não foi possível ler o ficheiro JSON:', error.message);
  process.exit(1);
}

if (backup?.app !== 'Miriam 360' || backup?.format !== 1 || !Array.isArray(backup?.records)) {
  console.error('Ficheiro inválido: esperado um backup gerado por miriam_backup_export (app="Miriam 360", format=1).');
  process.exit(1);
}

const byKind = new Map();
for (const r of backup.records) byKind.set(r.kind, (byKind.get(r.kind) || 0) + 1);
console.log('Cópia de segurança válida:');
console.log('  Exportada em:', backup.exportedAt || '—');
console.log('  Registos:', backup.records.length, Object.fromEntries(byKind));
console.log('  Perfis:', Array.isArray(backup.profiles) ? backup.profiles.length : 0);

if (!apply) {
  console.log('\nModo de pré-visualização (nada foi alterado).');
  console.log('Para restaurar no Supabase, executa com SUPABASE_SECRET_KEY=... e --apply.');
  process.exit(0);
}

const secretKey = process.env.SUPABASE_SECRET_KEY;
if (!secretKey) {
  console.error('Define a variável de ambiente SUPABASE_SECRET_KEY antes de usar --apply.');
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cfgText = readFileSync(join(root, 'www/js/config.js'), 'utf8');
const url = process.env.SUPABASE_URL || cfgText.match(/supabaseUrl:\s*'([^']+)'/)?.[1];
if (!url) {
  console.error('Não foi possível determinar o supabaseUrl.');
  process.exit(1);
}

const headers = { apikey: secretKey, 'Content-Type': 'application/json' };
if (secretKey.startsWith('eyJ')) headers.Authorization = 'Bearer ' + secretKey;

const res = await fetch(url.replace(/\/+$/, '') + '/rest/v1/rpc/miriam_backup_restore', {
  method: 'POST',
  headers,
  body: JSON.stringify({ p_backup: backup })
});
const text = await res.text();
if (!res.ok) {
  console.error(`Falha no restauro (HTTP ${res.status}):`, text);
  process.exit(1);
}
console.log('Restauro concluído com sucesso:', text);
