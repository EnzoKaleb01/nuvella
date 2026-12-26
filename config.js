/* =========================================================
   CONFIGURAÇÃO DA LOJA — troque só aqui.
   SUPABASE_KEY é a chave pública (publishable/anon): ela só
   funciona dentro das regras de RLS do banco. NUNCA coloque
   aqui a service_role nem senhas.
   ========================================================= */
window.CONFIG_LOJA = {
  SUPABASE_URL: "https://lwczufewpptvcxyyybcp.supabase.co",
  SUPABASE_KEY: "sb_publishable_jx3ObiHYNQlTsNauipuHeA_XGBgn9d8",
  WHATSAPP: "558596822257",            // [TROCAR] confirme o número (com o 9?)
  INSTAGRAM: "toquedemaetoucas", // [TROCAR] @ do Instagram da Nuvella
  ENDERECO: "Fortaleza - CE",          // [TROCAR] bairro/rua para retirada
  HORARIO: "Seg a sáb, 9h às 18h",     // [TROCAR]
  NTFY_TOPICO: "toquedemae-avaliacoes-r7v4p2knx8", // aviso de pedido novo no celular (app ntfy)
  // Pagamento: Banco Inter (Pix e boleto). Nada do Inter fica aqui: certificado,
  // Client ID e Client Secret vão SÓ nos Secrets do Supabase (veja o LEIA-ME).
  DEMO: false                          // true = dados de exemplo, nada é gravado
};
