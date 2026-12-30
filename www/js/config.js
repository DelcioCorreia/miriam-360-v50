// Ligação ao backend Supabase. A chave "anon/publishable" é pública por natureza:
// o acesso aos dados é controlado no servidor (funções e perfis).
export const CONFIG = Object.freeze({
  supabaseUrl: 'https://zuijfhszkjzvarpnnaic.supabase.co',
  supabaseKey: 'sb_publishable_Rmm32R3ospmkNpCSBPbrfg_IRcdHB-X',
  appName: 'RH 360 by MS',
  version: '50.0.40',
  years: [2027, 2028, 2029, 2030],
  pollMs: 15000
});
