// Catálogo de módulos (IDs estáveis: rotas, permissões e dados dependem deles).
export const CATEGORIES = [
  { id: 'horarios', label: 'Horários Lojas & Colaboradores', short: 'Horários', icon: 'calendar' },
  { id: 'remuneracao', label: 'Vencimentos Colaboradores', short: 'Vencimentos', icon: 'wallet' },
  { id: 'operacao', label: 'Faturação Lojas', short: 'Faturação', icon: 'receipt' },
  { id: 'pessoas', label: 'Processos RH', short: 'Pessoas', icon: 'users' }
];

export const MODULES = [
  { id: 'horario-lojas', category: 'horarios', name: 'Horário Lojas', description: 'Escalas, turnos e horários das equipas.', icon: 'calendar', tone: 'blue' },
  { id: 'horario-colaborador', category: 'horarios', name: 'Horário ao Colaborador', description: 'Horário pessoal automático, com lojas, turnos, folgas e férias.', icon: 'users', tone: 'green' },
  { id: 'resumo-horarios', category: 'horarios', name: 'Resumo de Horários', description: 'Todos os horários de todas as lojas num só ecrã, apenas para consulta.', icon: 'chart', tone: 'violet' },
  { id: 'faturacao-lojas', category: 'operacao', name: 'Faturação Lojas', description: 'Consulta da faturação diária por loja, somada dos Vencimentos.', icon: 'receipt', tone: 'cyan' },
  { id: 'acumulado-mensal-lojas', category: 'operacao', name: 'Acumulado Mensal Lojas', description: 'Acompanhamento dos resultados do mês.', icon: 'chart', tone: 'violet' },
  { id: 'vendas-totais-lojas', category: 'operacao', name: 'Vendas Totais Lojas', description: 'Visão consolidada anual das vendas das lojas.', icon: 'trending', tone: 'green' },
  { id: 'vencimentos-colaboradores', category: 'remuneracao', name: 'Vencimentos Colaboradores', description: 'Remuneração diária ou fixa, ligada aos horários.', icon: 'wallet', tone: 'blue' },
  { id: 'vencimentos-totais', category: 'remuneracao', name: 'Vencimentos Totais', description: 'Resumo e controlo global dos vencimentos.', icon: 'coins', tone: 'amber' },
  { id: 'colaboradores', category: 'pessoas', name: 'Colaboradores', description: 'Lista única para todas as lojas, disponível em todos os turnos.', icon: 'users', tone: 'blue' },
  { id: 'mapa-ferias', category: 'pessoas', name: 'Mapa de Férias', description: 'Planeamento de férias e ausências.', icon: 'palm', tone: 'green' },
  { id: 'contratos', category: 'pessoas', name: 'Contratos', description: 'Gestão de contratos e documentação.', icon: 'file', tone: 'violet' },
  { id: 'recrutamento', category: 'pessoas', name: 'Recrutamento', description: 'Vagas, candidaturas e processos de seleção.', icon: 'users', tone: 'cyan' },
  { id: 'pedidos-trocas-outros', category: 'pessoas', name: 'Pedidos de Trocas / Outros', description: 'Pedidos de trocas de turno e outras solicitações.', icon: 'arrows', tone: 'rose' }
].map((m, i, all) => Object.freeze({ ...m, order: (all.slice(0, i).filter(x => x.category === m.category).length + 1) * 10 }));

export const TONES = { blue: 'Azul', cyan: 'Turquesa', violet: 'Violeta', green: 'Verde', amber: 'Amarelo', rose: 'Rosa' };
export const ICONS = { calendar: 'Calendário', receipt: 'Fatura', chart: 'Gráfico', trending: 'Tendência', wallet: 'Carteira', coins: 'Moedas', palm: 'Férias', file: 'Documento', users: 'Pessoas', arrows: 'Trocas' };

// Módulos RH protegidos (servidor decide o acesso).
export const RH_MODULE_KIND = {
  'vencimentos-colaboradores': 'salarios', 'vencimentos-totais': 'salarios',
  'mapa-ferias': 'ferias', 'contratos': 'contratos',
  'recrutamento': 'recrutamento', 'pedidos-trocas-outros': 'pedidos'
};
export const RH_KINDS = ['salarios', 'ferias', 'contratos', 'recrutamento', 'pedidos'];

