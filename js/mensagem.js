/*
 * Monta a mensagem do pedido que o CLIENTE envia para o WhatsApp da loja.
 * Usada na página do pedido (pedido real) e na prévia do modo demonstração.
 */
(() => {
  'use strict';
  const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const tel = (t) => {
    const d = String(t || '').replace(/\D/g, '');
    if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return d;
  };
  const NOMES_ONLINE = { pix: 'Pix', cartao: 'Cartão', mercadopago: 'Conta Mercado Pago' };
  const NOMES_ENTREGA = { dinheiro: 'Dinheiro', cartao: 'Cartão (levar maquininha)', pix: 'Pix na entrega' };

  function linhaPagamento(p) {
    const d = p.pagamento_detalhe || {};
    if (p.forma_pagamento !== 'entrega') {
      return [`*PAGO ONLINE* — ${NOMES_ONLINE[p.forma_pagamento] || p.forma_pagamento} pelo Mercado Pago`];
    }
    const linhas = [`*PAGAR NA ENTREGA* — ${NOMES_ENTREGA[d.entrega_tipo] || d.entrega_tipo}`];
    if (d.entrega_tipo === 'dinheiro') {
      linhas.push(d.precisa_troco
        ? `Troco para *${brl(d.troco_para)}* → levar *${brl(d.troco)}* de troco`
        : 'Não precisa de troco');
    }
    return linhas;
  }

  window.montarMensagemWhatsApp = function (p) {
    const e = p.endereco || {};
    const endereco = [`${e.rua}, ${e.numero}`, e.complemento, e.bairro, e.cep && `CEP ${e.cep}`].filter(Boolean).join(' · ');
    const linhas = [
      `*NOVO PEDIDO #${p.numero} — BrabusBurg*`,
      ...linhaPagamento(p),
      '',
      `*Cliente:* ${p.cliente_nome}`,
      `*WhatsApp:* ${tel(p.cliente_telefone)}`,
      `*Endereço:* ${endereco}`,
      e.referencia ? `*Referência:* ${e.referencia}` : null,
      '',
      '*Itens*',
      ...(p.itens || []).map((i) => `${i.qtd}x ${i.nome} — ${brl(i.preco * i.qtd)}${i.inclui ? `\n   (${i.inclui})` : ''}${i.adicionais?.length ? `\n   + ${i.adicionais.map((a) => a.nome + (a.gratis ? ' (grátis)' : '')).join(', ')}` : ''}${i.obs ? `\n   _obs: ${i.obs}_` : ''}`),
      '',
      `Subtotal: ${brl(p.subtotal)}`,
      `Entrega: ${Number(p.taxa_entrega) ? brl(p.taxa_entrega) : 'Grátis'}`,
      `*Total: ${brl(p.total)}*`,
      p.observacoes ? `\n*Observações:* ${p.observacoes}` : null,
      '',
      `Código do pedido: ${p.codigo || ''}`
    ];
    return linhas.filter((l) => l !== null).join('\n');
  };

  window.linkWhatsApp = function (numeroLoja, texto) {
    const n = String(numeroLoja || '').replace(/\D/g, '');
    return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
  };
})();
