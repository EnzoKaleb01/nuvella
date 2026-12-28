/* =========================================================
   CONFIGURAÇÃO DO PAINEL — troque só aqui.
   A chave abaixo é a "publishable / anon key": ela é pública
   por natureza e só funciona dentro das regras de RLS do banco.
   NUNCA coloque aqui a service_role key nem segredos do Google.
   ========================================================= */
window.CONFIG_PAINEL = {
  SUPABASE_URL: "https://yvzggqzxgsxvzcvhntzk.supabase.co",
  SUPABASE_KEY: "sb_publishable_82SjvoyrNdTa7PYknfE1Rw_C462WXhh",
  WHATSAPP_LOJA: "558596822257",
  // endereço do site (vai na mensagem de WhatsApp para a cliente acompanhar o pedido)
  SITE_URL: "https://enzokaleb01.github.io/nuvella/",
  // Aparecem no relatório do pedido (PDF). Deixe "" para não mostrar.
  CNPJ_LOJA: "",
  ENDERECO_LOJA: "",
  // Sai sozinho depois de X minutos sem mexer no painel
  MINUTOS_INATIVIDADE: 60
};
