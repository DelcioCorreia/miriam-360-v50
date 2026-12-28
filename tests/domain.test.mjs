// Testes unitários da lógica crítica da Miriam 360 (Node nativo, sem dependências).
import test from 'node:test';
import assert from 'node:assert/strict';

// Ambiente mínimo de browser para importar módulos ES de www/js/ em Node.
globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
if (!globalThis.navigator) Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
globalThis.document ??= { addEventListener() {}, removeEventListener() {}, hidden: false };

const format = await import('../www/js/core/format.js');
const stores = await import('../www/js/domain/stores.js');
const store = await import('../www/js/core/store.js');
const logic = await import('../www/js/domain/logic.js');
const documents = await import('../www/js/domain/documents.js');

test('format: parseEuro, parseHours (incluindo turno noturno) e ptDate', () => {
  assert.equal(format.parseEuro('1.234,56 €'), 1234.56);
  assert.equal(format.parseEuro('45.5'), 45.5);
  assert.equal(format.parseEuro(''), 0);
  assert.equal(format.parseEuro('-10'), null);
  assert.equal(format.parseEuro('abc'), null);

  assert.equal(format.parseHours({ type: 'Trabalho', start: '10:00', end: '19:00', break: 60 }), 8);
  assert.equal(format.parseHours({ type: 'Trabalho', start: '19:00', end: '00:00', break: 0 }), 5);
  assert.equal(format.parseHours({ type: 'Folga', start: '10:00', end: '19:00', break: 0 }), 0);
  assert.equal(format.ptDate('2027-01-15'), '15/01/2027');
});

test('stores: retrocompatibilidade V43.3 (Loja 2, turnos Óbidos/Nazaré e dados legais)', () => {
  assert.equal(stores.slotPeriodKey('obidos-loja-2', 2027, 1), '2027-01');
  assert.equal(stores.slotPeriodKey('obidos-loja-6', 2027, 1), 'obidos-loja-6::2027-01');
  assert.deepEqual(stores.enabledTurns('obidos-loja-2'), [1, 3]);
  assert.equal(stores.hasSlots('obidos-loja-nova'), true);
  assert.deepEqual(stores.enabledTurns('obidos-loja-nova'), [1, 3]);
  assert.equal(stores.turnNumber('obidos-loja-2', 3), 2);
  assert.equal(stores.turnLabel('obidos-loja-2', 3), 'Turno 2');
  assert.deepEqual(stores.enabledTurns('nazare-bolas-sitio'), [1]);

  assert.equal(stores.legalCompany('nazare-bolas-sitio').name, 'NARRATIVALEGRE, LDA.');
  assert.equal(stores.legalCompany('nazare-ginja-sitio').name, 'NARRATIVALEGRE, LDA.');
  assert.equal(stores.legalCompany('obidos-loja-2').name, 'Legenda Matinal');
  assert.equal(stores.legalCompany('nazare-loja-sitio').name, 'Legenda Matinal');
});

test('logic: horários especiais fixos (Natal e Ano Novo)', () => {
  assert.deepEqual(logic.fixedDayHours('obidos-loja-2', 12, 24), { start: '10:00', end: '17:00', name: 'Véspera de Natal' });
  assert.deepEqual(logic.fixedDayHours('obidos-loja-8', 12, 24), { start: '09:00', end: '17:00', name: 'Véspera de Natal' });
  assert.deepEqual(logic.fixedDayHours('nazare-loja-sitio', 12, 25), { start: '15:00', end: '19:00', name: 'Natal' });
  assert.equal(logic.fixedDayHours('nazare-loja-sitio', 12, 24), null);
  assert.equal(logic.fixedDayHours('eventos-portugal', 12, 25), null);
});

