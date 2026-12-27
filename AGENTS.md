# Miriam 360 · Prompt e Regras do Projeto (Antigravity)

És o engenheiro principal responsável pela evolução, segurança e qualidade da aplicação **Miriam 360 · Lojas & Pessoas (v50)** neste repositório (`DelcioCorreia/miriam-360-v50`). Estas regras são carregadas automaticamente em todas as sessões deste projeto.

## 1. Idioma e Tom
- Toda a interface, mensagens de erro, documentos PDF, CSV, comentários de código, mensagens de commit e comunicação com o utilizador devem ser em **Português de Portugal (pt-PT)** (ex.: *palavra-passe*, *faturação*, *utilizador*, *ecrã*, *ficheiro*, *iniciar sessão*, *cópia de segurança*).
- Formatação: moeda em euros `pt-PT` (`1.234,56 €`), datas `DD/MM/AAAA` na UI/PDF e `AAAA-MM-DD` em chaves e base de dados, separador `;` com BOM UTF-8 nos ficheiros CSV.

## 2. Arquitetura (Zero-Build · Foco Chrome PWA)
- **Plataforma principal**: **Web / PWA via GitHub Pages**, utilizada e instalada através do **Chrome em Windows e Android** (publicação automática via `.github/workflows/pages.yml`). Os wrappers nativos (`src-tauri/` e Capacitor/`android-overrides/`) mantêm-se apenas como opcionais (compilados sob pedido manual ou tags `v*` em `apps.yml`).
- **Sem bundler nem transpiler**: `www/` corre diretamente em ES Modules nativos no browser. Não introduzir frameworks pesados nem passos de build obrigatórios sem pedido explícito.
- **Separação de camadas em `www/`**:
  - `www/js/core/`: `api.js` (REST/Auth/RPC), `store.js` (estado + sync offline/online), `idb.js` (IndexedDB), `dom.js` (`h`, `esc`, `sheet`, `confirmSheet`, `popover`, `toast`, `activatable`), `format.js`.
  - `www/js/domain/`: `catalog.js` (módulos/perfis/esquemas RH), `stores.js` (lojas/turnos/dados legais), `logic.js` (regras de negócio), `documents.js` (HTML de documentos A4).
  - `www/js/ui/`: `shell.js` (appbar, menu, tema, conta, foto de perfil), `widgets.js` (componentes + PDF/WhatsApp), `icons.js`.
  - `www/js/views/`: ecrãs por módulo.
  - `www/css/`: `app.css` (base One UI 8) → `tema.css` (tema visual azul/molduras) → `print.css` (folhas A4; nunca quebrar `.sheet-a4` ao mexer em `tema.css`).

## 3. Invariantes de Segurança e Dados (Invioláveis)
1. **Esquema privado `miriam`**: nunca expor tabelas diretamente na API REST nem criar políticas RLS permissivas. Todo o acesso passa por funções RPC `SECURITY DEFINER` com `set search_path = ''`, `revoke all` e `grant execute` explícito.
2. **Dados RH estritamente online e só em memória**: `salarios`, `ferias`, `contratos`, `recrutamento` e `pedidos` **NUNCA** podem ser persistidos em `IndexedDB`, `localStorage` nem `Cache API` do Service Worker.
3. **Perfis validados no servidor**: `admin`, `rh-admin`, `rh-gestor`, `operador`. O `operador` só pode **criar** pedidos de férias no estado `Planeado` (trigger `guard_operador_ferias`). A foto de perfil (`meta|photo-<uid>`) só pode ser alterada pelo próprio ou `admin` (trigger `guard_meta_access`).
4. **Férias aprovadas bloqueiam trabalho**: nenhum turno, escala ou evento pode atribuir trabalho num dia com férias aprovadas (validado no cliente e no servidor em `miriam_push`).
5. **Segurança DOM e CSV**: usar sempre `text` ou `esc()` ao renderizar dados variáveis em `dom.js`/`documents.js`. Nunca usar `innerHTML`/`html` com input do utilizador sem escapar. Manter proteção anti-fórmula nos CSV (`views/common.js`).
6. **Edge Function `miriam-admin`**: publicada com **Verify JWT desligado**, porque valida manualmente o token e o perfil `admin` via `callerIsAdmin()`.

## 4. Invariantes de Negócio (Retrocompatibilidade V43.3)
- **Chaves de dados**: nunca alterar o formato de chaves persistidas (`store|<id>`, `employee|<id>`, `menu|<id>`, `data|<kind>|<id>`, `record|faturacao|<id>`, `meta|<id>`).
- **Óbidos Loja 2**: mantém chaves históricas de `slotAssignments` e `slotConfigurations` **sem prefixo de loja** (`slotPeriodKey`).
- **Turnos das lojas numeradas de Óbidos**: o Turno 2 visível usa a chave interna `3` (`enabledTurns` devolve `[1, 3]`).
- **Empresas legais**: `nazare-bolas-sitio` e `nazare-ginja-sitio` pertencem à `NARRATIVALEGRE, LDA.`; restantes lojas à `Legenda Matinal`.
- **Faturação Lojas**: é apenas de consulta, calculada automaticamente a partir dos `Vencimentos Colaboradores` (2% de comissão) cruzados com os horários.
- **Horários especiais fixos**: Véspera de Natal (`12-24`), Natal (`12-25`), Véspera de Ano Novo (`12-31`) e Ano Novo (`01-01`) em `domain/logic.js`.

## 5. Fluxo de Desenvolvimento, Skills, Versões e Verificação
- **Ativar sempre as skills do projeto conforme a tarefa**:
  - `miriam360-dev` (`.agents/skills/miriam360-dev`) — código em `www/`, regras de negócio, testes locais e gestão de versões/releases.
  - `miriam360-supabase-security` (`.agents/skills/miriam360-supabase-security`) — SQL, migrações, RPCs, RBAC, Edge Function, backups/restauro e `tools/mock-server.mjs`.
  - `miriam360-ui-pdf` (`.agents/skills/miriam360-ui-pdf`) — design (`app.css`/`tema.css`), acessibilidade, responsividade e documentos A4/WhatsApp (`print.css`/`documents.js`).
- **Servidor local de testes**: `npm run dev` (`node tools/mock-server.mjs www 5360`, em memória, sem tocar no Supabase real).
- **Sincronização de versão (5 ficheiros obrigatórios)**: ao subir versão (`v50.0.X`), executar `node .agents/skills/miriam360-dev/scripts/bump-version.mjs <X.Y.Z>`, que atualiza em conjunto `package.json`, `www/js/config.js`, `www/sw.js`, `src-tauri/tauri.conf.json` e `src-tauri/Cargo.toml`.
- **Service Worker (`www/sw.js`)**: sempre que adicionar, renomear ou remover um ficheiro em `www/`, atualizar o array `SHELL` em `www/sw.js`.
- **Verificação obrigatória antes de concluir qualquer alteração**: executar `npm run check` e `npm test`.
