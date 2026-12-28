// Lojas, localizações, dados legais e configuração de turnos (regras da V43.3).
import { normalize, monthKey } from '../core/format.js';

export const DEFAULT_STORES = [
  { id: 'obidos-loja-2', city: 'Óbidos', name: 'Óbidos - Loja 2' },
  { id: 'obidos-loja-6', city: 'Óbidos', name: 'Óbidos - Loja 6' },
  { id: 'obidos-loja-7', city: 'Óbidos', name: 'Óbidos - Loja 7' },
  { id: 'obidos-loja-8', city: 'Óbidos', name: 'Óbidos - Loja 8' },
  { id: 'obidos-loja-31', city: 'Óbidos', name: 'Óbidos - Loja 31' },
  { id: 'obidos-loja-54', city: 'Óbidos', name: 'Óbidos - Loja 54' },
  { id: 'obidos-loja-56', city: 'Óbidos', name: 'Óbidos - Loja 56' },
  { id: 'obidos-loja-58', city: 'Óbidos', name: 'Óbidos - Loja 58' },
  { id: 'obidos-loja-nova', city: 'Óbidos', name: 'Óbidos - Loja Nova' },
  { id: 'nazare-loja-sitio', city: 'Nazaré', name: 'Nazaré - Loja Sitio' },
  { id: 'nazare-bolas-sitio', city: 'Nazaré', name: 'Nazaré - Bolas Sitio' },
  { id: 'nazare-ginja-sitio', city: 'Nazaré', name: 'Nazaré - Ginja Sitio' },
  { id: 'eventos-portugal', city: 'Eventos', name: 'Eventos PT/ES Stand 1' },
  { id: 'evento-portugal-2', city: 'Eventos', name: 'Eventos PT/ES Stand 2' },
  { id: 'evento-portugal-3', city: 'Eventos', name: 'Eventos PT/ES Stand 3' },
  { id: 'eventos-espanha', city: 'Eventos', name: 'Eventos PT/ES Stand 4' },
  { id: 'evento-espanha-2', city: 'Eventos', name: 'Eventos PT/ES Stand 5' },
  { id: 'evento-espanha-3', city: 'Eventos', name: 'Eventos PT/ES Stand 6' },
  { id: 'eventos-stand-7', city: 'Eventos', name: 'Eventos PT/ES Stand 7' },
  { id: 'eventos-stand-8', city: 'Eventos', name: 'Eventos PT/ES Stand 8' },
  { id: 'eventos-stand-9', city: 'Eventos', name: 'Eventos PT/ES Stand 9' },
  { id: 'eventos-stand-10', city: 'Eventos', name: 'Eventos PT/ES Stand 10' }
].map((s, i) => ({ ...s, order: i + 1 }));

export const EVENT_STAND_IDS = DEFAULT_STORES.filter(s => s.city === 'Eventos').map(s => s.id);
export const CITY_ORDER = ['Óbidos', 'Nazaré', 'Eventos'];

export function orderedCities(stores) {
  const cities = [...new Set(stores.map(s => s.city))];
  return cities.sort((a, b) => {
    const ai = CITY_ORDER.indexOf(a), bi = CITY_ORDER.indexOf(b);
    if (ai !== bi) return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    return ai >= 0 ? 0 : a.localeCompare(b, 'pt');
  });
}
export function storesInCity(stores, city) {
  const list = stores.filter(s => s.city === city);
  return list.sort((a, b) => {
    const ai = EVENT_STAND_IDS.indexOf(a.id), bi = EVENT_STAND_IDS.indexOf(b.id);
    if (ai >= 0 && bi >= 0) return ai - bi;
    if (ai >= 0) return -1;
    if (bi >= 0) return 1;
    return (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, 'pt', { numeric: true });
  });
}

export function locationType(store) {
  const city = normalize(store?.city);
  const value = normalize((store?.name || '') + ' ' + (store?.id || ''));
  if (city === 'obidos') return 'castle';
  if (city === 'nazare') return 'sea';
  if (city === 'eventos' && (EVENT_STAND_IDS.includes(store?.id) || value.includes('pt/es stand'))) return 'ptes';
  if (city === 'eventos' && value.includes('portugal')) return 'portugal';
  if (city === 'eventos' && value.includes('espanha')) return 'spain';
  return 'shop';
}
export const isEventStore = store => store?.city === 'Eventos';

