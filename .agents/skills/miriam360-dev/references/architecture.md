# Miriam 360 · Referência de Arquitetura e Domínio

## 1. Mapa de ficheiros (`www/`)

| Camada | Ficheiro | Responsabilidade |
|---|---|---|
| Arranque | `www/js/app.js` | Router por hash (`#/`), proteção contra re-render em edição, conflitos, registo SW |
| Config | `www/js/config.js` | `supabaseUrl`, `supabaseKey` (publishable), `version`, `years`, `pollMs` |
| Core | `www/js/core/api.js` | Cliente HTTP Supabase sem SDK, Web Locks para refresh de token entre separadores |
| Core | `www/js/core/store.js` | Estado reativo, IndexedDB, fila `pending`, `miriam_pull`/`miriam_push`, RH em memória |
| Core | `www/js/core/idb.js` | Wrapper IndexedDB (`miriam360` / store `kv`) com fallback em memória |
| Core | `www/js/core/dom.js` | Helpers `h`, `esc`, `button`, `sheet`, `confirmSheet`, `popover`, `toast` |
| Core | `www/js/core/format.js` | Formatação `pt-PT`, datas, horas, `parseEuro`, `monthWeeks` |
| Domínio | `www/js/domain/catalog.js` | 4 categorias, 13 módulos, perfis (`ROLES`), funções (`EMPLOYEE_ROLES`), `FORM_SCHEMA` |
| Domínio | `www/js/domain/stores.js` | 22 lojas/eventos base, turnos por loja, moradas padrão, dados legais (NIPC/CAE) |
| Domínio | `www/js/domain/logic.js` | Regras de turnos, horários especiais fixos, conflitos entre lojas, faturação auto, vencimentos |
| Domínio | `www/js/domain/documents.js` | Geradores HTML A4 (turnos, eventos, colaborador, recibo de vencimento, faturação, vendas) |
| UI | `www/js/ui/shell.js` | Appbar azul, sidebar, dock móvel, tema claro/escuro, pesquisa rápida, popover de conta |
| UI | `www/js/ui/widgets.js` | Diretório de lojas, seletor de período, pré-visualização PDF, impressão, partilha WhatsApp |
| UI | `www/js/ui/icons.js` | Ícones SVG inline e ilustrações de localidade (`LOCATION_ART`) |
| Vistas | `www/js/views/*.js` | `dashboard`, `schedule`, `person`, `overview`, `people`, `revenue`, `analytics`, `payroll`, `records`, `rh`, `backoffice`, `login`, `common` |

## 2. Rotas da aplicação

- `#/` → Painel principal (`views/dashboard.js`)
- `#/modulo/<id>` → Módulo genérico ou diretório
- `#/modulo/<id>/loja/<storeId>[/<ano>/<mês>]` → `horario-lojas`, `faturacao-lojas`
- `#/modulo/<id>/pessoa/<employeeId>[/<ano>/<mês>]` → `horario-colaborador`, `vencimentos-colaboradores`
- `#/modulo/<id>/periodo/<ano>/<mês>` → `resumo-horarios`
- `#/backoffice[/contas|lojas|menus|dados]` → Backoffice (só `admin`)

## 3. Esquema de chaves operacionais (`kind = 'operational'`)