export function resolveModule(module, override = {}) {
  const o = override || {};
  return {
    ...module,
    name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 90) : module.name,
    description: typeof o.description === 'string' ? o.description.slice(0, 300) : module.description,
    tone: Object.hasOwn(TONES, o.tone) ? o.tone : module.tone,
    icon: Object.hasOwn(ICONS, o.icon) ? o.icon : module.icon,
    order: Number.isInteger(o.order) && o.order >= 1 && o.order <= 99 ? o.order : module.order
  };
}

// Funções dos colaboradores de loja.
export const EMPLOYEE_ROLES = ['Vendedor/a', 'Fiel de Armazém', 'Gestora RH'];

export const ROLES = {
  admin: 'Administrador',
  'rh-admin': 'Administrador de RH',
  'rh-gestor': 'Gestor de RH',
  operador: 'Operador'
};

// Formulários dos processos RH (iguais à V43.3).
export const FORM_SCHEMA = {
  'mapa-ferias': { key: 'ferias', name: 'Mapa de férias e ausências', intro: 'Planeia férias e regista períodos de ausência por colaborador e loja.', fields: [
    ['store', 'Loja', 'store'], ['person', 'Colaborador', 'person'], ['start', 'Data de início', 'date'], ['end', 'Data de fim', 'date'],
    ['kind', 'Tipo', 'select', ['Férias', 'Ausência', 'Outro']], ['status', 'Estado', 'select', ['Planeado', 'Aprovado', 'Rejeitado', 'Concluído']], ['note', 'Observações', 'textarea']],
    cols: [['store', 'Loja'], ['person', 'Colaborador'], ['start', 'Início'], ['end', 'Fim'], ['kind', 'Tipo'], ['status', 'Estado']] },
  'contratos': { key: 'contratos', name: 'Contratos', intro: 'Acompanha datas, tipologias e estados dos contratos dos colaboradores.', fields: [
    ['store', 'Loja', 'store'], ['person', 'Colaborador', 'person'], ['kind', 'Tipo de contrato', 'select', ['Sem termo', 'Termo certo', 'Termo incerto', 'Part-time', 'Outro']],
    ['start', 'Data de início', 'date'], ['end', 'Data de fim (opcional)', 'date-optional'], ['status', 'Estado', 'select', ['Ativo', 'A terminar', 'Concluído', 'Suspenso']], ['note', 'Observações', 'textarea']],
    cols: [['store', 'Loja'], ['person', 'Colaborador'], ['kind', 'Tipo'], ['start', 'Início'], ['end', 'Fim'], ['status', 'Estado']] },
  'recrutamento': { key: 'recrutamento', name: 'Recrutamento', intro: 'Organiza vagas e acompanha a fase de cada candidatura.', fields: [
    ['store', 'Loja', 'store'], ['position', 'Função / vaga', 'text'], ['person', 'Candidato', 'text'], ['start', 'Data de candidatura', 'date'],
    ['status', 'Fase', 'select', ['Recebida', 'Triagem', 'Entrevista', 'Proposta', 'Contratado', 'Não selecionado']], ['note', 'Observações', 'textarea']],
    cols: [['store', 'Loja'], ['position', 'Vaga'], ['person', 'Candidato'], ['start', 'Data'], ['status', 'Fase']] },
  'pedidos-trocas-outros': { key: 'pedidos', name: 'Pedidos de trocas e outros', intro: 'Regista pedidos de trocas de turno, folgas e solicitações gerais.', fields: [
    ['store', 'Loja', 'store'], ['person', 'Colaborador', 'person'], ['kind', 'Tipo de pedido', 'select', ['Troca de turno', 'Troca de folga', 'Alteração de horário', 'Outro']],
    ['start', 'Data pretendida', 'date'], ['status', 'Estado', 'select', ['Pendente', 'Aprovado', 'Recusado', 'Concluído']], ['note', 'Descrição', 'textarea']],
    cols: [['store', 'Loja'], ['person', 'Colaborador'], ['kind', 'Pedido'], ['start', 'Data'], ['status', 'Estado']] }
};

export const STATUS_TONE = {
  'Aprovado': 'ok', 'Ativo': 'ok', 'Contratado': 'ok', 'Concluído': 'info',
  'Planeado': 'warn', 'Pendente': 'warn', 'A terminar': 'warn', 'Triagem': 'warn', 'Entrevista': 'info', 'Proposta': 'info', 'Recebida': '',
  'Rejeitado': 'danger', 'Recusado': 'danger', 'Suspenso': 'danger', 'Não selecionado': 'danger'
};
