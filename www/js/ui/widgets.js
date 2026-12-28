import { h, $, sheet, toast } from '../core/dom.js';
import { icon, LOCATION_ART } from './icons.js';
import { MONTHS, MONTHS_SHORT, normalize } from '../core/format.js';
import { locationType, orderedCities, storesInCity } from '../domain/stores.js';
import { storesView } from '../core/store.js';
import { CONFIG } from '../config.js';

export function locIcon(store, mode) {
  const type = locationType(store);
  const el = h('span', { class: 'loc-icon loc-' + type, html: LOCATION_ART[type] || icon('store', 26) });
  if (mode) el.append(h('span', { class: 'fn-badge ' + (mode === 'revenue' ? 'fn-revenue' : 'fn-hours'), html: icon(mode === 'revenue' ? 'euro' : 'clock', 13, 2.6) }));
  return el;
}

export function storeCard(store, href, subtitle, mode) {
  return h('a', { class: 'store-card', href },
    locIcon(store, mode),
    h('span', { class: 'li-text' }, h('strong', { text: store.name }), h('span', { text: subtitle })),
    h('span', { class: 'muted', html: icon('chevron', 18, 2) }));
}

// Lista de lojas agrupada por localidade, com pesquisa.
export function storeDirectory({ hrefFor, subtitleFor, mode, query = '' }) {
  const q = normalize(query);
  const stores = storesView();
  const wrap = h('div', { class: 'store-groups' });
  let visible = 0;
  for (const city of orderedCities(stores)) {
    const items = storesInCity(stores, city).filter(s => !q || normalize(s.name + ' ' + s.city).includes(q));
    if (!items.length) continue;
    visible += items.length;
    wrap.append(h('section', {},
      h('div', { class: 'section-title' }, h('h2', { text: city }), h('span', { text: items.length + ' ' + (city === 'Eventos' ? 'eventos' : items.length === 1 ? 'loja' : 'lojas') })),
      h('div', { class: 'store-grid', style: { marginTop: '10px' } }, items.map(s => storeCard(s, hrefFor(s), subtitleFor(s), mode)))));
  }
  if (!visible) wrap.append(h('div', { class: 'card empty' }, h('strong', { text: 'Nenhuma loja encontrada' }), h('span', { text: 'Experimenta pesquisar por outro nome.' })));
  return wrap;
}

export function searchBox(placeholder, value, onInput) {
  const input = h('input', { class: 'input', type: 'search', placeholder, value, autocomplete: 'off', 'aria-label': placeholder });
  input.addEventListener('input', () => onInput(input.value));
  return h('label', { class: 'search' }, h('span', { html: icon('search', 19), style: { display: 'contents' } }), input);
}

export function summaryChips(items) {
  return h('div', { class: 'kpis' }, items.map(([label, value, accent]) => h('div', { class: 'kpi' + (accent ? ' accent' : '') }, h('span', { text: label }), h('strong', { text: String(value) }))));
}

// Seletor de ano + 12 meses (igual em Horários e Faturação).
export function periodPicker({ year, month, hrefFor }) {
  const now = new Date();
  const years = CONFIG.years;
  let shown = year || (years.includes(now.getFullYear()) ? now.getFullYear() : years[0]);
  const seg = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Ano' });
  const grid = h('div', { class: 'months' });
  const draw = () => {
    for (const b of seg.children) b.setAttribute('aria-pressed', String(Number(b.dataset.year) === shown));
    grid.replaceChildren(...MONTHS.map((name, i) => {
      const a = h('a', { class: 'month-btn', href: hrefFor(shown, i + 1), title: name + ' de ' + shown }, window.innerWidth < 640 ? MONTHS_SHORT[i] : name);
      if (now.getFullYear() === shown && now.getMonth() === i) a.classList.add('current');
      if (shown === year && month === i + 1) a.setAttribute('aria-current', 'page');
      return a;
    }));
  };
  for (const y of years) seg.append(h('button', { type: 'button', dataset: { year: y }, text: String(y), onclick: () => { shown = y; draw(); } }));
  draw();
  const nowYear = years.includes(now.getFullYear()) ? now.getFullYear() : years[0];
  const jump = h('a', { class: 'btn btn-tonal btn-sm', href: hrefFor(nowYear, now.getFullYear() === nowYear ? now.getMonth() + 1 : 1), text: 'Mês atual' });
  return h('div', { class: 'card period' },
    h('div', { class: 'card-head', style: { marginBottom: 0 } }, h('div', {}, h('h3', { text: 'Período' }), h('p', { text: 'Escolhe o ano e toca no mês.' })), h('div', { class: 'month-nav' }, seg, jump)),
    grid);
}

