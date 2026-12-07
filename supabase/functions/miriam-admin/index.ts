// Miriam 360 · Gestão de contas (Supabase Edge Function)
// Ações:
//   bootstrap     → cria a primeira conta (administrador) quando o projeto ainda não tem contas.
//   create        → um administrador cria uma conta com perfil e palavra-passe temporária.
//   set-password  → um administrador redefine a palavra-passe de outra conta.
// A chave de serviço nunca sai do servidor.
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
const roles = new Set(["admin", "rh-admin", "rh-gestor", "operador"]);

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
function fail(message: string, status = 400) {
  return reply({ error: message }, status);
}
function checkEmail(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email)) throw new Error("Email inválido.");
  return email;
}
function checkPassword(value: unknown) {
  if (typeof value !== "string" || value.length < 12 || new TextEncoder().encode(value).length > 72) {
    throw new Error("A palavra-passe deve ter pelo menos 12 caracteres (máximo 72 bytes).");
  }
  return value;
}

async function callerIsAdmin(request: Request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  const { data: profile } = await admin.rpc("miriam_service_profile", { p_user: data.user.id });
  return profile?.active && profile.role === "admin" ? data.user : null;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return fail("Método não permitido.", 405);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail("Pedido inválido.");
  }
  try {
    const action = body.action;
    if (action === "bootstrap") {
      const { data: needs } = await admin.rpc("miriam_needs_setup");
      if (needs !== true) return fail("O projeto já tem um administrador. Inicia sessão.", 409);
      const email = checkEmail(body.email);
      const password = checkPassword(body.password);
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) return fail(error.message, 400);
      return reply({ user: { id: data.user?.id, email } }, 201);
    }

    const actor = await callerIsAdmin(request);
    if (!actor) return fail("Esta operação requer uma conta de administrador ativa.", 403);

    if (action === "create") {
      const email = checkEmail(body.email);
      const password = checkPassword(body.password);
      const role = typeof body.role === "string" && roles.has(body.role) ? body.role : "operador";
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) return fail(error.message.includes("already") ? "Este email já tem uma conta." : error.message, 409);
      const id = data.user!.id;
      const { error: profileError } = await admin.rpc("miriam_service_activate", { p_user: id, p_role: role, p_actor: actor.id });
      if (profileError) return fail("Conta criada, mas não foi possível definir o perfil.", 500);
      return reply({ user: { id, email, role, active: true } }, 201);
    }

    if (action === "set-password") {
      const id = typeof body.userId === "string" ? body.userId : "";
      if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("Conta inválida.");
      const password = checkPassword(body.password);
      const { error } = await admin.auth.admin.updateUserById(id, { password });
      if (error) return fail(error.message, 400);
      await admin.rpc("miriam_service_audit", { p_actor: actor.id, p_id: id, p_action: "password" });
      return reply({ ok: true });
    }

    return fail("Ação desconhecida.", 404);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Erro inesperado.", 400);
  }
});
