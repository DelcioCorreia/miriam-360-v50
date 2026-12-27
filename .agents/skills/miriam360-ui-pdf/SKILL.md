---
name: miriam360-ui-pdf
description: >-
  Design system (One UI 8 + tema azul em tema.css), acessibilidade,
  responsividade (desktop, tablet, telemóvel), tema claro/escuro e geração de
  documentos A4 (impressão, PDF e partilha WhatsApp Web/Windows/Android) da
  Miriam 360. Usar sempre que melhorar o visual, criar/editar vistas ou folhas
  modais, corrigir problemas em telemóvel/tablet ou alterar PDFs/impressões.
---

# Miriam 360 · Interface, Acessibilidade e Documentos PDF

Esta skill orienta alterações visuais, de UX, acessibilidade e geração de documentos A4 em `www/css/`, `www/js/ui/`, `www/js/views/`, `www/js/domain/documents.js` e `android-overrides/MainActivity.java`.

## 1. Arquitetura CSS (Ordem de carregamento)

Carregamento estrito em `www/index.html`:
1. `www/css/app.css` — base estrutural One UI 8, componentes (`.card`, `.btn`, `.table`, `.sheet`, `.slot-table`, `.sched-table`, `.popover`, `.dock`).
2. `www/css/tema.css` — identidade visual atual (fonte variável `InterV`, barra superior azul `#1f3687`, menu leve, painéis em moldura `--frame`, cartões `.nx` do painel principal, modo escuro `:root[data-theme=dark]`).
3. `www/css/print.css` — documentos `.sheet-a4` (A4 horizontal e `.sheet-a4.portrait` vertical para folha de vencimento) e regras `@media print`.

### Regras de ouro de CSS
- **Nunca partir documentos A4**: qualquer alteração global de tipografia ou espaçamento em `tema.css` não pode afetar `.sheet-a4` (ver nota na linha 52 de `tema.css`: `.sheet-a4 { letter-spacing: -.075px; }`).
- **Tokens semânticos**: usar sempre as variáveis CSS (`--bg`, `--surface`, `--panel`, `--frame`, `--text`, `--text-2`, `--primary`, `--success`, `--warning`, `--danger`, `--line`) para que o tema claro e o tema escuro funcionem automaticamente.
- **Prevenir overflow horizontal**: manter `min-width: 0` em contentores Grid/Flex (`.nx-grid`, `.nx-main`, `.nx-side`, `.nx`, `.nx-in`) e `grid-scroll` / `table-wrap` para tabelas largas.
- **Breakpoints padrão**: `1240px` (sidebar lateral do painel passa abaixo), `900px` (menu drawer + dock inferior móvel), `640px` (grelha móvel + alvos táteis >= 42–44px), `390px` (compactação de tabelas em ecrãs estreitos).

## 2. Construção segura de DOM e Acessibilidade (`www/js/core/dom.js`)

- Usar `h(tag, attrs, ...children)` com `text` para todo o conteúdo dinâmico.
- Reservar `html` apenas para SVG estático (`icon(...)` / `LOCATION_ART[...]`) ou marcação previamente escapada com `esc(...)`.
- **Acessibilidade obrigatória em novos componentes e refatorações**:
  - Preferir `<button>` / `<a>` nativos em vez de `<div role="button">`. Se um contentor clicável tiver `role="button"` e `tabindex="0"` (ou `<tr class="clickable">`), adicionar obrigatoriamente suporte de teclado (`Enter` e `Space`).
  - Garantir `aria-label` em botões só de ícone, selects em tabelas e campos de pesquisa.
  - Garantir `role="alert"` em mensagens de erro de formulário (`s.feedback(...)`) e `aria-live="polite"` nos toasts.
  - Em dispositivos táteis (`pointer: coarse`), manter alvos clicáveis confortáveis e não abrir o teclado virtual à força ao abrir folhas (`sheet()`).

## 3. Documentos A4, Impressão e WhatsApp

### Geradores (`www/js/domain/documents.js`)
- `slotsDocument` — Mapa mensal de turnos (A4 horizontal `.sheet-a4.compact`, 31 dias numa única folha).
- `eventDocument` — Mapa mensal de evento (A4 horizontal `.sheet-a4.compact`).
- `personDocument` — Horário mensal individual do colaborador (A4 horizontal `.sheet-a4.compact`).
- `payslipDocument` — Folha de vencimento com valor por extenso `euroWords()` em pt-PT (A4 vertical `.sheet-a4.portrait.payslip`).
- `revenueDocument` e `salesDocument` — Faturação mensal e relatórios consolidados (A4 horizontal `.sheet-a4`).

### Pipeline Web / PWA (`www/js/ui/widgets.js`)
O uso principal é **Chrome PWA em Windows e Android**:
1. **Pré-visualização (`previewPdf`)**: abre `sheet({ wide: true })` e pré-gera o PDF em segundo plano (`350ms`) para que o toque em **WhatsApp** seja imediato.
2. **Renderização para ficheiro PDF (`markupToPdf`)**:
   - Carrega `./vendor/html2canvas.min.js` e `./vendor/jspdf.umd.min.js` sob demanda.
   - Tenta primeiro `foreignObjectRendering: true` com verificação `isBlank(canvas)` (evita sobreposição de texto em tablets/telemóveis Android); cai para o renderer clássico do `html2canvas` apenas se sair em branco.
3. **Partilha WhatsApp (`shareWhatsApp`)**:
   - **Chrome Android (PWA)**: usa `navigator.canShare({ files: [file] })` → `navigator.share({ files: [file], title })`, abrindo a folha de partilha nativa diretamente para o WhatsApp.
   - **Chrome Windows (PWA/Desktop)**: descarrega o PDF para Transferências e abre `https://web.whatsapp.com/`.
   - *(Fallback legado Android nativo: `window.MiriamAndroid.shareWhatsApp`, se algum dia compilado com Capacitor).*
4. **Impressão (`printMarkup`)**:
   - **Chrome Windows e Android**: aplica `body.printing` com `#print-root` e invoca `window.print()` (permite «Guardar como PDF» ou imprimir em A4).

### Verificação ao alterar PDFs
- Confirmar que um mês de **31 dias** (ex.: Janeiro ou Agosto) continua a caber numa única folha A4 sem quebrar para página 2.
- Confirmar que todo o texto variável (nomes de lojas, colaboradores, moradas, eventos) passa por `esc(...)`.
- Confirmar tanto o modo claro como o modo escuro da app: o documento `.sheet-a4` tem de permanecer sempre em fundo branco (`#fff`) com texto escuro (`#161a2b`).
