// Assistente Gemini integrado na aplicação (via Edge Function miriam-gemini).
// Apenas em memória: não guarda conversas nem contexto em localStorage/IndexedDB.
import { h, button, toast } from '../core/dom.js';
import { fn } from '../core/api.js';
import { state, storesView, employeesSorted, approvedLeaveOn } from '../core/store.js';
import { setHeader, pageEl } from '../ui/shell.js';
import { icon } from '../ui/icons.js';
import { MONTHS, WEEKDAYS, normalize, money, monthKey, today, cellDate, ptDate } from '../core/format.js';
import { getSlot, slotSettings, slotHoursOn, employeeName, employeesInMonth, getShift, eventDayData, eventShiftHours, STORE_CLOSED, salesByStore, staffRestSummary } from '../domain/logic.js';
import { hasSlots, enabledTurns, isEventStore, legalCompany } from '../domain/stores.js';
import { defaultPeriod } from './common.js';

const SUGGESTIONS = [
  'Quem está a trabalhar hoje em cada loja?',
  'Resume a faturação deste mês por loja.',
  'Quem teve menos fins de semana de folga este mês?',
  'Escreve uma mensagem curta para WhatsApp a pedir disponibilidade para a escala do próximo mês.'
];

const chat = {
  messages: [],
  busy: false,
  includeContext: true,
  draft: '',
  model: ''
};

let activeUi = null;

function teamOnDate(store, y, m, d) {
  const date = cellDate(y, m, d), people = [];
  let closed = false;
  const add = (ref, hours) => {
    const emp = state.employees.find(e => e.id === ref || normalize(e.name) === normalize(ref));
    const id = emp?.id || ref;
    if (approvedLeaveOn(id, date)) return;
    if (people.some(p => p.id === id && p.start === (hours?.start || ''))) return;
    people.push({ id, name: emp?.name || employeeName(ref), start: hours?.start || '', end: hours?.end || '' });
  };
  if (isEventStore(store)) {
    const data = eventDayData(store.id, y, m, d);
    for (const id of data.employeeIds) add(id, eventShiftHours(store.id, y, m, data.employeeShifts[id] || ''));
  } else if (hasSlots(store.id)) {
    const settings = slotSettings(store.id, y, m);
    for (const t of enabledTurns(store.id)) {
      const id = getSlot(store.id, y, m, d, t);
      if (id === STORE_CLOSED) closed = true;
      else if (id) add(id, slotHoursOn(store.id, y, m, d, t, settings));
    }
  } else {
    for (const emp of employeesInMonth(store.id, y, m)) {
      const e = getShift(store.id, emp.id, date, 'plan');
      if (e?.type === 'Loja Encerrada') closed = true;
      else if (e?.type === 'Trabalho') add(emp.id, e);
    }
  }
  return { people, closed };
}

// Constrói resumo estritamente operacional (nunca inclui vencimentos, contratos, recrutamento ou pedidos RH).
export function buildOperationalContext() {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
  const iso = today();
  const period = defaultPeriod();
  const stores = storesView();
  const employees = employeesSorted();
  const lines = [];

  lines.push(`Data de hoje: ${WEEKDAYS[now.getDay()]}, ${ptDate(iso)} (${iso}).`);
  lines.push(`Período de análise por omissão: ${MONTHS[period.month - 1]} ${period.year}.`);
  lines.push(`Total de lojas ativas: ${stores.length}. Total de colaboradores: ${employees.length}.`);

  lines.push('', 'Lojas ativas:');
  for (const s of stores) {
    lines.push(`- ${s.name} (${s.city || 'Sem local'}, empresa: ${legalCompany(s.id).name})`);
  }

  lines.push('', 'Colaboradores:');
  lines.push(employees.length ? employees.map(e => e.name).join(', ') : 'Sem colaboradores registados.');

  lines.push('', `Escala de hoje (${ptDate(iso)}):`);
  const workingIds = new Set();
  for (const s of stores) {
    const info = teamOnDate(s, y, m, d);
    if (info.closed) {
      lines.push(`- ${s.name}: Loja encerrada`);
    } else if (!info.people.length) {
      lines.push(`- ${s.name}: Sem turnos atribuídos`);
    } else {
      for (const p of info.people) workingIds.add(p.id);
      const list = info.people.map(p => p.start && p.end ? `${p.name} (${p.start}-${p.end})` : p.name).join(', ');
      lines.push(`- ${s.name}: ${list}`);
    }
  }
  const onLeaveToday = employees.filter(e => approvedLeaveOn(e.id, iso)).map(e => e.name);
  if (onLeaveToday.length) lines.push(`Em férias aprovadas hoje: ${onLeaveToday.join(', ')}.`);
  const offToday = employees.filter(e => !workingIds.has(e.id) && !approvedLeaveOn(e.id, iso)).map(e => e.name);
  if (offToday.length) lines.push(`Sem turno hoje (folga/livre): ${offToday.join(', ')}.`);

  const mk = monthKey(period.year, period.month);
  const monthSales = salesByStore(mk, false);
  const yearSales = salesByStore(String(period.year), true);
  const monthTotal = monthSales.reduce((s, r) => s + r.total, 0);
  const yearTotal = yearSales.reduce((s, r) => s + r.total, 0);
  lines.push('', `Faturação operacional de ${MONTHS[period.month - 1]} ${period.year}: total ${money(monthTotal)}.`);
  for (const r of monthSales) {
    if (r.total > 0) lines.push(`- ${r.store?.name || r.id}: ${money(r.total)}`);
  }
  lines.push(`Faturação operacional acumulada de ${period.year}: total ${money(yearTotal)}.`);

  try {
    const rest = staffRestSummary(period.year, period.month);
    if (rest.length) {
      lines.push('', `Folgas em ${MONTHS[period.month - 1]} ${period.year} (fins de semana completos / folgas seguidas / folgas isoladas):`);
      for (const r of rest) {
        lines.push(`- ${r.name}: ${r.weekends} FdS, ${r.consecutive} seguidas, ${r.single} isoladas`);
      }
    }
  } catch { /* resumo de folgas opcional */ }

  return lines.join('\n');
}