export function monthNavigation(year, month, hrefFor) {
  const years = CONFIG.years;
  const idx = years.indexOf(year) * 12 + month - 1, last = years.length * 12 - 1;
  const prev = Math.max(0, idx - 1), next = Math.min(last, idx + 1);
  return h('div', { class: 'month-nav' },
    h('a', { class: 'btn btn-icon', href: hrefFor(years[Math.floor(prev / 12)], prev % 12 + 1), 'aria-label': 'Mês anterior', 'aria-disabled': String(idx === 0), html: icon('left', 22, 2) }),
    h('a', { class: 'btn btn-icon', href: hrefFor(years[Math.floor(next / 12)], next % 12 + 1), 'aria-label': 'Mês seguinte', 'aria-disabled': String(idx === last), html: icon('right', 22, 2) }));
}

// ─── PDF: pré-visualização + impressão (web, desktop e Android) ───────────
export function previewPdf(title, markup, docTitle, { portrait = false } = {}) {
  const stage = h('div', { class: 'pdf-stage' });
  stage.innerHTML = markup;
  const pages = stage.querySelectorAll('.sheet-a4').length;
  // Para documentos de 1 folha, o PDF para o WhatsApp prepara-se em segundo plano para arrancar logo no toque.
  // Para várias folhas (ex.: todas as folhas de vencimento), só se gera se o utilizador tocar em WhatsApp,
  // evitando bloquear o ecrã ao abrir ou imprimir.
  let pdf = null, closed = false;
  const prepare = onProgress => (pdf ||= markupToPdf(markup, { portrait, onProgress }));
  const prepTimer = pages <= 1 ? setTimeout(() => { if (!closed) prepare().catch(() => { pdf = null; }); }, 350) : null;
  const desc = pages > 1
    ? `${pages} folhas A4 ${portrait ? 'verticais' : 'horizontais'}. Escolhe «Guardar como PDF» ou a impressora.`
    : `Documento A4 ${portrait ? 'vertical' : 'horizontal'}. Escolhe «Guardar como PDF» ou a impressora.`;
  sheet({
    title, subtitle: desc, wide: true,
    content: [stage],
    onClose: () => { closed = true; clearTimeout(prepTimer); },
    actions: [{ label: 'Fechar', close: true },
      { label: 'WhatsApp', kind: 'whatsapp', icon: 'whatsapp', onClick: async (_, s) => {
        s.busy(true);
        if (!pdf && pages > 1) s.feedback(`A preparar PDF (1/${pages})…`, 'saving');
        try {
          await shareWhatsApp(prepare((done, total) => {
            if (total > 1) s.feedback(`A preparar PDF (${done}/${total})…`, 'saving');
          }), docTitle || title);
          s.feedback('');
        }
        catch (error) {
          s.feedback('');
          if (error?.name === 'NotAllowedError') toast('PDF pronto. Toca outra vez em WhatsApp para escolher o contacto.');
          else if (error?.name !== 'AbortError') { pdf = null; toast('Não foi possível partilhar: ' + (error?.message || error)); }
        }
        finally { s.busy(false); }
      } },
      { label: 'Guardar PDF / Imprimir', kind: 'primary', icon: 'print', onClick: (_, s) => { s.close(); printMarkup(markup, docTitle || title, { portrait }); } }]
  });
}

// ─── PDF em ficheiro (para partilhar por WhatsApp) ──────────────────────────
const vendorLoads = {};
function loadVendor(src) {
  return vendorLoads[src] ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve;
    s.onerror = () => { delete vendorLoads[src]; reject(new Error('sem ligação para preparar o PDF')); };
    document.head.append(s);
  });
}
const safeFileName = name => String(name || 'Documento').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\- ]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/ /g, '-').replace(/-{2,}/g, '-') + '.pdf';

// O próprio navegador desenha a folha (SVG foreignObject): o texto fica exatamente como no ecrã.
// O desenho clássico do html2canvas calcula mal a altura do texto em letra pequena (no tablet as
// linhas sobrepunham-se), por isso só se usa se o navegador não suportar o primeiro.
async function drawSheet(sheet, scale = 2) {
  const r = sheet.getBoundingClientRect();
  const base = { scale, backgroundColor: '#ffffff', logging: false, useCORS: true, scrollX: 0, scrollY: 0,
    windowWidth: Math.max(1400, Math.ceil(sheet.scrollWidth) + 40),
    // A folha está invisível na app; só a cópia usada para desenhar fica visível.
    onclone: doc => doc.querySelectorAll('.pdf-render').forEach(el => { el.style.opacity = '1'; }) };
  try {
    const canvas = await window.html2canvas(sheet, { ...base, foreignObjectRendering: true,
      x: r.left + window.scrollX, y: r.top + window.scrollY, width: sheet.offsetWidth, height: sheet.offsetHeight });
    if (!isBlank(canvas)) return canvas;
  } catch { /* segue para o desenho clássico */ }
  return window.html2canvas(sheet, base);
}
// Folha toda da mesma cor (branca, preta ou vazia) = o foreignObject não funcionou neste aparelho.
function isBlank(canvas) {
  const probe = document.createElement('canvas');
  probe.width = 64; probe.height = 46;
  const g = probe.getContext('2d');
  g.drawImage(canvas, 0, 0, 64, 46);
  const px = g.getImageData(0, 0, 64, 46).data;
  for (let i = 4; i < px.length; i += 4) {
    if (Math.abs(px[i] - px[0]) + Math.abs(px[i + 1] - px[1]) + Math.abs(px[i + 2] - px[2]) + Math.abs(px[i + 3] - px[3]) > 24) return false;
  }
  return true;
}

