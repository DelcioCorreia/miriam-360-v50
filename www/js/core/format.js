export const MONTHS = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
export const MONTHS_SHORT = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
export const WEEKDAYS = ['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
export const DAYS_SHORT = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];

const moneyFormat = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' });
export const euro = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const oneDecimal = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 });

export const numeric = v => Number.isFinite(Number(v)) ? Number(v) : 0;
export const money = v => moneyFormat.format(Number(v) || 0);
export const percent = v => oneDecimal.format(v) + '%';
export const fmtHours = n => oneDecimal.format(n) + ' h';
export const pad2 = n => String(n).padStart(2, '0');
export const cellDate = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;
export const monthKey = (y, m) => `${y}-${pad2(m)}`;
export const daysIn = (y, m) => new Date(y, m, 0).getDate();
export const weekday = (y, m, d) => new Date(y, m - 1, d).getDay();
export const isWeekend = (y, m, d) => { const w = weekday(y, m, d); return w === 0 || w === 6; };
export const today = () => new Date().toLocaleDateString('sv-SE');
export const currentMonth = () => today().slice(0, 7);
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const normalize = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
export const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(p => p.charAt(0)).join('').toUpperCase() || '?';
export const formatClock = t => String(t || '').replace(':', 'h');
export const ptDate = iso => iso ? iso.split('-').reverse().join('/') : '';

export function longDate(date = new Date()) {
  return new Intl.DateTimeFormat('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
}

export function parseHours(record) {
  if (!record || record.type !== 'Trabalho' || !record.start || !record.end) return 0;
  const [sh, sm] = record.start.split(':').map(Number), [eh, em] = record.end.split(':').map(Number);
  let total = (eh * 60 + em) - (sh * 60 + sm);
  if (total < 0) total += 1440;
  return Math.max(0, (total - Math.max(0, numeric(record.break))) / 60);
}

// Aceita "1.234,56", "1234.56", "12 €". Devolve null se inválido.
export function parseEuro(value) {
  const text = String(value ?? '').trim().replace(/[€\s]/g, '');
  if (!text) return 0;
  let n = text;
  if (n.includes(',')) n = n.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(?:\.\d{0,2})?$/.test(n)) return null;
  const amount = Number(n);
  return Number.isFinite(amount) && amount >= 0 && amount <= 999999999 ? Math.round(amount * 100) / 100 : null;
}

export function monthWeeks(year, month) {
  const days = daysIn(year, month), ranges = [];
  for (let first = 1; first <= days;) {
    const monIndex = (weekday(year, month, first) + 6) % 7;
    const last = Math.min(days, first + 6 - monIndex);
    ranges.push([first, last]);
    first = last + 1;
  }
  return ranges;
}
