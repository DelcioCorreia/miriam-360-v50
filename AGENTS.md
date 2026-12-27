# Miriam 360 · Regras do Projeto (Antigravity)

Estas regras aplicam-se a todo o desenvolvimento da **Miriam 360 · Lojas & Pessoas (v50)** neste repositório.

## 1. Idioma e Tom
- Toda a interface, mensagens de erro, documentos PDF, CSV, comentários de código, mensagens de commit e comunicação com o utilizador devem ser em **Português de Portugal (pt-PT)** (ex.: *palavra-passe*, *faturação*, *utilizador*, *ecrã*, *ficheiro*, *iniciar sessão*, *cópia de segurança*).
- Formatação: moeda em euros `pt-PT` (`1.234,56 €`), datas `DD/MM/AAAA` na UI/PDF e `AAAA-MM-DD` em chaves e base de dados, separador `;` com BOM UTF-8 nos ficheiros CSV.

## 2. Arquitetura (Zero-Build Multiplataforma)
- **Sem bundler nem transpiler**: `www/` corre diretamente em ES Modules nativos no browser (GitHub Pages), em Windows (Tauri 2 em `src-tauri/`) e em Android (Capacitor 7 + `android-overrides/`). Não introduzir frameworks pesados nem passos de build obrigatórios sem pedido explícito.
- **Separação de camadas em `www/`**:
  - `www/js/core/`: `api.js` (REST/Auth/RPC), `store.js` (estado + sync offline/online), `idb.js` (IndexedDB), `dom.js` (`h`, `esc`, `sheet`, `confirmSheet`, `popover`, `toast`), `format.js`.
  - `www/js/domain/`: `catalog.js` (módulos/perfis/esquemas RH), `stores.js` (lojas/turnos/dados legais), `logic.js` (regras de negócio), `documents.js` (HTML de documentos A4).
  - `www/js/ui/`: `shell.js` (appbar, menu, tema, conta), `widgets.js` (componentes + PDF/WhatsApp), `icons.js`.
  - `www/js/views/`: ecrãs por módulo.
  - `www/css/`: `app.css` (base One UI 8) → `tema.css` (tema visual azul/molduras) → `print.css` (folhas A4; nunca quebrar `.sheet-a4` ao mexer em `tema.css`).

## 3. Invariantes de Segurança e Dados (Invioláveis)
1. **Esquema privado `miriam`**: nunca expor tabelas diretamente na API REST nem criar políticas RLS permissivas. Todo o acesso passa por funções RPC `SECURITY DEFINER` com `set search_path = ''`, `revoke all` e `grant execute` explícito.
2. **Dados RH estritamente online e só em memória**: `salarios`, `ferias`, `contratos`, `recrutamento` e `pedidos` **NUNCA** podem ser persistidos em `IndexedDB`, `localStorage` nem `Cache API` do Service Worker.
3. **Perfis validados no servidor**: `admin`, `rh-admin`, `rh-gestor`, `operador`. O `operador` só pode **criar** pedidos de férias no estado `Planeado` (regra garantida pelo trigger `guard_operador_ferias`).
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

## 5. Fluxo de Desenvolvimento, Versões e Verificação
- **Servidor local de testes**: `node tools/mock-server.mjs www 5360` (em memória, sem tocar no Supabase real).
- **Sincronização de versão (5 ficheiros obrigatórios)**: ao subir versão (`v50.0.X`), atualizar em conjunto:
  1. `package.json`
  2. `www/js/config.js`
  3. `www/sw.js` (`const VERSION = 'miriam360-v...'`)
  4. `src-tauri/tauri.conf.json`
  5. `src-tauri/Cargo.toml`
- **Service Worker (`www/sw.js`)**: sempre que adicionar, renomear ou remover um ficheiro em `www/`, atualizar o array `SHELL` em `www/sw.js`.
- **Verificação obrigatória antes de concluir qualquer alteração**: executar `node .agents/skills/miriam360-dev/scripts/check.mjs` para validar sintaxe JS, consistência das versões e integridade do `sw.js`.
- **Skills do projeto**: consultar `.agents/skills/miriam360-dev`, `.agents/skills/miriam360-supabase-security` e `.agents/skills/miriam360-ui-pdf` conforme a área da alteração.