// Desenha cada folha A4 do documento numa página do PDF.
export async function markupToPdf(markup, { portrait = false, onProgress } = {}) {
  await Promise.all([loadVendor('./vendor/html2canvas.min.js'), loadVendor('./vendor/jspdf.umd.min.js')]);
  const host = h('div', { class: 'pdf-render', 'aria-hidden': 'true' });
  host.innerHTML = markup;
  document.body.append(host);
  try {
    await document.fonts?.ready;
    const sheets = [...host.querySelectorAll('.sheet-a4')];
    const pdf = new window.jspdf.jsPDF({ orientation: portrait ? 'portrait' : 'landscape', unit: 'mm', format: 'a4', compress: true });
    const pw = portrait ? 210 : 297, ph = portrait ? 297 : 210;
    const scale = sheets.length > 4 ? 1.5 : 2;
    const quality = sheets.length > 4 ? 0.84 : 0.9;
    for (let i = 0; i < sheets.length; i++) {
      onProgress?.(i + 1, sheets.length);
      if (i) await new Promise(r => setTimeout(r, 0));
      const canvas = await drawSheet(sheets[i], scale);
      if (i) pdf.addPage('a4', portrait ? 'portrait' : 'landscape');
      // Mantém a proporção: ajusta à largura e, se for mais alto, à altura.
      let w = pw, hh = canvas.height * pw / canvas.width;
      if (hh > ph) { hh = ph; w = canvas.width * ph / canvas.height; }
      pdf.addImage(canvas.toDataURL('image/jpeg', quality), 'JPEG', (pw - w) / 2, 0, w, hh);
    }
    return pdf.output('blob');
  } finally { host.remove(); }
}

const blobToBase64 = blob => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1]);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

export async function shareWhatsApp(pdfPromise, docTitle) {
  const blob = await pdfPromise;
  const fileName = safeFileName('RH 360 by MS - ' + docTitle);
  // App Android: abre o WhatsApp com o PDF anexado; escolhe-se o contacto lá.
  if (window.MiriamAndroid?.shareWhatsApp) {
    window.MiriamAndroid.shareWhatsApp(await blobToBase64(blob), fileName, docTitle);
    return;
  }
  const file = new File([blob], fileName, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: docTitle });
    return;
  }
  // Sem partilha de ficheiros (ex.: alguns computadores): guarda o PDF e abre o WhatsApp.
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: fileName });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast('PDF guardado nas Transferências. No WhatsApp, escolhe o contacto e anexa o ficheiro.');
  window.open('https://web.whatsapp.com/', '_blank', 'noopener');
}

export function printMarkup(markup, docTitle, { portrait = false } = {}) {
  const root = $('#print-root');
  root.innerHTML = markup;
  const previous = document.title;
  document.title = 'RH 360 by MS - ' + docTitle;
  document.body.classList.add('printing');
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    document.body.classList.remove('printing');
    document.title = previous;
    root.replaceChildren();
    window.removeEventListener('afterprint', restore);
    document.removeEventListener('visibilitychange', onVisible);
  };
  const onVisible = () => { if (!document.hidden) setTimeout(restore, 400); };
  window.addEventListener('afterprint', restore);
  // Android (Capacitor): serviço de impressão nativo através da ponte.
  if (window.MiriamAndroid?.print) {
    document.addEventListener('visibilitychange', onVisible);
    setTimeout(() => (portrait && window.MiriamAndroid.printPortrait ? window.MiriamAndroid.printPortrait(document.title) : window.MiriamAndroid.print(document.title)), 60);
    setTimeout(restore, 120000);
    return;
  }
  try { window.print(); } catch (error) { restore(); toast('Não foi possível abrir a impressão: ' + error.message); }
  // Segurança: se "afterprint" não disparar, a próxima interação repõe a aplicação.
  setTimeout(() => document.addEventListener('pointerdown', restore, { once: true }), 800);
}