// Renderização segura de texto (parágrafos, listas e **negrito**) sem nunca usar innerHTML com texto da IA.
function renderInline(parent, line) {
  const parts = String(line).split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      parent.append(h('strong', { text: part.slice(2, -2) }));
    } else {
      parent.append(document.createTextNode(part));
    }
  }
}

function renderFormattedText(text) {
  const frag = document.createDocumentFragment();
  const blocks = String(text || '').replace(/\r\n/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n').filter(l => l.trim().length > 0);
    if (!lines.length) continue;
    const isList = lines.every(l => /^\s*[-*•]\s+/.test(l));
    if (isList) {
      const ul = h('ul', { class: 'gem-list' });
      for (const line of lines) {
        const li = h('li');
        renderInline(li, line.replace(/^\s*[-*•]\s+/, ''));
        ul.append(li);
      }
      frag.append(ul);
    } else {
      const p = h('p');
      lines.forEach((line, idx) => {
        if (idx > 0) p.append(h('br'));
        renderInline(p, line);
      });
      frag.append(p);
    }
  }
  return frag;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Resposta copiada.');
  } catch {
    toast('Não foi possível copiar o texto.');
  }
}

async function sendPrompt(rawText) {
  const text = String(rawText ?? '').trim();
  if (!text || chat.busy) return;
  if (!navigator.onLine) {
    toast('O assistente Gemini requer ligação à internet.');
    return;
  }
  chat.messages.push({ role: 'user', text });
  chat.draft = '';
  chat.busy = true;
  repaintMessages();

  try {
    const context = chat.includeContext ? buildOperationalContext() : '';
    const data = await fn('miriam-gemini', {
      messages: chat.messages.slice(-20),
      context
    });
    chat.model = data?.model || chat.model;
    chat.messages.push({ role: 'model', text: String(data?.reply || 'Sem resposta.') });
  } catch (error) {
    chat.messages.push({ role: 'error', text: error?.message || 'Não foi possível contactar o Gemini.' });
  } finally {
    chat.busy = false;
    repaintMessages();
    activeUi?.input?.focus();
  }
}

