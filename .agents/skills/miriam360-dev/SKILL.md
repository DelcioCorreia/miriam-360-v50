---
name: miriam360-dev
description: >-
  Fluxo de desenvolvimento, regras de negócio, sincronização offline/online,
  gestão de versões e verificação da aplicação Miriam 360 (Web/GitHub Pages,
  Windows/Tauri 2 e Android/Capacitor 7). Usar sempre que desenvolver novas
  funcionalidades, corrigir bugs, refatorar módulos em www/, preparar releases
  ou testar localmente a Miriam 360.
---

# Miriam 360 · Desenvolvimento, Testes e Publicação

Esta skill orienta qualquer alteração ao código da aplicação **Miriam 360 · Lojas & Pessoas (`v50`)** em `/www`, `/tools`, `/src-tauri`, `/android-overrides` e `.github/workflows`.

Para referência completa de chaves de dados, rotas, lojas, regras legais e workflows, consultar [references/architecture.md](./references/architecture.md).

## 1. Princípios obrigatórios

1. **Zero-build em `www/`**: JavaScript ES Modules nativo + CSS puro. Não introduzir bundlers, TypeScript no cliente nem dependências npm externas em `www/`.
2. **Português de Portugal (pt-PT)**: toda a UI, mensagens de erro, toasts, labels ARIA, PDFs, CSVs e commits em pt-PT.
3. **Nunca redesenhar enquanto o utilizador escreve**: preservar `editing()` em `www/js/app.js` e o controlo de `payrollDirty()` em `www/js/views/payroll.js`.
4. **Offline-first (Operacional) vs Online-only (RH)**:
   - Operacional (`store|*`, `employee|*`, `menu|*`, `data|*`, `record|faturacao|*`, `meta|*`): manipulado via `put`, `remove`, `setData`, `batch` em `www/js/core/store.js`, guardado em IndexedDB e sincronizado por `miriam_pull`/`miriam_push`.
   - RH (`salarios`, `ferias`, `contratos`, `recrutamento`, `pedidos`): manipulado apenas via `loadRh()` e `rhWrite()`, mantido exclusivamente em memória e limpo ao ficar offline ou terminar sessão.

## 2. Fluxo de alteração de código

1. Ler os ficheiros relevantes antes de editar (`www/js/core/store.js`, `www/js/domain/logic.js`, vista alvo e `www/css/tema.css`).
2. Se adicionar, renomear ou remover qualquer ficheiro dentro de `www/`:
   - Atualizar o array `SHELL` em `www/sw.js` na mesma alteração.
3. Se alterar lógica de negócio em `www/js/domain/logic.js` ou `www/js/domain/stores.js`:
   - Confirmar que não quebra retrocompatibilidade de chaves históricas (`obidos-loja-2` sem prefixo de loja; lojas numeradas de Óbidos usam turno interno `3` para o Turno 2 visível).
   - Confirmar que `workDates()` em `www/js/core/store.js` continua 100% alinhada com `miriam.work_dates()` em PostgreSQL.
4. Executar sempre o script de verificação:
   ```bash
   node .agents/skills/miriam360-dev/scripts/check.mjs
   ```

## 3. Testes locais com o servidor simulado

Arrancar o servidor local de testes (em memória, sem tocar no Supabase de produção):

```bash
node tools/mock-server.mjs www 5360
```

- Acede em `http://localhost:5360` (usa `CONFIG` injetado localmente apontando para a mesma porta).
- Na primeira abertura aparece «Primeira configuração» (`miriam_needs_setup = true`) para criar a conta de administrador de teste.
- Nota: verificar sempre se `tools/mock-server.mjs` reflete eventuais novos RPCs ou validações de servidor adicionados nas migrações SQL.

## 4. Subir versão e preparar release

A versão da Miriam 360 tem de estar sincronizada em **5 ficheiros**:
- `package.json`
- `www/js/config.js`
- `www/sw.js` (`VERSION = 'miriam360-v...'`)
- `src-tauri/tauri.conf.json`
- `src-tauri/Cargo.toml`

Usar o script automático para atualizar todos os ficheiros de uma só vez:

```bash
node .agents/skills/miriam360-dev/scripts/bump-version.mjs 50.0.27
node .agents/skills/miriam360-dev/scripts/check.mjs
```

### Publicação
- **Web (GitHub Pages)**: automático em cada push para `main` que altere `www/**` (`.github/workflows/pages.yml`).
- **Windows (Tauri NSIS/MSI) + Android (Capacitor APK)**: automático em cada push para `main` (`.github/workflows/apps.yml`).
- **GitHub Release**: criar e enviar tag `vX.Y.Z` (`git tag v50.0.27 && git push origin v50.0.27`).
- **Assinatura fixa Android**: enquanto o APK for compilado com `assembleDebug` sem keystore fixa (`ANDROID_KEYSTORE`), cada atualização exige desinstalar a versão anterior. Priorizar a adoção de assinatura fixa em `.github/workflows/apps.yml` antes de distribuir atualizações frequentes a telemóveis.

## 5. Checklist final obrigatória

- [ ] `node .agents/skills/miriam360-dev/scripts/check.mjs` passa sem erros.
- [ ] Nenhum dado de RH foi guardado em `IndexedDB`, `localStorage` ou `Cache API`.
- [ ] Todos os novos ficheiros em `www/` estão listados em `www/sw.js` (`SHELL`).
- [ ] Se houve bump de versão, todos os 5 ficheiros têm exatamente a mesma versão.
- [ ] Testado localmente contra `tools/mock-server.mjs` (desktop + largura móvel).
