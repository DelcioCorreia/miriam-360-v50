// RH 360 by MS · Assistente Gemini (Supabase Edge Function)
// Encaminha pedidos autenticados de utilizadores ativos para a API Gemini,
// mantendo a chave GEMINI_API_KEY exclusivamente no servidor.
// Publicar com Verify JWT desligado (tal como miriam-admin): valida o token e o perfil ativo manualmente.
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 4000;
const MAX_CONTEXT_CHARS = 24000;

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
function fail(message: string, status = 400) {
  return reply({ error: message }, status);
}

async function callerProfile(request: Request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: profile } = await admin.rpc("miriam_service_profile", { p_user: data.user.id });
  if (!profile?.active) return null;
  return { user: data.user, role: String(profile.role || "operador") };
}

type ChatMessage = { role: "user" | "model"; text: string };

function parseMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error("Escreve uma mensagem para o Gemini.");
  const sliced = raw.slice(-MAX_MESSAGES);
  const out: ChatMessage[] = [];
  for (const item of sliced) {
    if (!item || typeof item !== "object") continue;
    const role = (item as Record<string, unknown>).role;
    const text = (item as Record<string, unknown>).text;
    if (role !== "user" && role !== "model") continue;
    if (typeof text !== "string") continue;
    const clean = text.trim();
    if (!clean) continue;
    if (clean.length > MAX_MESSAGE_CHARS) {
      throw new Error(`Cada mensagem pode ter no máximo ${MAX_MESSAGE_CHARS} caracteres.`);
    }
    out.push({ role, text: clean });
  }
  if (!out.length || out[out.length - 1].role !== "user") {
    throw new Error("A última mensagem tem de ser do utilizador.");
  }
  return out;
}

function buildSystemInstruction(context: string, role: string) {
  const parts = [
    "És o assistente Gemini integrado na aplicação RH 360 by MS (Lojas & Pessoas).",
    "Responde sempre em Português de Portugal (pt-PT), de forma clara, prática e concisa.",
    "Usa datas no formato DD/MM/AAAA e valores em euros no formato pt-PT (ex.: 1.234,56 €).",
    "Podes ajudar a analisar horários, folgas, escala das lojas, colaboradores, faturação operacional, bem como redigir mensagens (ex.: WhatsApp ou email) e esclarecer dúvidas de gestão de loja.",
    "Baseia todas as respostas sobre dados da empresa exclusivamente no contexto operacional fornecido abaixo. Nunca inventes colaboradores, turnos, valores ou lojas.",
    "Por segurança, dados confidenciais de Recursos Humanos (vencimentos, contratos, recrutamento e pedidos) não são enviados para a IA; se o utilizador perguntar por eles, explica isso de forma simpática e indica-lhe o módulo correspondente na aplicação.",
    `Perfil do utilizador autenticado: ${role}.`,
  ];
  if (context) {
    parts.push("", "--- CONTEXTO OPERACIONAL ATUAL DA APP ---", context);
  }
  return parts.join("\n");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return fail("Método não permitido.", 405);

  const caller = await callerProfile(request);
  if (!caller) return fail("Inicia sessão com uma conta ativa para usar o Gemini.", 401);

  const apiKey = (Deno.env.get("GEMINI_API_KEY") || "").trim();
  if (!apiKey) {
    return fail("O Gemini ainda não está configurado no servidor (falta o segredo GEMINI_API_KEY na Edge Function miriam-gemini).", 503);
  }
  const model = (Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash").trim();

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail("Pedido inválido.");
  }

  let messages: ChatMessage[];
  try {
    messages = parseMessages(body.messages);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Mensagens inválidas.");
  }

  const rawContext = typeof body.context === "string" ? body.context.trim() : "";
  const context = rawContext.length > MAX_CONTEXT_CHARS ? rawContext.slice(0, MAX_CONTEXT_CHARS) : rawContext;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const payload = {
    systemInstruction: { parts: [{ text: buildSystemInstruction(context, caller.role) }] },
    contents: messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 1600,
    },
  };

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    return fail("Não foi possível contactar a API do Gemini. Tenta novamente.", 502);
  }

  let data: Record<string, unknown> | null = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    if (response.status === 429) return fail("Limite temporário do Gemini atingido. Aguarda um momento e tenta de novo.", 429);
    if (response.status === 401 || response.status === 403) return fail("A chave GEMINI_API_KEY configurada no servidor não é válida ou não tem permissão.", 502);
    return fail("O Gemini devolveu um erro ao gerar a resposta. Tenta novamente.", 502);
  }

  const candidates = Array.isArray(data?.candidates) ? data.candidates : [];
  const first = candidates[0] as Record<string, unknown> | undefined;
  const content = first?.content as Record<string, unknown> | undefined;
  const parts = Array.isArray(content?.parts) ? content.parts : [];
  const text = parts
    .map((p) => (p && typeof p === "object" && typeof (p as Record<string, unknown>).text === "string" ? (p as Record<string, unknown>).text : ""))
    .join("")
    .trim();

  if (!text) return fail("O Gemini não devolveu resposta para este pedido. Tenta reformular a pergunta.", 502);
  return reply({ reply: text, model });
});
