(() => {
  'use strict';
  const CFG = window.BRABUS_CONFIG || {};
  const caixa = document.getElementById('pedido-status');
  const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const qs = new URLSearchParams(location.search);
  const id = qs.get('id') || qs.get('external_reference');
  let whats = String(CFG.WHATSAPP || '').replace(/\D/g, '');

  // o WhatsApp da loja é o que a dona salvou no painel
  async function carregarWhatsLoja() {
    if (!CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY) return;
    try {
      const r = await fetch(`${CFG.SUPABASE_URL}/rest/v1/configuracoes?select=whatsapp&id=eq.1`, { headers: { apikey: CFG.SUPABASE_ANON_KEY } });
      const [c] = await r.json();
      const w = String(c?.whatsapp || '').replace(/\D/g, '');
      if (w.length >= 12) whats = w;
    } catch { /* usa o do config.js */ }
  }

  // Estados em que o pedido está garantido: o cliente já pode mandar para a loja.
  const LIBERADOS = ['pago', 'recebido', 'em_preparo', 'saiu_para_entrega', 'entregue'];

  const ESTADOS = {
    recebido:             { titulo: 'Falta só um passo!',            texto: 'Envie seu pedido para a BrabusBurg pelo WhatsApp. Se ele não abrir sozinho, toque no botão. O pagamento é na entrega.', tom: 'ok' },
    pago:                 { titulo: 'Pagamento confirmado!',         texto: 'Agora envie seu pedido para a BrabusBurg pelo WhatsApp. Se ele não abrir sozinho, toque no botão.', tom: 'ok' },
    aguardando_pagamento: { titulo: 'Aguardando o pagamento…',       texto: 'Assim que o Mercado Pago confirmar, seu WhatsApp abre com o pedido pronto para enviar à loja. Com Pix, isso leva poucos segundos. Não feche esta página.', tom: 'espera' },
    pagamento_recusado:   { titulo: 'Pagamento não aprovado',        texto: 'O Mercado Pago não aprovou o pagamento. Faça o pedido de novo e tente outra forma de pagamento.', tom: 'erro' },
    em_preparo:           { titulo: 'Seu pedido está em preparo',    texto: 'Já já ele sai para entrega.', tom: 'ok' },
    saiu_para_entrega:    { titulo: 'Saiu para entrega!',            texto: 'Fique de olho na campainha.', tom: 'ok' },
    entregue:             { titulo: 'Pedido finalizado',               texto: 'Bom apetite! Obrigado por pedir na BrabusBurg.', tom: 'ok' },
    cancelado:            { titulo: 'Pedido cancelado',              texto: 'Fale com a gente no WhatsApp se tiver alguma dúvida.', tom: 'erro' }
  };

  function render(p) {
    const e = ESTADOS[p.status] || { titulo: 'Pedido registrado', texto: '', tom: 'espera' };
    const liberado = LIBERADOS.includes(p.status) && p.detalhes && whats;

    let botao = '';
    let abrirAgora = '';
    if (liberado) {
      const msg = window.montarMensagemWhatsApp({ ...p.detalhes, numero: p.numero, codigo: id.slice(0, 8).toUpperCase() });
      abrirAgora = window.linkWhatsApp(whats, msg);
      botao = `
        <p class="abrindo" id="abrindo" hidden>Abrindo seu WhatsApp com o pedido…</p>`;
      botao += `
        <a class="btn-whats" href="${esc(window.linkWhatsApp(whats, msg))}" target="_blank" rel="noopener">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.2c0-.1-.2-.2-.4-.3z"/></svg>
          Enviar pedido
        </a>
        <p class="aviso-envio">Seu WhatsApp vai abrir com o pedido já escrito. É só tocar em <strong>Enviar</strong>: <strong>é assim que a BrabusBurg recebe seu pedido.</strong></p>`;
    } else if (whats && p.status !== 'aguardando_pagamento') {
      // sem dados do pedido: só um canal para dúvidas
      botao = `<a class="btn-secundario" href="https://wa.me/${whats}?text=${encodeURIComponent(`Olá! Tenho uma dúvida sobre o pedido #${p.numero}.`)}" target="_blank" rel="noopener">Dúvidas? Fale com a loja</a>`;
    }

    caixa.innerHTML = `
      <span class="selo selo-${e.tom}">Pedido #${esc(p.numero)}</span>
      <h1>${esc(e.titulo)}</h1>
      <p>${esc(e.texto)}</p>
      ${botao}
      <ul class="lista-resumo">${(p.itens || []).map((i) => `<li><span>${esc(i.qtd)}× ${esc(i.nome)}${i.adicionais?.length ? `<small>+ ${esc(i.adicionais.map((a) => a.nome + (a.gratis ? ' (grátis)' : '')).join(', '))}</small>` : ''}</span><span>${brl(i.preco * i.qtd)}</span></li>`).join('')}
        <li class="total"><span>Total</span><span>${brl(p.total)}</span></li></ul>`;

    if (LIBERADOS.includes(p.status)) { try { localStorage.removeItem('bb_carrinho'); } catch { /* ok */ } }

    // Assim que o pedido fica garantido, leva o cliente direto ao WhatsApp — uma vez só por pedido.
    // Se ele voltar para esta página, o botão grande continua aqui para enviar de novo.
    if (abrirAgora && !jaAbriu()) {
      marcarAberto();
      const aviso = document.getElementById('abrindo');
      if (aviso) aviso.hidden = false;
      setTimeout(() => { location.href = abrirAgora; }, 1200);
    }
  }

  const chave = () => `bb_whats_${id}`;
  function jaAbriu() { try { return localStorage.getItem(chave()) === '1'; } catch { return false; } }
  function marcarAberto() { try { localStorage.setItem(chave(), '1'); } catch { /* sem armazenamento: abre mesmo assim */ } }

  async function consultar() {
    const r = await fetch(`${String(CFG.API_URL || '').replace(/\/$/, '')}/pedidos/${encodeURIComponent(id)}`);
    if (!r.ok) throw new Error('não encontrado');
    return r.json();
  }

  (async function iniciar() {
    if (!id || !CFG.API_URL) {
      caixa.innerHTML = '<h1>Pedido não encontrado</h1><p>Volte ao cardápio para fazer seu pedido.</p>';
      return;
    }
    await carregarWhatsLoja();
    let tentativas = 0;
    while (true) {
      try {
        const p = await consultar();
        render(p);
        if (p.status !== 'aguardando_pagamento' || ++tentativas > 72) break;  // ~6 minutos
      } catch {
        caixa.innerHTML = '<h1>Pedido não encontrado</h1><p>Confira o link ou fale com a gente no WhatsApp.</p>';
        break;
      }
      await new Promise((ok) => setTimeout(ok, 5000));
    }
  })();
})();
