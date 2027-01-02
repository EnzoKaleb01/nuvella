// =====================================================================
// Funções compartilhadas pelas Edge Functions do painel Nuvella.
// Roda no SERVIDOR (Deno / Supabase). Os segredos ficam em
// "Edge Functions > Secrets" e nunca chegam ao navegador.
// =====================================================================
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";

export const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
export const GOOGLE_CLIENT_ID = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
export const GOOGLE_CLIENT_SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
export const PAINEL_URL = Deno.env.get("PAINEL_URL") ?? "";

// Endereços que podem chamar as funções pelo navegador: o domínio da loja,
// o endereço antigo do GitHub Pages e o do PAINEL_URL.
const LOJA = "https://nuvellatoucas.com.br";
const ORIGENS = new Set([LOJA, "https://www.nuvellatoucas.com.br", "https://enzokaleb01.github.io"]);
try { if (PAINEL_URL) ORIGENS.add(new URL(PAINEL_URL).origin); } catch { /* PAINEL_URL mal escrito: fica a lista fixa */ }

export const cors = {
  "Access-Control-Allow-Origin": LOJA,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Vary": "Origin",
};

export function json(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
  });
}

// Deno.serve que responde com a origem de quem chamou, só se ela estiver na lista.
export function servir(tratar: (req: Request) => Response | Promise<Response>) {
  Deno.serve(async (req) => {
    const r = await tratar(req);
    const origem = req.headers.get("Origin") ?? "";
    if (ORIGENS.has(origem)) r.headers.set("Access-Control-Allow-Origin", origem);
    return r;
  });
}

export class ErroHttp extends Error {
  constructor(public status: number, mensagem: string) { super(mensagem); }
}

// Cliente com service_role: ignora o RLS, por isso cada ação confere
// a permissão de quem chamou antes de ler ou gravar qualquer coisa.
export const admin: SupabaseClient = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export type Usuario = { id: string; papel: "admin" | "vendedor" };

// Confere o token de login do painel e devolve o papel da pessoa.
export async function usuarioDaRequisicao(req: Request): Promise<Usuario> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) throw new ErroHttp(401, "Faça login no painel.");
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new ErroHttp(401, "Sessão expirada. Entre de novo.");
  const { data: perfil } = await admin.from("perfis").select("papel").eq("id", data.user.id).single();
  if (!perfil || !["admin", "vendedor"].includes(perfil.papel)) {
    throw new ErroHttp(403, "Seu usuário ainda não tem acesso ao painel.");
  }
  return { id: data.user.id, papel: perfil.papel };
}

export function exigirAdmin(u: Usuario) {
  if (u.papel !== "admin") throw new ErroHttp(403, "Só a administradora pode fazer isso.");
}

// Comparação em tempo constante (para o segredo do webhook)
export function iguais(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// ---------------------------------------------------------------------
// Google: troca o refresh_token guardado por um access_token novo
// ---------------------------------------------------------------------
export type Conexao = {
  email: string | null;
  refresh_token: string;
  calendar_id: string;
  drive_pasta_id: string | null;
  planilha_id?: string | null;
};

// Aviso no celular pelo app ntfy. O tópico fica SÓ no servidor (segredo NTFY_TOPICO):
// quem souber o tópico consegue mandar aviso, por isso ele não vai para o site.
// O aviso leva só número e valor, nenhum dado pessoal.
export async function avisarCelular(titulo: string, mensagem: string, tags = "shopping_bags") {
  const topico = Deno.env.get("NTFY_TOPICO") ?? "";
  if (!/^[A-Za-z0-9_-]{12,64}$/.test(topico)) return;
  try {
    await fetch(`https://ntfy.sh/${topico}`, {
      method: "POST",
      headers: { Title: titulo, Tags: tags, Click: PAINEL_URL || "https://ntfy.sh" },
      body: mensagem,
    });
  } catch (e) { console.error("ntfy", e); }
}

export async function conexaoGoogle(): Promise<Conexao | null> {
  const { data } = await admin.from("google_conexao").select("*").eq("id", 1).maybeSingle();
  return data as Conexao | null;
}

export async function tokenGoogle(con: Conexao): Promise<string> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: con.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  const d = await r.json();
  if (!r.ok || !d.access_token) {
    // invalid_grant = a pessoa revogou o acesso no Google
    throw new ErroHttp(409, "A conexão com o Google expirou. Conecte de novo na aba Agenda.");
  }
  return d.access_token as string;
}

export async function google(token: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });
  if (r.status === 204) return null;
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("Google API", r.status, JSON.stringify(d).slice(0, 500));
    throw new ErroHttp(502, "O Google recusou a operação. Tente de novo em instantes.");
  }
  return d;
}