test('store.workDates: extrai datas de trabalho de turnos, mapa de turnos e eventos', () => {
  assert.deepEqual(store.workDates('data|slotAssignments|2027-01::5::1', 'emp-1'), [{ employeeId: 'emp-1', date: '2027-01-05' }]);
  assert.deepEqual(store.workDates('data|slotAssignments|obidos-loja-6::2027-01::12::3', 'emp-2'), [{ employeeId: 'emp-2', date: '2027-01-12' }]);
  assert.deepEqual(store.workDates('data|shifts|obidos-loja-nova::emp-3::2027-01-20::plan', { type: 'Trabalho' }), [{ employeeId: 'emp-3', date: '2027-01-20' }]);
  assert.deepEqual(store.workDates('data|shifts|obidos-loja-nova::emp-3::2027-01-20::plan', { type: 'Folga' }), []);
  assert.deepEqual(store.workDates('data|eventDays|eventos-portugal::2027-01-08', { employeeIds: ['emp-1', 'emp-2'] }), [
    { employeeId: 'emp-1', date: '2027-01-08' },
    { employeeId: 'emp-2', date: '2027-01-08' }
  ]);
});

test('logic: vencimentos, comissão 2%, férias aprovadas e sincronização de faturação', async () => {
  await store.clearLocal();
  const emp = { id: 'emp-ana', name: 'Ana Silva', role: 'Vendedor/a' };
  store.put('employee|emp-ana', { name: emp.name, role: emp.role });
  logic.setSlot('obidos-loja-2', 2027, 1, 2, 1, 'emp-ana');
  logic.setSlot('obidos-loja-2', 2027, 1, 3, 1, 'emp-ana');
  // Dia 3 tem férias aprovadas → não pode contar para vencimento nem faturação.
  store.state.leave = [{ employeeId: 'emp-ana', start: '2027-01-03', end: '2027-01-03' }];

  const doc = {
    id: 'pay-emp-ana-2027-01',
    employeeId: 'emp-ana',
    person: 'Ana Silva',
    month: '2027-01',
    mode: 'daily',
    fixedBase: 0,
    dailyBase: { 2: 50, 3: 50 },
    billed: { 2: 1000, 3: 500 },
    deductions: 10
  };
  store.state.rh.salarios = [doc];

  const calc = logic.payrollCalculate(emp, doc, 2027, 1);
  assert.equal(calc.days, 1);
  assert.equal(calc.base, 50);
  assert.equal(calc.billed, 1000);
  assert.equal(calc.commission, 20);
  assert.equal(calc.net, 60); // 50 + 20 - 10

  const revChanges = logic.syncStaffRevenue(2027, 1);
  assert.deepEqual(revChanges, [['obidos-loja-2::2027-01-02', { value: 1000, auto: true }]]);
  await store.clearLocal();
});

test('logic: staffRanking total e filtrado por loja', async () => {
  await store.clearLocal();
  store.state.leave = [];
  store.put('employee|emp-ana', { name: 'Ana Silva', role: 'Vendedor/a' });
  store.put('employee|emp-joao', { name: 'João Costa', role: 'Vendedor/a' });
  logic.setSlot('obidos-loja-2', 2027, 1, 2, 1, 'emp-ana');
  logic.setSlot('obidos-loja-6', 2027, 1, 3, 1, 'emp-ana');
  logic.setSlot('obidos-loja-6', 2027, 1, 4, 1, 'emp-joao');
  store.state.rh.salarios = [
    { id: 'pay-ana-2027-01', employeeId: 'emp-ana', month: '2027-01', billed: { 2: 800, 3: 300 } },
    { id: 'pay-joao-2027-01', employeeId: 'emp-joao', month: '2027-01', billed: { 4: 500 } }
  ];

  // Total: Ana (1100) > João (500)
  assert.deepEqual(logic.staffRanking(2027, 1), [
    { id: 'emp-ana', name: 'Ana Silva', amount: 1100 },
    { id: 'emp-joao', name: 'João Costa', amount: 500 }
  ]);
  // Loja 6: João (500) > Ana (300)
  assert.deepEqual(logic.staffRanking(2027, 1, 'obidos-loja-6'), [
    { id: 'emp-joao', name: 'João Costa', amount: 500 },
    { id: 'emp-ana', name: 'Ana Silva', amount: 300 }
  ]);
  // Loja 2: apenas Ana (800)
  assert.deepEqual(logic.staffRanking(2027, 1, 'obidos-loja-2'), [
    { id: 'emp-ana', name: 'Ana Silva', amount: 800 }
  ]);
  // Loja sem movimentos
  assert.deepEqual(logic.staffRanking(2027, 1, 'nazare-ginja-sitio'), []);
  await store.clearLocal();
});