// ─── Turnos fixos (mapa de turnos) ──────────────────────────────────────────
// Lojas numeradas de Óbidos: Turno 1 e Turno 2 (o Turno 2 visível usa a chave interna 3).
// Nazaré (3 lojas): apenas Turno 1. Restantes chaves preservadas mas ocultas.
export const FOUR_SLOT_STORES = new Set(['obidos-loja-2', 'obidos-loja-6', 'obidos-loja-7', 'obidos-loja-8', 'obidos-loja-31', 'obidos-loja-54', 'obidos-loja-56', 'obidos-loja-58', 'obidos-loja-nova', 'nazare-loja-sitio', 'nazare-bolas-sitio', 'nazare-ginja-sitio']);
export const NARRATIVA_STORES = new Set(['nazare-bolas-sitio', 'nazare-ginja-sitio']);
export const NAZARE_SINGLE = new Set(['nazare-loja-sitio', ...NARRATIVA_STORES]);
export const hasSlots = id => FOUR_SLOT_STORES.has(id);
const isNumberedObidos = id => /^obidos-loja-(\d+|nova)$/.test(id);
export const enabledTurns = id => isNumberedObidos(id) ? [1, 3] : NAZARE_SINGLE.has(id) ? [1] : [1, 2, 3, 4];
export const turnNumber = (id, turn) => isNumberedObidos(id) && turn === 3 ? 2 : turn;
export const turnLabel = (id, turn) => 'Turno ' + turnNumber(id, turn);
const SLOT_DEFAULTS = [{ start: '10:00', end: '19:00' }, { start: '10:00', end: '19:00' }, { start: '19:00', end: '00:00' }, { start: '19:00', end: '00:00' }];
const SLOT_DEFAULTS_8 = [{ start: '09:00', end: '18:00' }, { start: '09:00', end: '18:00' }, { start: '15:00', end: '00:00' }, { start: '15:00', end: '00:00' }];
const SLOT_DEFAULTS_NAZARE = [{ start: '10:00', end: '19:00' }];
export const slotDefaults = id => id === 'obidos-loja-8' ? SLOT_DEFAULTS_8 : NAZARE_SINGLE.has(id) ? SLOT_DEFAULTS_NAZARE : SLOT_DEFAULTS;
// A Loja 2 mantém as chaves históricas sem prefixo de loja.
export const slotPeriodKey = (id, y, m) => id === 'obidos-loja-2' ? monthKey(y, m) : `${id}::${monthKey(y, m)}`;
export const slotKey = (id, y, m, d, turn) => `${slotPeriodKey(id, y, m)}::${d}::${turn}`;

// ─── Dados legais ──────────────────────────────────────────────────────────
export const HEADQUARTERS = ['Avenida Carlos Lopes Nº17 A1', '2560-629 Torres Vedras'];
export function legalCompany(id) {
  return NARRATIVA_STORES.has(id)
    ? { name: 'NARRATIVALEGRE, LDA.', nipc: '510090249', cae: '56107', activity: 'Restaurantes, n. e. (inclui atividades de restauração em meios móveis).', shortActivity: 'Restaurantes' }
    : { name: 'Legenda Matinal', nipc: '513229949', cae: '47250', activity: 'Comércio a retalho de bebidas, em estabelecimentos especializados.', shortActivity: 'Comércio a retalho de bebidas' };
}
export function standardAddress(id) {
  if (id === 'nazare-loja-sitio') return { street: 'Largo de Nossa Sra. da Nazaré 10', postcode: '2450-065 Nazaré' };
  if (NARRATIVA_STORES.has(id)) return { street: 'Estr. do Farol', postcode: '2450-065 Nazaré' };
  const match = /^obidos-loja-(\d+)$/.exec(id);
  return match ? { street: `Rua Direita Nº${Number(match[1])}`, postcode: '2510-001 Óbidos' } : null;
}
export function legalWorktime(id) {
  return id === 'obidos-loja-8' ? '09h00 às 18h00 e das 15h00 às 00h00'
    : NAZARE_SINGLE.has(id) ? '10h00 às 13h30 e das 14h30 às 19h00'
      : '10h00 às 13h30 e das 14h30 às 19h00 (Verão 19h00 às 00h00)';
}
