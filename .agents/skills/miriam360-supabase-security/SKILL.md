---
name: miriam360-supabase-security
description: >-
  Arquitetura de base de dados PostgreSQL/Supabase, migrações SQL, funções RPC
  SECURITY DEFINER, controlo de perfis RBAC, Edge Function miriam-admin,
  cópias de segurança encriptadas e paridade do mock-server da Miriam 360.
  Usar sempre que criar/alterar migrações em supabase/migrations/, mexer na
  Edge Function, rever segurança/permissões, trabalhar em backups/restauro ou
  alterar RPCs no cliente.
---

# Miriam 360 · Supabase, Segurança e Migrações

Esta skill cobre toda a camada de servidor, segurança e persistência da **Miriam 360** (`supabase/migrations/`, `supabase/functions/miriam-admin/`, `.github/workflows/backup.yml` e paridade em `tools/mock-server.mjs`).

## 1. Modelo de segurança da base de dados

- **Esquema privado `miriam`**: `revoke all on schema miriam from public, anon, authenticated;`. As tabelas `miriam.profiles`, `miriam.records` e `miriam.audit` têm RLS ativa **sem políticas**, bloqueando qualquer acesso direto via PostgREST.
- **Toda a API passa por RPCs em `public.miriam_*`**:
  - Sempre `security definer` com `set search_path = ''`.
  - Qualificar todas as tabelas e funções com esquema (`miriam.records`, `auth.uid()`, etc.).
  - Terminar cada migração com `revoke all on function ... from public, anon, authenticated;` seguido de `grant execute ... to <role>;` mínimo necessário.
- **Locks de serialização**:
  - `pg_advisory_xact_lock(360360)`: bootstrap da primeira conta admin e proteção contra desativar o último administrador ativo.
  - `pg_advisory_xact_lock(360361)`: serialização de escritas em `miriam_push` para garantir `change_seq` estritamente monotónico na ordem de commit (essencial para o sync incremental nunca saltar registos).

## 2. Matriz de perfis (RBAC validado no servidor)

| Perfil | Operacional (`operational`) | `salarios`, `contratos` | `ferias` | `recrutamento`, `pedidos` | Backoffice (`store\|`, `menu\|`, contas) |
|---|---|---|---|---|---|
| `admin` | Leitura + Escrita | Leitura + Escrita | Leitura + Escrita | Leitura + Escrita | Sim |
| `rh-admin` | Leitura + Escrita (exceto `store\|`/`menu\|`) | Leitura + Escrita | Leitura + Escrita | Leitura + Escrita | Não |
| `rh-gestor` | Leitura + Escrita (exceto `store\|`/`menu\|`) | Negado | Leitura + Escrita | Leitura + Escrita | Não |
| `operador` | Leitura + Escrita (exceto `store\|`/`menu\|`) | Negado | Leitura + **Só criar em `Planeado`** | Negado | Não |

- A restrição do `operador` em `ferias` é imposta pelo trigger `miriam.guard_operador_ferias` (`003_operador_ferias_so_criar.sql`).
- O bloqueio de trabalho em dias de férias aprovadas é imposto em `miriam_push` via `miriam.work_dates()` + `miriam.approved_leave()`.

## 3. Regras para novas migrações SQL

1. Numerar sequencialmente em `supabase/migrations/` (`005_<nome_descritivo>.sql`, `006_...`). Nunca editar migrações antigas já aplicadas em produção (`001`–`004`).
2. Tornar todas as migrações **idempotentes** (`create or replace function`, `create table if not exists`, `drop trigger if exists ... create trigger`).
3. Ao alterar `miriam_push`, `valid_operational_key`, `valid_rh_value` ou `work_dates`:
   - Verificar sincronização exata com o cliente (`www/js/core/store.js`, `www/js/domain/catalog.js`) e com `tools/mock-server.mjs`.
   - Limitar tamanho de payloads (`pg_column_size`), validar chaves contra prototype pollution (`__proto__`, `prototype`, `constructor`) e restringir escrita em chaves por utilizador (ex.: `meta|photo-<uid>` apenas pelo próprio `auth.uid()` ou `admin`).
4. Registar operações sensíveis (RH, contas, segurança) em `miriam.audit`.
5. Documentar no topo da migração o propósito e confirmar a ordem de execução no Editor SQL do Supabase (ou via CLI/MCP Supabase se ligado).

## 4. Edge Function `miriam-admin` (`supabase/functions/miriam-admin/index.ts`)

- Ações suportadas: `bootstrap` (primeira conta quando `miriam_needs_setup = true`), `create` (nova conta ativa com perfil), `set-password` (redefinição de palavra-passe com auditoria).
- **Obrigatório**: publicar com **Verify JWT desligado**, porque `bootstrap` é anónimo e as ações administrativas validam manualmente o JWT + perfil ativo via `callerIsAdmin()`.
- Palavras-passe: mínimo 12 caracteres, máximo 72 bytes UTF-8.
- Nunca devolver a `SUPABASE_SERVICE_ROLE_KEY` nem expor stack traces internos nas respostas HTTP.

## 5. Cópias de segurança e restauro

- Backup semanal automático em `.github/workflows/backup.yml` chama `public.miriam_backup_export()` (exclusivo `service_role`) e encripta com AES-256-CBC (`pbkdf2 -iter 300000`).
- Ao criar ou melhorar processos de restauro:
  - Garantir execução transacional (`BEGIN ... COMMIT`), preservação de `miriam.change_seq` (`setval` acima do `max(seq)` restaurado) e validação do formato `app = 'Miriam 360'` e `format = 1`.
  - Nunca guardar backups desencriptados no repositório nem em artefactos.

## 6. Paridade com `tools/mock-server.mjs`

Sempre que alterar uma RPC ou regra de autorização SQL, atualizar `tools/mock-server.mjs` para manter os testes locais fidedignos:
- Retornar `serverRevision` em conflitos (igual a `miriam_push`).
- Validar perfil `admin` em `miriam_admin_users` e `miriam_admin_update_user`.
- Simular bloqueio de `approved_leave` e `guard_operador_ferias`.
- Manter `.woff2` no mapa `types` para servir a fonte `Inter` corretamente.