function repaintMessages() {
  if (!activeUi || !activeUi.thread.isConnected) return;
  const { thread, input, sendBtn, status } = activeUi;
  input.value = chat.draft;
  input.disabled = chat.busy;
  sendBtn.disabled = chat.busy || !chat.draft.trim();
  status.textContent = chat.busy ? 'O Gemini está a preparar a resposta…' : '';

  if (!chat.messages.length) {
    thread.replaceChildren(
      h('div', { class: 'gem-empty' },
        h('div', { class: 'gem-hero-ico', 'aria-hidden': 'true', html: icon('sparkle', 26, 1.8) }),
        h('h2', { text: 'Em que posso ajudar hoje?' }),
        h('p', { text: 'Faz perguntas sobre os horários das lojas, folgas, equipa ou faturação operacional, ou pede ajuda para redigir mensagens.' }),
        h('div', { class: 'gem-chips' },
          SUGGESTIONS.map(q => h('button', {
            type: 'button',
            class: 'gem-chip',
            text: q,
            onclick: () => sendPrompt(q)
          })))));
    return;
  }

  const nodes = chat.messages.map(m => {
    if (m.role === 'user') {
      return h('article', { class: 'gem-msg is-user' },
        h('div', { class: 'gem-bubble' }, renderFormattedText(m.text)));
    }
    if (m.role === 'error') {
      return h('article', { class: 'gem-msg is-error', role: 'alert' },
        h('div', { class: 'gem-bubble' },
          h('span', { class: 'gem-tag', text: 'Aviso' }),
          h('p', { text: m.text })));
    }
    return h('article', { class: 'gem-msg is-model' },
      h('div', { class: 'gem-avatar', 'aria-hidden': 'true', html: icon('sparkle', 16, 2) }),
      h('div', { class: 'gem-bubble' },
        renderFormattedText(m.text),
        h('div', { class: 'gem-msg-actions' },
          h('button', {
            type: 'button',
            class: 'gem-copy',
            'aria-label': 'Copiar resposta',
            html: icon('copy', 14, 2) + '<span>Copiar</span>',
            onclick: () => copyText(m.text)
          }))));
  });

  if (chat.busy) {
    nodes.push(h('article', { class: 'gem-msg is-model is-loading' },
      h('div', { class: 'gem-avatar', 'aria-hidden': 'true', html: icon('sparkle', 16, 2) }),
      h('div', { class: 'gem-bubble' }, h('span', { class: 'gem-dots', text: 'A pensar…' }))));
  }

  thread.replaceChildren(...nodes);
  requestAnimationFrame(() => { thread.scrollTop = thread.scrollHeight; });
}

export function render() {
  const clearBtn = button('Nova conversa', {
    kind: 'ghost',
    icon: 'plus',
    onClick: () => {
      if (chat.busy) return;
      chat.messages = [];
      chat.draft = '';
      repaintMessages();
      activeUi?.input?.focus();
    }
  });

  setHeader({
    title: 'Assistente Gemini',
    eyebrow: 'Inteligência Artificial',
    lead: 'Consulta os dados operacionais da aplicação e redige comunicações com o Gemini.',
    actions: [clearBtn]
  });

  const ctxCheck = h('input', {
    type: 'checkbox',
    checked: chat.includeContext,
    onchange: e => { chat.includeContext = e.target.checked; }
  });
  const ctxToggle = h('label', { class: 'gem-ctx-toggle' },
    ctxCheck,
    h('span', { text: 'Incluir contexto operacional (lojas, horários, folgas e faturação)' }));

  const thread = h('div', { class: 'gem-thread', role: 'log', 'aria-label': 'Conversa com o Gemini' });
  const status = h('div', { class: 'sr-only', 'aria-live': 'polite' });

  const input = h('textarea', {
    class: 'gem-input',
    rows: 2,
    placeholder: 'Escreve uma pergunta para o Gemini…',
    'aria-label': 'Mensagem para o Gemini',
    value: chat.draft,
    oninput: e => {
      chat.draft = e.target.value;
      sendBtn.disabled = chat.busy || !chat.draft.trim();
    },
    onkeydown: e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendPrompt(chat.draft);
      }
    }
  });

  const sendBtn = h('button', {
    type: 'submit',
    class: 'btn btn-primary gem-send',
    disabled: chat.busy || !chat.draft.trim(),
    'aria-label': 'Enviar mensagem',
    html: icon('send', 16, 2) + '<span>Enviar</span>'
  });

  const form = h('form', {
    class: 'gem-composer',
    onsubmit: e => {
      e.preventDefault();
      sendPrompt(chat.draft);
    }
  }, input, sendBtn);

  const offlineNote = !navigator.onLine
    ? h('div', { class: 'notice warning', text: 'Estás offline. Liga-te à internet para conversar com o Gemini.' })
    : null;

  const privacyNote = h('div', { class: 'gem-foot' },
    ctxToggle,
    h('small', { text: 'Os dados confidenciais de RH (vencimentos, contratos, recrutamento e pedidos) nunca são enviados para a IA.' }));

  const shell = h('section', { class: 'nx gem-card' },
    h('div', { class: 'nx-in gem-wrap' },
      offlineNote,
      thread,
      status,
      form,
      privacyNote));

  activeUi = { thread, input, sendBtn, status };
  pageEl().replaceChildren(shell);
  repaintMessages();
}
