/*
 * CONFIGURAÇÃO DO CATÁLOGO — edite só este arquivo.
 *
 * Enquanto SUPABASE_URL ou API_URL estiverem vazios, o site roda em
 * MODO DEMONSTRAÇÃO: usa o cardápio de js/cardapio-demo.js e não envia pedidos.
 */
window.BRABUS_CONFIG = {
  // Supabase > Project Settings > API
  SUPABASE_URL: "https://ubyrgnmthzhabnunsave.supabase.co",          // ex.: "https://abcdefgh.supabase.co"
  SUPABASE_ANON_KEY: "sb_publishable_Jr6SwsTP08IGPB2pTWjPeQ_ZF_IEjOr",     // chave PUBLISHABLE (começa com sb_publishable_) — pode ficar no site

  // Endereço do Worker da Cloudflare (sem barra no final)
  API_URL: "https://brabusburg-pedidos.burgbrabus.workers.dev",               // ex.: "https://brabusburg-api.seu-usuario.workers.dev"

  // Valores só para o MODO DEMONSTRAÇÃO. Com o Supabase ligado, valem os do painel (aba Loja).
  WHATSAPP: "5500000000000",
  TAXA_ENTREGA: 5.00,
  PEDIDO_MINIMO: 0,
  LOJA_ABERTA: true,
  TEXTO_HORARIO: "[DIAS E HORÁRIO]"
};