test('logic: staffRestSummary (fins de semana, folgas juntas, separadas, férias e ordenação)', async () => {
  await store.clearLocal();
  store.state.leave = [{ employeeId: 'emp-bruno', start: '2027-01-02', end: '2027-01-03' }];
  store.put('employee|emp-ana', { name: 'Ana', role: 'Vendedor/a' });
  store.put('employee|emp-bruno', { name: 'Bruno', role: 'Vendedor/a' });
  store.put('employee|emp-carla', { name: 'Carla', role: 'Vendedor/a' });
  store.put('employee|emp-sem', { name: 'Sem Escala', role: 'Vendedor/a' });

  // Janeiro 2027: 2-3 (Sáb-Dom), 4-5 (Seg-Ter), 8 (Sex), 9-10 (Sáb-Dom), 13-14 (Qua-Qui).
  for (let d = 1; d <= 31; d++) {
    if (![2, 3, 9, 10].includes(d)) logic.setSlot('obidos-loja-2', 2027, 1, d, 1, 'emp-ana');
    if (![2, 3, 4, 5, 13, 14].includes(d)) logic.setSlot('obidos-loja-6', 2027, 1, d, 1, 'emp-bruno');
    if (![4, 8].includes(d)) logic.setSlot('obidos-loja-7', 2027, 1, d, 1, 'emp-carla');
  }

  assert.deepEqual(logic.staffRestSummary(2027, 1), [
    { id: 'emp-ana', name: 'Ana', weekends: 2, consecutive: 0, separated: 0 },
    { id: 'emp-bruno', name: 'Bruno', weekends: 0, consecutive: 2, separated: 0 },
    { id: 'emp-carla', name: 'Carla', weekends: 0, consecutive: 0, separated: 2 }
  ]);
  store.state.leave = [];
  await store.clearLocal();
});

test('documents: euroWords (pt-PT) e proteção XSS com esc()', async () => {
  assert.equal(documents.euroWords(0), 'zero euros');
  assert.equal(documents.euroWords(1), 'um euro');
  assert.equal(documents.euroWords(1.01), 'um euro e um cêntimo');
  assert.equal(documents.euroWords(100), 'cem euros');
  assert.equal(documents.euroWords(1234.56), 'mil duzentos e trinta e quatro euros e cinquenta e seis cêntimos');

  await store.clearLocal();
  store.put('employee|emp-xss', { name: '<script>alert(1)</script>', role: 'Vendedor/a' });
  logic.setSlot('obidos-loja-2', 2027, 1, 1, 1, 'emp-xss');
  const html = documents.slotsDocument('obidos-loja-2', 2027, 1);
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('<span class="doc-chip"><b>&lt;script&gt;alert(1)&lt;/script&gt;</b>1 turno</span>'));
  await store.clearLocal();
});

test('idb + store: migração automática v1→v2 e persistência granular por chave', async () => {
  const { idb } = await import('../www/js/core/idb.js');
  await store.clearLocal();
  // Simula formato antigo v1 (arrays monolíticos guardados em kv)
  await idb.set('owner', 'user-1');
  await idb.set('server', [['employee|emp-old', { value: { name: 'João Antigo', role: 'Vendedor/a' }, revision: 2, deleted: false }]]);
  await idb.set('pending', [['employee|emp-new', { value: { name: 'Maria Pendente', role: 'Gestora RH' }, deleted: false, baseRevision: 0 }]]);
  await idb.set('cursor', 42);

  await store.loadLocal('user-1');
  assert.equal(store.state.employees.length, 2);
  assert.equal(await idb.get('server'), undefined);
  assert.equal(await idb.get('pending'), undefined);
  assert.equal((await idb.entries('server')).length, 1);
  assert.equal((await idb.entries('pending')).length, 1);

  // Nova mutação persiste apenas a chave alterada
  store.put('employee|emp-3', { name: 'Carlos Novo', role: 'Fiel de Armazém' });
  await store.persist();
  const pendingEntries = await idb.entries('pending');
  assert.equal(pendingEntries.length, 2);
  assert.ok(pendingEntries.some(([k]) => k === 'employee|emp-3'));
  await store.clearLocal();
});
