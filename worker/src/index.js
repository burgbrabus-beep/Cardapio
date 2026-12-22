/**
 * BrabusBurg — API de pedidos (Cloudflare Worker)
 *
 *  POST /pedidos                 cria o pedido (e o pagamento no Mercado Pago, se for online)
 *  GET  /pedidos/:id             status do pedido (usado pela página pedido.html)
 *  POST /webhook/mercadopago     o Mercado Pago avisa aqui quando o pagamento muda
 *
 * Variáveis (wrangler.toml): SITE_URL, ALLOWED_ORIGIN, SUPABASE_URL, TAXA_ENTREGA, PEDIDO_MINIMO
 * Segredos (wrangler secret put): SUPABASE_SERVICE_KEY, MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET
 * Opcionais (aviso extra no Telegram): TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
 *
 * O pedido chega à loja pelo WhatsApp: o cliente envia a mensagem pronta na página do pedido.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const METODOS_ONLINE = ['pix', 'cartao', 'mercadopago'];

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });

    try {
      if (req.method === 'POST' && url.pathname === '/pedidos') return await criarPedido(req, env, url);
      const m = url.pathname.match(/^\/pedidos\/([^/]+)$/);
      if (req.method === 'GET' && m) return await consultarPedido(m[1], env);
      if (url.pathname === '/webhook/mercadopago') return await webhookMercadoPago(req, env, url);
      if (url.pathname === '/') return json(env, { ok: true, servico: 'BrabusBurg API' });
      return json(env, { erro: 'Rota não encontrada' }, 404);
    } catch (e) {
      if (!(e instanceof ErroCliente)) console.error(e);
      if (e instanceof ErroCliente) return json(env, { erro: e.message }, 400);
      return json(env, { erro: 'Erro interno. Tente novamente em instantes.' }, 500);
    }
  }
};

class ErroCliente extends Error {}

// ---------------------------------------------------------------- pedidos

async function criarPedido(req, env, url) {
  const dados = await req.json().catch(() => null);
  if (!dados) throw new ErroCliente('Pedido inválido.');

  // --- cliente e endereço
  const txt = (v, max) => String(v ?? '').trim().slice(0, max);
  const cliente = { nome: txt(dados.cliente?.nome, 80), telefone: String(dados.cliente?.telefone ?? '').replace(/\D/g, '').slice(0, 13) };
  const e = dados.endereco || {};
  const endereco = {
    cep: txt(e.cep, 9), rua: txt(e.rua, 120), numero: txt(e.numero, 10), bairro: txt(e.bairro, 80),
    complemento: txt(e.complemento, 80), referencia: txt(e.referencia, 120)
  };
  if (cliente.nome.length < 2) throw new ErroCliente('Informe seu nome.');
  if (cliente.telefone.length < 10) throw new ErroCliente('Informe um WhatsApp válido com DDD.');
  if (!endereco.rua || !endereco.numero || !endereco.bairro) throw new ErroCliente('Endereço incompleto.');

  // --- itens: os preços vêm SEMPRE do banco, nunca do navegador
  const pedidos = Array.isArray(dados.itens) ? dados.itens : [];
  const qtdPorId = new Map();
  for (const i of pedidos) {
    const id = parseInt(i?.id, 10), qtd = parseInt(i?.qtd, 10);
    if (!id || !(qtd >= 1 && qtd <= 20)) throw new ErroCliente('Item inválido na sacola.');
    qtdPorId.set(id, { qtd, obs: txt(i.obs, 140) });
  }
  if (!qtdPorId.size || qtdPorId.size > 40) throw new ErroCliente('Sua sacola está vazia.');

  // configurações que a dona muda no painel (se a tabela não existir, usa as variáveis do Worker)
  const [cfg] = await sb(env, 'configuracoes?select=loja_aberta,taxa_entrega,pedido_minimo&id=eq.1').catch(() => []);
  if (cfg && cfg.loja_aberta === false) throw new ErroCliente('A loja está fechada agora. Volte no nosso horário!');

  const ids = [...qtdPorId.keys()].join(',');
  const produtos = await sb(env, `produtos?select=id,nome,preco,itens_combo&ativo=eq.true&id=in.(${ids})`);
  if (produtos.length !== qtdPorId.size) throw new ErroCliente('Algum item da sacola não está mais disponível. Atualize a página.');

  // combos: todos os itens de dentro precisam estar disponíveis
  const idsCombo = [...new Set(produtos.flatMap((p) => (Array.isArray(p.itens_combo) ? p.itens_combo.map((i) => parseInt(i.id, 10)) : [])).filter(Boolean))];
  const partes = idsCombo.length ? await sb(env, `produtos?select=id,nome&ativo=eq.true&id=in.(${idsCombo.join(',')})`) : [];
  const nomePorId = new Map(partes.map((p) => [p.id, p.nome]));

  const itens = produtos.map((p) => {
    const item = { id: p.id, nome: p.nome, preco: Number(p.preco), ...qtdPorId.get(p.id) };
    if (Array.isArray(p.itens_combo) && p.itens_combo.length) {
      if (p.itens_combo.some((i) => !nomePorId.has(parseInt(i.id, 10)))) {
        throw new ErroCliente(`O ${p.nome} está indisponível agora porque um dos itens acabou. Atualize a página.`);
      }
      item.inclui = p.itens_combo.map((i) => `${Number(i.qtd) || 1}x ${nomePorId.get(parseInt(i.id, 10))}`).join(' + ');
    }
    return item;
  });
  const subtotal = centavos(itens.reduce((s, i) => s + i.preco * i.qtd, 0));
  const minimo = Number(cfg?.pedido_minimo ?? env.PEDIDO_MINIMO ?? 0);
  if (minimo && subtotal < minimo) throw new ErroCliente(`O pedido mínimo é de ${brl(minimo)}.`);
  const taxa = centavos(Number(cfg?.taxa_entrega ?? env.TAXA_ENTREGA ?? 0));
  const total = centavos(subtotal + taxa);

  // --- pagamento
  const pg = dados.pagamento || {};
  const metodo = String(pg.metodo || '');
  if (![...METODOS_ONLINE, 'entrega'].includes(metodo)) throw new ErroCliente('Escolha a forma de pagamento.');
  let detalhe = null;
  if (metodo === 'entrega') {
    const tipo = String(pg.entrega_tipo || '');
    if (!['dinheiro', 'cartao', 'pix'].includes(tipo)) throw new ErroCliente('Diga como vai pagar na entrega.');
    detalhe = { entrega_tipo: tipo };
    if (tipo === 'dinheiro') {
      if (typeof pg.precisa_troco !== 'boolean') throw new ErroCliente('Diga se precisa de troco.');
      detalhe.precisa_troco = pg.precisa_troco;
      if (pg.precisa_troco) {
        const para = Number(pg.troco_para);
        if (!(para > total)) throw new ErroCliente(`O valor para troco precisa ser maior que o total (${brl(total)}).`);
        detalhe.troco_para = centavos(para);
        detalhe.troco = centavos(para - total);
      }
    }
  }

  // --- grava o pedido
  const [pedido] = await sb(env, 'pedidos', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      status: metodo === 'entrega' ? 'recebido' : 'aguardando_pagamento',
      cliente_nome: cliente.nome, cliente_telefone: cliente.telefone, endereco,
      itens, subtotal, taxa_entrega: taxa, total,
      forma_pagamento: metodo, pagamento_detalhe: detalhe,
      observacoes: txt(dados.observacoes, 300) || null
    })
  });

  // --- pagamento na entrega: avisa a loja agora
  if (metodo === 'entrega') {
    await notificarLoja(env, pedido, 'NOVO PEDIDO — PAGAR NA ENTREGA');
    return json(env, { id: pedido.id, numero: pedido.numero });
  }

  // --- pagamento online: cria o checkout no Mercado Pago
  const voltar = `${env.SITE_URL.replace(/\/$/, '')}/pedido.html?id=${pedido.id}`;
  const preferencia = await mp(env, '/checkout/preferences', {
    method: 'POST',
    body: JSON.stringify({
      items: [
        ...itens.map((i) => ({ id: String(i.id), title: i.inclui ? `${i.nome} (${i.inclui})`.slice(0, 250) : i.nome, quantity: i.qtd, unit_price: i.preco, currency_id: 'BRL' })),
        ...(taxa > 0 ? [{ id: 'entrega', title: 'Taxa de entrega', quantity: 1, unit_price: taxa, currency_id: 'BRL' }] : [])
      ],
      payer: { name: cliente.nome },
      external_reference: pedido.id,
      notification_url: `${url.origin}/webhook/mercadopago`,
      back_urls: { success: voltar, pending: voltar, failure: voltar },
      auto_return: 'approved',
      statement_descriptor: 'BRABUSBURG',
      payment_methods: filtroPagamento(metodo),
      expires: true,
      expiration_date_to: new Date(Date.now() + 30 * 60 * 1000).toISOString()
    })
  });

  await sb(env, `pedidos?id=eq.${pedido.id}`, { method: 'PATCH', body: JSON.stringify({ mp_preference_id: preferencia.id }) });
  return json(env, { id: pedido.id, numero: pedido.numero, checkout_url: preferencia.init_point });
}

function filtroPagamento(metodo) {
  // Boleto (ticket) fica sempre de fora: demora dias para compensar.
  if (metodo === 'pix') return {
    excluded_payment_types: ['credit_card', 'debit_card', 'prepaid_card', 'ticket', 'atm'].map((id) => ({ id })),
    default_payment_method_id: 'pix'
  };
  if (metodo === 'cartao') return {
    excluded_payment_types: ['ticket', 'atm', 'bank_transfer'].map((id) => ({ id })),
    excluded_payment_methods: [{ id: 'pix' }]
  };
  return { excluded_payment_types: ['ticket', 'atm'].map((id) => ({ id })) };
}

async function consultarPedido(id, env) {
  if (!UUID.test(id)) return json(env, { erro: 'Pedido não encontrado' }, 404);
  const [p] = await sb(env, `pedidos?id=eq.${id}&select=numero,status,total,subtotal,taxa_entrega,forma_pagamento,pagamento_detalhe,itens,criado_em,cliente_nome,cliente_telefone,endereco,observacoes`);
  if (!p) return json(env, { erro: 'Pedido não encontrado' }, 404);
  const itens = (p.itens || []).map((i) => ({ nome: i.nome, qtd: i.qtd, preco: i.preco, obs: i.obs || '', inclui: i.inclui || '' }));
  const resposta = { numero: p.numero, status: p.status, total: Number(p.total), forma_pagamento: p.forma_pagamento, criado_em: p.criado_em, itens };
  // Os dados completos (para a mensagem do WhatsApp) só saem depois que o pedido está garantido:
  // pagamento aprovado pelo Mercado Pago, ou pedido para pagar na entrega.
  if (['pago', 'recebido', 'em_preparo', 'saiu_para_entrega', 'entregue'].includes(p.status)) {
    resposta.detalhes = {
      forma_pagamento: p.forma_pagamento, pagamento_detalhe: p.pagamento_detalhe,
      cliente_nome: p.cliente_nome, cliente_telefone: p.cliente_telefone, endereco: p.endereco,
      itens, subtotal: Number(p.subtotal), taxa_entrega: Number(p.taxa_entrega), total: Number(p.total), observacoes: p.observacoes
    };
  }
  return json(env, resposta);
}

// ---------------------------------------------------------------- Mercado Pago

async function webhookMercadoPago(req, env, url) {
  const corpo = await req.json().catch(() => ({}));
  const tipo = url.searchParams.get('type') || url.searchParams.get('topic') || corpo.type || corpo.topic;
  const pagamentoId = url.searchParams.get('data.id') || corpo?.data?.id || url.searchParams.get('id');
  if (tipo !== 'payment' || !pagamentoId) return new Response('ignorado');

  if (!(await assinaturaValida(req, env, url, String(pagamentoId)))) return new Response('assinatura inválida', { status: 401 });

  // A fonte da verdade é sempre a API do Mercado Pago, não o corpo do aviso.
  const pg = await mp(env, `/v1/payments/${encodeURIComponent(pagamentoId)}`);
  const pedidoId = pg.external_reference;
  if (!pedidoId || !UUID.test(pedidoId)) return new Response('sem pedido');

  if (pg.status === 'approved') {
    // só atualiza (e só avisa) se ainda não estava pago — o MP pode mandar o mesmo aviso várias vezes
    const atualizados = await sb(env, `pedidos?id=eq.${pedidoId}&status=in.(aguardando_pagamento,pagamento_recusado)`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'pago', mp_payment_id: String(pg.id), mp_metodo: pg.payment_method_id || null, pago_em: new Date().toISOString() })
    });
    if (atualizados.length) {
      const p = atualizados[0];
      if (Math.abs(Number(pg.transaction_amount) - Number(p.total)) > 0.01) {
        await telegram(env, `<b>ATENÇÃO:</b> o valor pago no pedido #${p.numero} (${brl(pg.transaction_amount)}) é diferente do total (${brl(p.total)}). Confira no Mercado Pago antes de preparar.`);
      }
      await notificarLoja(env, p, 'PAGAMENTO CONFIRMADO');
    }
  } else if (['rejected', 'cancelled'].includes(pg.status)) {
    await sb(env, `pedidos?id=eq.${pedidoId}&status=eq.aguardando_pagamento`, {
      method: 'PATCH', body: JSON.stringify({ status: 'pagamento_recusado', mp_payment_id: String(pg.id) })
    });
  }
  return new Response('ok');
}

async function assinaturaValida(req, env, url, dataId) {
  if (!env.MP_WEBHOOK_SECRET) return true; // sem segredo configurado: confia na consulta à API
  const assinatura = req.headers.get('x-signature') || '';
  // Sem assinatura: aceita, porque o pagamento é sempre conferido direto na API do Mercado Pago.
  if (!assinatura) return true;
  const requestId = req.headers.get('x-request-id') || '';
  const partes = Object.fromEntries(assinatura.split(',').map((p) => p.trim().split('=').map((s) => s.trim())));
  if (!partes.ts || !partes.v1) return false;
  const idQuery = url.searchParams.get('data.id') || dataId;
  let manifesto = `id:${/^[a-z0-9]+$/i.test(idQuery) ? idQuery.toLowerCase() : idQuery};`;
  if (requestId) manifesto += `request-id:${requestId};`;
  manifesto += `ts:${partes.ts};`;
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.MP_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const assinado = await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(manifesto));
  const hex = [...new Uint8Array(assinado)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex === partes.v1;
}

async function mp(env, caminho, opts = {}) {
  const r = await fetch(`https://api.mercadopago.com${caminho}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
      ...(opts.method === 'POST' ? { 'X-Idempotency-Key': crypto.randomUUID() } : {}),
      ...(opts.headers || {})
    }
  });
  if (!r.ok) throw new Error(`Mercado Pago ${r.status}: ${await r.text()}`);
  return r.json();
}

// ---------------------------------------------------------------- aviso para a loja (Telegram)

async function notificarLoja(env, p, titulo) {
  const end = p.endereco || {};
  const d = p.pagamento_detalhe || {};
  const tel = String(p.cliente_telefone || '');
  const telLink = `https://wa.me/55${tel.replace(/^55/, '')}`;
  const enderecoTxt = [`${end.rua}, ${end.numero}`, end.complemento, end.bairro, end.cep && `CEP ${end.cep}`].filter(Boolean).join(' · ');
  const mapa = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${end.rua}, ${end.numero} - ${end.bairro} ${end.cep || ''}`)}`;

  let pagamento;
  if (p.forma_pagamento === 'entrega') {
    const tipo = { dinheiro: 'Dinheiro', cartao: 'Cartão (levar maquininha)', pix: 'Pix na entrega' }[d.entrega_tipo] || d.entrega_tipo;
    pagamento = `<b>Na entrega — ${h(tipo)}</b>`;
    if (d.entrega_tipo === 'dinheiro') {
      pagamento += d.precisa_troco
        ? `\nLevar troco para <b>${brl(d.troco_para)}</b> (troco de <b>${brl(d.troco)}</b>)`
        : '\nNão precisa de troco';
    }
  } else {
    const via = { pix: 'Pix', cartao: 'Cartão', mercadopago: 'Conta Mercado Pago' }[p.forma_pagamento] || p.forma_pagamento;
    pagamento = `<b>PAGO ONLINE</b> — ${h(via)} via Mercado Pago${p.mp_metodo ? ` (${h(p.mp_metodo)})` : ''}`;
  }

  const linhas = [
    `<b>${h(titulo)} — Pedido #${p.numero}</b>`,
    '',
    `<b>Cliente:</b> ${h(p.cliente_nome)}`,
    `<b>WhatsApp:</b> <a href="${telLink}">${h(formatarTelefone(tel))}</a>`,
    `<b>Endereço:</b> ${h(enderecoTxt)}`,
    end.referencia ? `<b>Referência:</b> ${h(end.referencia)}` : null,
    `<a href="${h(mapa)}">Abrir no mapa</a>`,
    '',
    '<b>Itens</b>',
    ...(p.itens || []).map((i) => `${i.qtd}x ${h(i.nome)} — ${brl(i.preco * i.qtd)}${i.inclui ? `\n    (${h(i.inclui)})` : ''}${i.obs ? `\n    <i>obs: ${h(i.obs)}</i>` : ''}`),
    '',
    `Subtotal: ${brl(p.subtotal)}`,
    `Entrega: ${brl(p.taxa_entrega)}`,
    `<b>TOTAL: ${brl(p.total)}</b>`,
    '',
    `<b>Pagamento:</b> ${pagamento}`,
    p.observacoes ? `\n<b>Observações:</b> ${h(p.observacoes)}` : null
  ].filter((l) => l !== null);

  await telegram(env, linhas.join('\n'));
}

async function telegram(env, texto) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) { console.warn('Telegram não configurado'); return; }
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: texto, parse_mode: 'HTML', disable_web_page_preview: true })
    });
    if (!r.ok) console.error('Telegram', r.status, await r.text());
  } catch (e) {
    console.error('Telegram falhou', e); // o pedido continua salvo no Supabase mesmo assim
  }
}

// ---------------------------------------------------------------- utilidades

async function sb(env, caminho, opts = {}) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${caminho}`, {
    ...opts,
    headers: {
      // chave secreta (sb_secret_...) só no cabeçalho apikey, como o Supabase pede
      apikey: env.SUPABASE_SERVICE_KEY,
      'Content-Type': 'application/json',
      ...(opts.headers || {})
    }
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  const t = await r.text();
  return t ? JSON.parse(t) : [];
}

function cors(env) {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400'
  };
}
function json(env, dados, status = 200) {
  return new Response(JSON.stringify(dados), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(env) } });
}
const centavos = (v) => Math.round(Number(v) * 100) / 100;
function brl(v) {
  const [int, dec] = Math.abs(Number(v || 0)).toFixed(2).split('.');
  return `${Number(v) < 0 ? '-' : ''}R$ ${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
}
const h = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
function formatarTelefone(t) {
  const d = String(t).replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}
