// =====================================================================
// avisos — resumo diário no celular (app ntfy): pedidos atrasados e
// entregas marcadas para hoje. Chamado uma vez por dia pelo pg_cron
// (veja o LEIA-ME do painel), com o cabeçalho x-webhook-secret.
// Publicar:  supabase functions deploy avisos --no-verify-jwt
// =====================================================================
import { admin, json, iguais, avisarCelular } from "../_shared/comum.ts";

const SEGREDO = Deno.env.get("WEBHOOK_SECRET") ?? "";
const FUSO = "America/Fortaleza";

Deno.serve(async (req) => {
  if (!SEGREDO || SEGREDO.length < 16 || !iguais(req.headers.get("x-webhook-secret") ?? "", SEGREDO)) return json({ erro: "não autorizado" }, 401);
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(new Date()); // AAAA-MM-DD
  const { data: abertos } = await admin.from("pedidos").select("numero, status, prazo_entrega, entrega_em, pagamento_status")
    .in("status", ["novo", "em_andamento", "pronto", "enviado"]).limit(2000);
  const lista = (abertos ?? []).filter((p: any) => p.pagamento_status !== "pendente");
  const atrasados = lista.filter((p: any) => p.status !== "enviado" && p.prazo_entrega && p.prazo_entrega < hoje);
  const hojeEntrega = lista.filter((p: any) => (p.entrega_em && new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(new Date(p.entrega_em)) === hoje) || p.prazo_entrega === hoje);
  if (!atrasados.length && !hojeEntrega.length) return json({ ok: true, enviado: false });
  const partes = [];
  if (atrasados.length) partes.push(atrasados.length + " atrasado(s): #" + atrasados.slice(0, 8).map((p: any) => p.numero).join(", #"));
  if (hojeEntrega.length) partes.push(hojeEntrega.length + " entrega(s) hoje: #" + hojeEntrega.slice(0, 8).map((p: any) => p.numero).join(", #"));
  await avisarCelular(atrasados.length ? "Pedidos atrasados" : "Entregas de hoje", partes.join(" · "), atrasados.length ? "warning" : "truck");
  return json({ ok: true, enviado: true, atrasados: atrasados.length, hoje: hojeEntrega.length });
});