| Prefixo | Formato da chave | Escrita permitida | Descrição |
|---|---|---|---|
| `store\|` | `store\|<storeId>` | Só `admin` | Metadados da loja (`name`, `city`, `order`) |
| `menu\|` | `menu\|<moduleId>` | Só `admin` | Personalização do módulo no menu |
| `employee\|` | `employee\|<empId>` | Todos ativos | Lista global de colaboradores (`name`, `role`) |
| `meta\|` | `meta\|photo-<userId>` | Ver segurança* | Foto de perfil opcional em data URL (`webp`/`jpeg`/`png`) |
| `data\|shifts\|` | `data\|shifts\|<storeId>::<empId>::<YYYY-MM-DD>::<plan\|time>` | Todos ativos | Horário por pessoa / folha de ponto |
| `data\|slotAssignments\|` | `data\|slotAssignments\|<slotPeriodKey>::<day>::<turn>` | Todos ativos | Atribuição de colaborador ou `__loja-encerrada__` |
| `data\|slotConfigurations\|` | `data\|slotConfigurations\|<slotPeriodKey>` | Todos ativos | Horas início/fim dos turnos do mês |
| `data\|workplaces\|` | `data\|workplaces\|<storeId>` | Todos ativos | Morada personalizada do local de trabalho |
| `data\|monthRoster\|` | `data\|monthRoster\|<storeId>::<YYYY-MM>` | Todos ativos | Colaboradores visíveis no mês |
| `data\|employeeDayStatuses\|` | `data\|employeeDayStatuses\|<empId>::<YYYY-MM-DD>` | Todos ativos | Situação de dias sem trabalho (Folga, Baixa, Faltas…) |
| `data\|eventDays\|` | `data\|eventDays\|<storeId>::<YYYY-MM-DD>` | Todos ativos | Até 5 colaboradores (`employeeIds`, `employeeShifts`) |
| `data\|eventMonths\|` | `data\|eventMonths\|<storeId>::<YYYY-MM>` | Todos ativos | Nome, local e horas de Turno 1 / Turno 2 do evento |
| `data\|dailyRevenue\|` | `data\|dailyRevenue\|<storeId>::<YYYY-MM-DD>` | Todos ativos | Faturação diária automática `{ value, auto: true }` |
| `record\|faturacao\|` | `record\|faturacao\|<id>` | Todos ativos | Registos legados de faturação |

\* *Nota de auditoria*: em `001_miriam_init.sql`, `meta|*` ainda não restringe escrita por `auth.uid()` — deve ser endurecido numa migração dedicada (`005_*`).

## 4. Regras de negócio críticas

- **`slotPeriodKey`**: para `obidos-loja-2` é `YYYY-MM`; para todas as restantes lojas é `<storeId>::YYYY-MM`.
- **Turnos por loja**:
  - `obidos-loja-2, 6, 7, 8, 31, 54, 56, 58`: `enabledTurns` = `[1, 3]` (o turno interno `3` apresenta-se como `Turno 2`).
  - `nazare-loja-sitio`, `nazare-bolas-sitio`, `nazare-ginja-sitio`: `enabledTurns` = `[1]`.
  - `obidos-loja-nova`: horários por pessoa (sem mapa de turnos fixos).
  - Lojas com `city === 'Eventos'`: mapa de eventos (até 5 colaboradores/dia).
- **Entidades legais**:
  - `nazare-bolas-sitio` e `nazare-ginja-sitio` → `NARRATIVALEGRE, LDA.` (NIPC `510090249`, CAE `56107`).
  - Restantes lojas → `Legenda Matinal` (NIPC `513229949`, CAE `47250`).
- **Horários especiais fixos** (`FIXED_DAYS` / `FIXED_DAYS_BY_STORE` em `domain/logic.js`):
  - Óbidos: `12-24` e `12-31` (`10:00–17:00`, Loja 8 `09:00–17:00`), `12-25` e `01-01` (`15:00–19:00`).
  - Nazaré: `12-25` e `01-01` (`15:00–19:00`).
- **Vencimentos → Faturação Lojas**:
  - Comissão fixa de `2%` (`COMMISSION = 0.02`) sobre `billed`.
  - `syncStaffRevenue(y, m)` soma `doc.billed[day]` de cada colaborador na loja em que trabalhou nesse dia (lida de `personScheduleEntries`) e grava em `data|dailyRevenue|<storeId>::<date>` com `{ value, auto: true }`.
  - Em caso de conflito simultâneo em `dailyRevenue` automático entre dois dispositivos, `store.js` adota silenciosamente o valor da nuvem.

## 5. Workflows GitHub Actions

- `.github/workflows/pages.yml` — publica `www/` no GitHub Pages.
- `.github/workflows/apps.yml` — compila Windows (Tauri) + Android (Capacitor) e cria Release em tags `v*`.
- `.github/workflows/keepalive.yml` — ping a cada 3 dias (`miriam_needs_setup`) para evitar suspensão do plano gratuito Supabase.
- `.github/workflows/backup.yml` — backup semanal (segundas 03:00 UTC) via `miriam_backup_export`, encriptado com `openssl enc -aes-256-cbc -pbkdf2 -iter 300000`.
