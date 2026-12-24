(() => {
  'use strict';

  const CFG = window.BRABUS_CONFIG || {};
  const DEMO = !CFG.SUPABASE_URL || !CFG.API_URL;

  // As categorias vêm do banco (a dona cria e organiza pelo painel).
  let CATEGORIAS = [];

  const ICONES = {
    burgers: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M10 30c0-11 9-18 22-18s22 7 22 18z" fill="#FF7A00"/><path d="M8 36q3-3 6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/><rect x="9" y="39" width="46" height="8" rx="4" fill="#0B0B0B" stroke="#FF7A00" stroke-width="2.5"/><path d="M11 50h42c0 5-4 7-9 7H20c-5 0-9-2-9-7z" fill="#FF7A00"/></svg>',
    dogs:    '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M6 34c0 9 6 14 14 14h24c8 0 14-5 14-14z" fill="#FF7A00"/><rect x="4" y="27" width="56" height="10" rx="5" fill="#0B0B0B" stroke="#FF7A00" stroke-width="2.5"/><path d="M10 32q4-4 8 0t8 0t8 0t8 0t8 0t4 0" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/></svg>',
    batatas: '<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="#fff"><rect x="18" y="8" width="5" height="26" rx="2" transform="rotate(-10 20 20)"/><rect x="27" y="5" width="5" height="28" rx="2"/><rect x="36" y="7" width="5" height="27" rx="2" transform="rotate(8 38 20)"/><rect x="44" y="11" width="5" height="24" rx="2" transform="rotate(16 46 22)"/></g><path d="M14 26h36l-5 32H19z" fill="#FF7A00"/></svg>',
    bebidas: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M38 4l-4 14" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M18 18h28l-3 40H21z" fill="#FF7A00"/><rect x="16" y="14" width="32" height="6" rx="3" fill="#fff"/><path d="M22 32h20" stroke="#0B0B0B" stroke-width="3"/></svg>'
  };
  ICONES.combos = ICONES.burgers;
  const ICON_MAIS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';

  const ETAPAS = ['sacola', 'entrega', 'pagamento', 'revisao'];
  const TITULOS = { sacola: 'Sua sacola', entrega: 'Entrega', pagamento: 'Pagamento', revisao: 'Revise seu pedido', demo: 'Pedido de demonstração' };

  // ---------- utilidades ----------
  const $ = (s, el = document) => el.querySelector(s);
  const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const digitos = (s) => String(s || '').replace(/\D/g, '');
  const numero = (s) => { const n = parseFloat(String(s || '').replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return isFinite(n) ? n : NaN; };
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } }
  };
  function mascaraTelefone(v) {
    const d = digitos(v).slice(0, 11);
    if (d.length <= 2) return d;
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }

  // ---------- estado ----------
  let produtos = [];
  // Sacola: uma linha por produto + adicionais escolhidos. { chave: { id, qtd, obs, ad: [ids] } }
  let carrinho = store.get('bb_carrinho', {});
  Object.entries(carrinho).forEach(([k, v]) => { if (!v || typeof v !== 'object') delete carrinho[k]; else { v.id = v.id ?? k; v.ad = Array.isArray(v.ad) ? v.ad : []; } });
  let ADICIONAIS = [];   // { id, nome, preco } ativos
  let cliente = Object.assign({ nome: '', telefone: '', cep: '', rua: '', numero: '', bairro: '', complemento: '', referencia: '' }, store.get('bb_cliente', {}));
  let pagamento = { metodo: '', entrega_tipo: '', precisa_troco: null, troco_para: '' };
  let observacoes = '';
  let etapa = 'sacola';
  let enviando = false;

  // ---------- cardápio ----------
  async function lerSupabase(caminho) {
    const r = await fetch(`${CFG.SUPABASE_URL}/rest/v1/${caminho}`, { headers: { apikey: CFG.SUPABASE_ANON_KEY } });
    if (!r.ok) throw new Error('Falha ao carregar o cardápio');
    return r.json();
  }

  async function carregarTudo() {
    let prods, cats, cfg = null, ads = [];
    if (DEMO) {
      prods = (window.CARDAPIO_DEMO || []).slice();
      cats = (window.CATEGORIAS_DEMO || []).slice();
      ads = (window.ADICIONAIS_DEMO || []).slice();
    } else {
      [prods, cats, cfg, ads] = await Promise.all([
        lerSupabase('produtos?select=*&ativo=eq.true&order=ordem.asc,id.asc'),
        lerSupabase('categorias?select=slug,nome,subtitulo,ordem,eh_combo&ativo=eq.true&order=ordem.asc,nome.asc'),
        lerSupabase('configuracoes?select=*&id=eq.1').then((r) => r[0]).catch(() => null),
        lerSupabase('adicionais?select=id,nome,preco&ativo=eq.true&order=ordem.asc,nome.asc').catch(() => [])
      ]);
    }
    ADICIONAIS = (ads || []).map((a) => ({ ...a, preco: Number(a.preco) }));
    // configurações que a dona muda no painel valem mais que o config.js
    if (cfg) Object.assign(CFG, {
      LOJA_ABERTA: cfg.loja_aberta, TAXA_ENTREGA: Number(cfg.taxa_entrega), PEDIDO_MINIMO: Number(cfg.pedido_minimo),
      TEXTO_HORARIO: cfg.texto_horario || '', WHATSAPP: cfg.whatsapp || CFG.WHATSAPP, HORARIOS: cfg.horarios || null
    });
    CATEGORIAS = cats.map((c) => ({ id: c.slug, nome: c.nome, sub: c.subtitulo || '', combo: !!c.eh_combo }));
    prods = prods.map((p) => ({ ...p, preco: Number(p.preco) }));
    // monta a descrição dos combos e esconde combo com item esgotado
    const porId = new Map(prods.map((p) => [String(p.id), p]));
    return prods.filter((p) => {
      if (!Array.isArray(p.itens_combo) || !p.itens_combo.length) return true;
      const partes = p.itens_combo.map((i) => ({ p: porId.get(String(i.id)), qtd: Number(i.qtd) || 1 }));
      if (partes.some((x) => !x.p)) return false;
      p.inclui = partes.map((x) => `${x.qtd}x ${x.p.nome}`).join(' + ');
      const separado = partes.reduce((s, x) => s + x.p.preco * x.qtd, 0);
      p.economia = separado - p.preco > 0.009 ? separado - p.preco : 0;
      return true;
    });
  }

  function renderCardapio() {
    const cats = CATEGORIAS.filter((c) => produtos.some((p) => p.categoria === c.id));
    $('#categorias').innerHTML = cats.map((c, i) =>
      `<a href="#cat-${c.id}" data-cat="${c.id}"${i === 0 ? ' class="ativa" aria-current="true"' : ''}>${esc(c.nome)}</a>`).join('');
    $('#cardapio').innerHTML = cats.map((c) => `
      <section id="cat-${c.id}" class="secao" data-cat="${c.id}" aria-labelledby="titulo-${c.id}">
        <header class="secao-topo">
          <h2 id="titulo-${c.id}">${esc(c.nome)}</h2>
          <p>${esc(c.sub)}</p>
        </header>
        <div class="lista">${produtos.filter((p) => p.categoria === c.id).map(cardProduto).join('')}</div>
      </section>`).join('') || '<p class="carregando">Nenhum item disponível no momento.</p>';
    observarSecoes();
  }

  function cardProduto(p) {
    const foto = p.imagem_url
      ? `<img src="${esc(p.imagem_url)}" alt="" loading="lazy">`
      : (ICONES[p.categoria] || ICONES.burgers);
    return `
      <article class="produto" data-id="${p.id}">
        <div class="produto-foto">${foto}</div>
        <div class="produto-info">
          <h3>${esc(p.nome)}</h3>
          ${p.inclui ? `<p class="combo-inclui">${esc(p.inclui)}</p>` : ''}
          ${p.descricao ? `<p>${esc(p.descricao)}</p>` : ''}
          <strong class="preco">${brl(p.preco)}</strong>
          ${p.economia ? `<span class="economia">Economize ${brl(p.economia)}</span>` : ''}
        </div>
        <div class="produto-acao" data-acao-de="${p.id}">${acaoProduto(p)}</div>
      </article>`;
  }

  // ---------- adicionais ----------
  const ehBebida = (slug) => slug === 'bebidas' || /bebida/i.test(CATEGORIAS.find((c) => c.id === slug)?.nome || '');
  const usaAdicionais = (p) => !!p && !!p.aceita_adicionais && ADICIONAIS.length > 0 && !ehBebida(p.categoria);
  const chaveDe = (id, ad) => (ad.length ? `${id}+${[...ad].sort((a, b) => a - b).join('.')}` : String(id));
  const gratisDe = (p) => Math.max(0, parseInt(p?.adicionais_gratis, 10) || 0);
  // os N adicionais mais caros escolhidos saem de graça (inclusos no preço do produto)
  function marcarGratis(lista, n) {
    const ordem = lista.map((a, i) => i).sort((x, y) => lista[y].preco - lista[x].preco || x - y);
    const livres = new Set(ordem.slice(0, n));
    return lista.map((a, i) => ({ ...a, gratis: livres.has(i) }));
  }
  const nomeAd = (a) => a.nome + (a.gratis ? ' (grátis)' : '');
  const qtdDoProduto = (id) => Object.values(carrinho).filter((v) => String(v.id) === String(id)).reduce((s, v) => s + v.qtd, 0);

  function acaoProduto(p) {
    const q = qtdDoProduto(p.id);
    if (usaAdicionais(p)) {
      return `<button class="btn-add" type="button" data-acao="escolher" data-id="${p.id}" aria-label="Adicionar ${esc(p.nome)}${q ? ` (${q} na sacola)` : ''}">${ICON_MAIS}${q ? `<span class="btn-add-qtd" aria-hidden="true">${q}</span>` : ''}</button>`;
    }
    if (!q) return `<button class="btn-add" type="button" data-acao="mais" data-id="${p.id}" aria-label="Adicionar ${esc(p.nome)}">${ICON_MAIS}</button>`;
    return stepper(String(p.id), q, p.nome);
  }

  let escolhendo = null;   // produto aberto na janela de adicionais
  function abrirAdicionais(p) {
    escolhendo = p;
    $('#ad-titulo').textContent = p.nome;
    $('#ad-base').textContent = `${brl(p.preco)}${p.descricao ? ` · ${p.descricao}` : ''}`;
    $('#ad-lista').innerHTML = ADICIONAIS.map((a) => `
      <label class="opcao">
        <input type="checkbox" value="${a.id}">
        <span class="opcao-texto"><strong>${esc(a.nome)}</strong></span>
        <span class="ad-preco" data-preco="${a.preco}">+ ${brl(a.preco)}</span>
      </label>`).join('');
    const n = gratisDe(p);
    $('#ad-dica').innerHTML = n
      ? `<strong class="ad-gratis-aviso">${n === 1 ? '1 adicional grátis' : `${n} adicionais grátis`}</strong> — já inclusos no preço. A partir do ${n + 1}º, cada um é cobrado.`
      : 'Opcional. Marque quantos quiser.';
    $('#ad-obs').value = '';
    atualizarTotalAdicionais();
    $('#modal-ad').hidden = false; document.body.classList.add('travado');
    setTimeout(() => $('#ad-titulo').focus(), 50);
  }
  function fecharAdicionais() {
    $('#modal-ad').hidden = true;
    if ($('#painel').hidden) document.body.classList.remove('travado');
    const volta = escolhendo && document.querySelector(`[data-acao-de="${escolhendo.id}"] button`);
    escolhendo = null; volta?.focus();
  }
  function adicionaisMarcados() { return [...document.querySelectorAll('#ad-lista input:checked')].map((i) => Number(i.value)); }
  function atualizarTotalAdicionais() {
    if (!escolhendo) return;
    const n = gratisDe(escolhendo);
    const marcados = marcarGratis(adicionaisMarcados().map((id) => ADICIONAIS.find((a) => a.id === id)).filter(Boolean), n);
    const extra = marcados.reduce((s, a) => s + (a.gratis ? 0 : a.preco), 0);
    const usadosGratis = marcados.filter((a) => a.gratis).length;
    document.querySelectorAll('#ad-lista .opcao').forEach((l) => {
      const inp = l.querySelector('input'); const preco = l.querySelector('.ad-preco');
      l.classList.toggle('marcada', inp.checked);
      const m = marcados.find((a) => a.id === Number(inp.value));
      // marcado e grátis → "Grátis"; ainda sobra grátis para os não marcados → "Grátis"; senão o preço
      const gratis = m ? m.gratis : usadosGratis < n;
      preco.textContent = gratis ? 'Grátis' : `+ ${brl(Number(preco.dataset.preco))}`;
      preco.classList.toggle('ad-preco-gratis', gratis);
    });
    $('#ad-confirmar').textContent = `Adicionar · ${brl(escolhendo.preco + extra)}`;
  }
  function confirmarAdicionais() {
    const p = escolhendo; if (!p) return;
    const ad = adicionaisMarcados();
    const chave = chaveDe(p.id, ad);
    const obs = $('#ad-obs').value.trim().slice(0, 140);
    if (carrinho[chave]) { carrinho[chave].qtd = Math.min(20, carrinho[chave].qtd + 1); if (obs) carrinho[chave].obs = obs; }
    else carrinho[chave] = { id: p.id, qtd: 1, obs, ad };
    store.set('bb_carrinho', carrinho);
    atualizarCard(p.id); renderBarra();
    fecharAdicionais();
  }
  function atualizarCard(id) {
    const p = produtos.find((x) => String(x.id) === String(id));
    const alvo = document.querySelector(`[data-acao-de="${id}"]`);
    if (p && alvo) alvo.innerHTML = acaoProduto(p);
  }

  function stepper(id, q, nome) {
    return `<div class="stepper" role="group" aria-label="Quantidade de ${esc(nome)}">
      <button type="button" data-acao="menos" data-id="${id}" aria-label="Tirar um">−</button>
      <span aria-live="polite">${q}</span>
      <button type="button" data-acao="mais" data-id="${id}" aria-label="Pôr mais um">+</button>
    </div>`;
  }

  // Categoria ativa no menu: calculada pela rolagem, sem nunca mexer na rolagem da página.
  let travaRolagem = false;
  let ouvindoRolagem = false;
  const semMovimento = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const alturaMenu = () => document.querySelector('.categorias')?.offsetHeight || 0;

  function marcarAtiva(cat) {
    const trilho = $('#categorias');
    trilho.querySelectorAll('a').forEach((a) => {
      const ativo = a.dataset.cat === cat;
      if (a.classList.contains('ativa') === ativo) return;
      a.classList.toggle('ativa', ativo);
      if (ativo) {
        a.setAttribute('aria-current', 'true');
        // só desliza o menu para o lado (no celular), nunca a página
        if (trilho.scrollWidth > trilho.clientWidth) {
          trilho.scrollTo({ left: a.offsetLeft - (trilho.clientWidth - a.offsetWidth) / 2, behavior: semMovimento() ? 'auto' : 'smooth' });
        }
      } else a.removeAttribute('aria-current');
    });
  }

  function categoriaNaTela() {
    const secoes = [...document.querySelectorAll('.secao')];
    if (!secoes.length) return null;
    // no fim da página, a última categoria fica ativa mesmo se for curta
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) return secoes.at(-1).dataset.cat;
    const linha = alturaMenu() + 24;
    let atual = secoes[0];
    for (const s of secoes) { if (s.getBoundingClientRect().top <= linha) atual = s; else break; }
    return atual.dataset.cat;
  }

  function observarSecoes() {
    marcarAtiva(categoriaNaTela());
    if (ouvindoRolagem) return;
    ouvindoRolagem = true;
    let agendado = false;
    window.addEventListener('scroll', () => {
      if (travaRolagem || agendado) return;
      agendado = true;
      requestAnimationFrame(() => { agendado = false; if (!travaRolagem) marcarAtiva(categoriaNaTela()); });
    }, { passive: true });

    // clique numa categoria: vai direto até ela
    $('#categorias').addEventListener('click', (e) => {
      const a = e.target.closest('a[data-cat]');
      if (!a) return;
      e.preventDefault();
      const alvo = document.getElementById(`cat-${a.dataset.cat}`);
      if (!alvo) return;
      marcarAtiva(a.dataset.cat);
      travaRolagem = true;
      const destino = alvo.getBoundingClientRect().top + window.scrollY - alturaMenu() - 8;
      window.scrollTo({ top: Math.max(0, destino), behavior: semMovimento() ? 'auto' : 'smooth' });
      let soltar;
      const liberar = () => { clearTimeout(soltar); window.removeEventListener('scrollend', liberar); travaRolagem = false; };
      window.addEventListener('scrollend', liberar, { once: true });
      soltar = setTimeout(liberar, 1200);   // navegadores sem "scrollend"
      alvo.setAttribute('tabindex', '-1');
      alvo.focus({ preventScroll: true });
    });
  }

  // ---------- carrinho ----------
  function itensCarrinho() {
    return Object.entries(carrinho).map(([chave, v]) => {
      const p = produtos.find((x) => String(x.id) === String(v.id));
      if (!p || !(v.qtd > 0)) return null;
      const adicionais = usaAdicionais(p) ? marcarGratis((v.ad || []).map((id) => ADICIONAIS.find((a) => a.id === id)).filter(Boolean), gratisDe(p)) : [];
      const preco = p.preco + adicionais.reduce((s, a) => s + (a.gratis ? 0 : a.preco), 0);   // preço de uma unidade
      return { ...p, chave, qtd: v.qtd, obs: v.obs || '', adicionais, preco, textoAd: adicionais.map(nomeAd).join(', ') };
    }).filter(Boolean);
  }
  function totais() {
    const sub = itensCarrinho().reduce((s, i) => s + i.preco * i.qtd, 0);
    const taxa = sub > 0 ? Number(CFG.TAXA_ENTREGA || 0) : 0;
    return { sub, taxa, total: sub + taxa, qtd: itensCarrinho().reduce((s, i) => s + i.qtd, 0) };
  }
  function alterar(chave, delta) {
    const linha = carrinho[chave] || { id: chave, qtd: 0, obs: '', ad: [] };
    const q = Math.max(0, Math.min(20, linha.qtd + delta));
    if (q === 0) delete carrinho[chave];
    else carrinho[chave] = { ...linha, qtd: q };
    store.set('bb_carrinho', carrinho);
    atualizarCard(linha.id);
    renderBarra();
    if (!$('#painel').hidden && etapa === 'sacola') renderEtapa();
  }
  function renderBarra() {
    const t = totais();
    $('#barra-sacola').hidden = t.qtd === 0;
    $('#barra-qtd').textContent = t.qtd;
    $('#barra-total').textContent = brl(t.sub);
  }

  // ---------- painel / etapas ----------
  function abrirPainel() {
    etapa = 'sacola';
    $('#painel').hidden = false;
    document.body.classList.add('travado');
    renderEtapa();
    setTimeout(() => $('#painel-titulo').focus?.(), 50);
  }
  function fecharPainel() {
    $('#painel').hidden = true;
    document.body.classList.remove('travado');
    $('#abrir-sacola').focus();
  }

  function renderEtapa() {
    const corpo = $('#painel-corpo');
    $('#painel-titulo').textContent = TITULOS[etapa];
    $('#painel-titulo').tabIndex = -1;
    $('#painel-erro').textContent = '';
    $('#painel-voltar').style.visibility = etapa === 'sacola' || etapa === 'demo' ? 'hidden' : 'visible';
    $('#passos').hidden = etapa === 'demo';
    const idx = ETAPAS.indexOf(etapa);
    document.querySelectorAll('#passos li').forEach((li, i) => {
      li.classList.toggle('feito', i < idx);
      li.classList.toggle('atual', i === idx);
      if (i === idx) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });

    if (etapa === 'sacola') corpo.innerHTML = htmlSacola();
    if (etapa === 'entrega') corpo.innerHTML = htmlEntrega();
    if (etapa === 'pagamento') corpo.innerHTML = htmlPagamento();
    if (etapa === 'revisao') corpo.innerHTML = htmlRevisao();
    corpo.scrollTop = 0;

    const t = totais();
    $('#painel-totais').innerHTML = etapa === 'demo' ? '' : `
      <div><span>Subtotal</span><span>${brl(t.sub)}</span></div>
      <div><span>Entrega</span><span>${t.taxa ? brl(t.taxa) : 'Grátis'}</span></div>
      <div class="total"><span>Total</span><span>${brl(t.total)}</span></div>`;

    const btn = $('#painel-avancar');
    btn.disabled = enviando;
    btn.textContent = {
      sacola: 'Continuar',
      entrega: 'Ir para o pagamento',
      pagamento: 'Revisar pedido',
      revisao: ['pix', 'cartao', 'mercadopago'].includes(pagamento.metodo) ? `Pagar ${brl(t.total)}` : 'Fazer pedido',
      demo: 'Fechar'
    }[etapa];
  }

  function htmlSacola() {
    const itens = itensCarrinho();
    if (!itens.length) return '<p class="vazio">Sua sacola está vazia. Escolha algo brabo no cardápio!</p>';
    return `<ul class="sacola">${itens.map((i) => `
      <li class="sacola-item">
        <div class="sacola-linha">
          <div><strong>${esc(i.nome)}</strong>${i.inclui ? `<span>${esc(i.inclui)}</span>` : ''}${i.textoAd ? `<span class="sacola-ad">+ ${esc(i.textoAd)}</span>` : ''}<span>${brl(i.preco)} cada</span></div>
          ${stepper(i.chave, i.qtd, i.nome)}
        </div>
        <label class="campo-mini">
          <span class="sr">Observação para ${esc(i.nome)}</span>
          <input type="text" maxlength="140" data-obs="${esc(i.chave)}" value="${esc(i.obs)}" placeholder="Observação (ex.: sem cebola)">
        </label>
      </li>`).join('')}</ul>
      <label class="campo">
        <span>Alguma observação geral?</span>
        <textarea id="obs-geral" maxlength="300" rows="2" placeholder="Ex.: interfone quebrado, ligar quando chegar">${esc(observacoes)}</textarea>
      </label>`;
  }

  function campo(id, rotulo, valor, extra = '') {
    return `<label class="campo"><span>${rotulo}</span><input id="c-${id}" name="${id}" value="${esc(valor)}" ${extra}></label>`;
  }
  function htmlEntrega() {
    return `<form id="form-entrega" class="form" novalidate onsubmit="return false">
      ${campo('nome', 'Seu nome', cliente.nome, 'autocomplete="name" required maxlength="80"')}
      ${campo('telefone', 'WhatsApp', mascaraTelefone(cliente.telefone), 'type="tel" inputmode="tel" autocomplete="tel" required placeholder="(00) 00000-0000"')}
      <div class="grade-2">
        ${campo('cep', 'CEP', cliente.cep, 'inputmode="numeric" autocomplete="postal-code" maxlength="9" placeholder="00000-000"')}
        ${campo('numero', 'Número', cliente.numero, 'required maxlength="10" autocomplete="address-line2"')}
      </div>
      ${campo('rua', 'Rua', cliente.rua, 'required maxlength="120" autocomplete="address-line1"')}
      ${campo('bairro', 'Bairro', cliente.bairro, 'required maxlength="80"')}
      ${campo('complemento', 'Complemento (opcional)', cliente.complemento, 'maxlength="80" placeholder="Apto, bloco, casa…"')}
      ${campo('referencia', 'Ponto de referência (opcional)', cliente.referencia, 'maxlength="120"')}
    </form>`;
  }

  function radio(nome, valor, titulo, desc, marcado) {
    return `<label class="opcao${marcado ? ' marcada' : ''}">
      <input type="radio" name="${nome}" value="${valor}"${marcado ? ' checked' : ''}>
      <span class="opcao-texto"><strong>${titulo}</strong>${desc ? `<small>${desc}</small>` : ''}</span>
    </label>`;
  }
  function htmlPagamento() {
    const p = pagamento;
    const t = totais();
    const trocoNum = numero(p.troco_para);
    const trocoInfo = p.precisa_troco && trocoNum > t.total ? `<p class="dica">Troco de <strong>${brl(trocoNum - t.total)}</strong></p>` : '';
    return `<form id="form-pag" class="form" novalidate onsubmit="return false">
      <fieldset class="grupo">
        <legend>Pagar agora, pelo site</legend>
        ${radio('metodo', 'pix', 'Pix', 'Aprovação na hora, via Mercado Pago', p.metodo === 'pix')}
        ${radio('metodo', 'cartao', 'Cartão de crédito ou débito', 'Pagamento seguro pelo Mercado Pago', p.metodo === 'cartao')}
        ${radio('metodo', 'mercadopago', 'Conta Mercado Pago', 'Saldo, cartões salvos e outras opções', p.metodo === 'mercadopago')}
      </fieldset>
      <fieldset class="grupo">
        <legend>Pagar na entrega</legend>
        ${radio('metodo', 'entrega', 'Pagar ao receber', 'Dinheiro, cartão na maquininha ou Pix', p.metodo === 'entrega')}
      </fieldset>
      ${p.metodo === 'entrega' ? `
      <fieldset class="grupo sub">
        <legend>Como você vai pagar na entrega?</legend>
        ${radio('entrega_tipo', 'dinheiro', 'Dinheiro', '', p.entrega_tipo === 'dinheiro')}
        ${radio('entrega_tipo', 'cartao', 'Cartão (maquininha)', 'Crédito ou débito', p.entrega_tipo === 'cartao')}
        ${radio('entrega_tipo', 'pix', 'Pix na entrega', '', p.entrega_tipo === 'pix')}
      </fieldset>` : ''}
      ${p.metodo === 'entrega' && p.entrega_tipo === 'dinheiro' ? `
      <fieldset class="grupo sub">
        <legend>Precisa de troco?</legend>
        <div class="grade-2">
          ${radio('precisa_troco', 'sim', 'Sim', '', p.precisa_troco === true)}
          ${radio('precisa_troco', 'nao', 'Não', '', p.precisa_troco === false)}
        </div>
      </fieldset>` : ''}
      ${p.metodo === 'entrega' && p.entrega_tipo === 'dinheiro' && p.precisa_troco ? `
      <label class="campo">
        <span>Troco para quanto? <em>(obrigatório)</em></span>
        <input id="c-troco" inputmode="decimal" required placeholder="Ex.: 100,00" value="${esc(p.troco_para)}" aria-describedby="troco-dica">
      </label>
      <div id="troco-dica">${trocoInfo || `<p class="dica">Total do pedido: ${brl(t.total)}</p>`}</div>` : ''}
    </form>`;
  }

  function textoPagamento() {
    const p = pagamento;
    const t = totais();
    if (p.metodo === 'pix') return 'Pix pelo site (Mercado Pago)';
    if (p.metodo === 'cartao') return 'Cartão pelo site (Mercado Pago)';
    if (p.metodo === 'mercadopago') return 'Conta Mercado Pago';
    const tipo = { dinheiro: 'Dinheiro', cartao: 'Cartão na maquininha', pix: 'Pix na entrega' }[p.entrega_tipo] || '';
    if (p.entrega_tipo !== 'dinheiro') return `Na entrega — ${tipo}`;
    if (!p.precisa_troco) return 'Na entrega — Dinheiro, sem troco';
    const v = numero(p.troco_para);
    return `Na entrega — Dinheiro, troco para ${brl(v)} (troco de ${brl(v - t.total)})`;
  }
  function textoEndereco() {
    const c = cliente;
    return [`${c.rua}, ${c.numero}`, c.complemento, c.bairro, c.cep && `CEP ${c.cep}`].filter(Boolean).join(' · ');
  }

  function htmlRevisao() {
    return `<div class="revisao">
      <section><h3>Itens</h3><ul class="lista-resumo">${itensCarrinho().map((i) =>
        `<li><span>${i.qtd}× ${esc(i.nome)}${i.inclui ? `<small>${esc(i.inclui)}</small>` : ''}${i.textoAd ? `<small>+ ${esc(i.textoAd)}</small>` : ''}${i.obs ? `<small>${esc(i.obs)}</small>` : ''}</span><span>${brl(i.preco * i.qtd)}</span></li>`).join('')}</ul>
        ${observacoes ? `<p class="obs">Obs.: ${esc(observacoes)}</p>` : ''}
        <button type="button" class="link" data-ir="sacola">Alterar itens</button></section>
      <section><h3>Entrega para</h3><p><strong>${esc(cliente.nome)}</strong> · ${esc(mascaraTelefone(cliente.telefone))}</p>
        <p>${esc(textoEndereco())}</p>${cliente.referencia ? `<p class="obs">Ref.: ${esc(cliente.referencia)}</p>` : ''}
        <button type="button" class="link" data-ir="entrega">Alterar endereço</button></section>
      <section><h3>Pagamento</h3><p>${esc(textoPagamento())}</p>
        <button type="button" class="link" data-ir="pagamento">Alterar pagamento</button></section>
      ${['pix', 'cartao', 'mercadopago'].includes(pagamento.metodo) ? '<p class="dica">Você vai para o ambiente seguro do Mercado Pago e volta para cá quando o pagamento for aprovado.</p>' : ''}
    </div>`;
  }

  // ---------- validação ----------
  function lerEntrega() {
    const f = $('#form-entrega'); if (!f) return;
    ['nome', 'telefone', 'cep', 'rua', 'numero', 'bairro', 'complemento', 'referencia'].forEach((k) => {
      const el = f.elements[k]; if (el) cliente[k] = el.value.trim();
    });
    cliente.telefone = digitos(cliente.telefone);
    store.set('bb_cliente', cliente);
  }
  function validar() {
    const t = totais();
    if (etapa === 'sacola') {
      if (!t.qtd) return 'Sua sacola está vazia.';
      if (CFG.PEDIDO_MINIMO && t.sub < CFG.PEDIDO_MINIMO) return `O pedido mínimo é de ${brl(CFG.PEDIDO_MINIMO)}.`;
      const est = estadoAgora();
      if (!est.aberta) return `A loja está fechada agora.${est.texto && !est.manual ? ` ${est.texto}.` : ' Volte no nosso horário!'}`;
    }
    if (etapa === 'entrega') {
      lerEntrega();
      const faltando = [];
      if (cliente.nome.length < 2) faltando.push(['nome', 'seu nome']);
      if (cliente.telefone.length < 10) faltando.push(['telefone', 'um WhatsApp válido com DDD']);
      if (!cliente.rua) faltando.push(['rua', 'a rua']);
      if (!cliente.numero) faltando.push(['numero', 'o número']);
      if (!cliente.bairro) faltando.push(['bairro', 'o bairro']);
      document.querySelectorAll('#form-entrega input').forEach((i) => i.removeAttribute('aria-invalid'));
      faltando.forEach(([k]) => $(`#c-${k}`)?.setAttribute('aria-invalid', 'true'));
      if (faltando.length) { $(`#c-${faltando[0][0]}`)?.focus(); return `Preencha ${faltando.map((f) => f[1]).join(', ')}.`; }
    }
    if (etapa === 'pagamento') {
      const p = pagamento;
      if (!p.metodo) return 'Escolha a forma de pagamento.';
      if (p.metodo === 'entrega') {
        if (!p.entrega_tipo) return 'Diga como vai pagar na entrega.';
        if (p.entrega_tipo === 'dinheiro') {
          if (p.precisa_troco === null) return 'Diga se precisa de troco.';
          if (p.precisa_troco) {
            const v = numero(p.troco_para);
            if (!(v > 0)) { $('#c-troco')?.focus(); return 'Informe o valor para o troco.'; }
            if (v <= t.total) { $('#c-troco')?.focus(); return `O valor para troco precisa ser maior que o total (${brl(t.total)}).`; }
          }
        }
      }
    }
    return '';
  }

  async function avancar() {
    if (etapa === 'demo') { fecharPainel(); return; }
    const erro = validar();
    if (erro) { $('#painel-erro').textContent = erro; return; }
    if (etapa !== 'revisao') { etapa = ETAPAS[ETAPAS.indexOf(etapa) + 1]; renderEtapa(); return; }
    await enviarPedido();
  }
  function voltar() {
    if (etapa === 'entrega') lerEntrega();
    const i = ETAPAS.indexOf(etapa);
    if (i > 0) { etapa = ETAPAS[i - 1]; renderEtapa(); }
  }

  // ---------- envio ----------
  function montarPayload() {
    return {
      cliente: { nome: cliente.nome, telefone: cliente.telefone },
      endereco: { cep: cliente.cep, rua: cliente.rua, numero: cliente.numero, bairro: cliente.bairro, complemento: cliente.complemento, referencia: cliente.referencia },
      itens: itensCarrinho().map((i) => ({ id: i.id, qtd: i.qtd, obs: i.obs, adicionais: i.adicionais.map((a) => a.id) })),
      pagamento: {
        metodo: pagamento.metodo,
        entrega_tipo: pagamento.metodo === 'entrega' ? pagamento.entrega_tipo : null,
        precisa_troco: pagamento.metodo === 'entrega' && pagamento.entrega_tipo === 'dinheiro' ? pagamento.precisa_troco : null,
        troco_para: pagamento.precisa_troco ? numero(pagamento.troco_para) : null
      },
      observacoes
    };
  }

  async function enviarPedido() {
    if (enviando) return;
    if (DEMO) {
      etapa = 'demo';
      renderEtapa();
      $('#painel-corpo').innerHTML = `
        <div class="demo">
          <p><strong>Modo demonstração.</strong> O catálogo ainda não está ligado ao Supabase, ao Worker e ao Mercado Pago, então nada foi cobrado nem enviado.</p>
          <p>No catálogo real, depois do pagamento aprovado (ou logo depois de fechar, se for pagar na entrega), o cliente toca em <strong>Enviar pedido para a loja</strong> e o WhatsApp dele abre com esta mensagem pronta:</p>
          <pre>${esc(previaMensagem())}</pre>
        </div>`;
      return;
    }
    enviando = true;
    const btn = $('#painel-avancar');
    btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      const r = await fetch(`${CFG.API_URL.replace(/\/$/, '')}/pedidos`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(montarPayload())
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.id) throw new Error(j.erro || 'Não conseguimos enviar seu pedido. Tente de novo.');
      store.set('bb_ultimo_pedido', j.id);
      location.href = j.checkout_url || `pedido.html?id=${encodeURIComponent(j.id)}`;
    } catch (e) {
      enviando = false;
      renderEtapa();
      $('#painel-erro').textContent = e.message;
    }
  }

  function previaMensagem() {
    const t = totais();
    const d = { entrega_tipo: pagamento.entrega_tipo };
    if (pagamento.entrega_tipo === 'dinheiro') {
      d.precisa_troco = pagamento.precisa_troco;
      if (pagamento.precisa_troco) { d.troco_para = numero(pagamento.troco_para); d.troco = d.troco_para - t.total; }
    }
    return window.montarMensagemWhatsApp({
      numero: 123, codigo: 'DEMO1234',
      forma_pagamento: pagamento.metodo, pagamento_detalhe: pagamento.metodo === 'entrega' ? d : null,
      cliente_nome: cliente.nome, cliente_telefone: cliente.telefone,
      endereco: { cep: cliente.cep, rua: cliente.rua, numero: cliente.numero, bairro: cliente.bairro, complemento: cliente.complemento, referencia: cliente.referencia },
      itens: itensCarrinho().map((i) => ({ nome: i.nome, qtd: i.qtd, preco: i.preco, obs: i.obs, inclui: i.inclui, adicionais: i.adicionais })),
      subtotal: t.sub, taxa_entrega: t.taxa, total: t.total, observacoes
    });
  }

  // ---------- CEP ----------
  async function buscarCep(cep) {
    const d = digitos(cep);
    if (d.length !== 8) return;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${d}/json/`);
      const j = await r.json();
      if (j.erro) return;
      const rua = $('#c-rua'), bairro = $('#c-bairro');
      if (rua && !rua.value) rua.value = j.logradouro || '';
      if (bairro && !bairro.value) bairro.value = j.bairro || '';
      $('#c-numero')?.focus();
    } catch { /* sem internet ou CEP indisponível: segue manual */ }
  }

  // ---------- eventos ----------
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-acao], [data-ir]');
    if (!el) return;
    if (el.dataset.ir) { if (etapa === 'entrega') lerEntrega(); etapa = el.dataset.ir; renderEtapa(); return; }
    const acao = el.dataset.acao;
    if (acao === 'mais') alterar(el.dataset.id, +1);
    if (acao === 'menos') alterar(el.dataset.id, -1);
    if (acao === 'fechar') fecharPainel();
    if (acao === 'escolher') abrirAdicionais(produtos.find((p) => String(p.id) === el.dataset.id));
  });
  $('#ad-lista').addEventListener('change', atualizarTotalAdicionais);
  $('#ad-confirmar').addEventListener('click', confirmarAdicionais);
  document.querySelectorAll('[data-fechar-ad]').forEach((b) => b.addEventListener('click', fecharAdicionais));

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.closest('#painel')) $('#painel-erro').textContent = '';
    if (el.dataset.obs) { const id = el.dataset.obs; if (carrinho[id]) { carrinho[id].obs = el.value; store.set('bb_carrinho', carrinho); } }
    if (el.id === 'obs-geral') observacoes = el.value;
    if (el.id === 'c-telefone') el.value = mascaraTelefone(el.value);
    if (el.id === 'c-cep') { const d = digitos(el.value).slice(0, 8); el.value = d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; if (d.length === 8) buscarCep(d); }
    if (el.id === 'c-troco') {
      pagamento.troco_para = el.value;
      const v = numero(el.value), t = totais();
      const dica = $('#troco-dica');
      if (dica) dica.innerHTML = v > t.total
        ? `<p class="dica">Troco de <strong>${brl(v - t.total)}</strong></p>`
        : `<p class="dica">Total do pedido: ${brl(t.total)}</p>`;
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.type !== 'radio' || !el.closest('#form-pag')) return;
    $('#painel-erro').textContent = '';
    if (el.name === 'metodo') {
      pagamento.metodo = el.value;
      if (el.value !== 'entrega') { pagamento.entrega_tipo = ''; pagamento.precisa_troco = null; pagamento.troco_para = ''; }
    }
    if (el.name === 'entrega_tipo') { pagamento.entrega_tipo = el.value; if (el.value !== 'dinheiro') { pagamento.precisa_troco = null; pagamento.troco_para = ''; } }
    if (el.name === 'precisa_troco') { pagamento.precisa_troco = el.value === 'sim'; if (!pagamento.precisa_troco) pagamento.troco_para = ''; }
    renderEtapa();
    const foco = document.querySelector(`#form-pag input[name="${el.name}"][value="${el.value}"]`);
    foco?.focus();
    if (el.name === 'precisa_troco' && pagamento.precisa_troco) $('#c-troco')?.focus();
  });

  $('#abrir-sacola').addEventListener('click', abrirPainel);
  $('#painel-avancar').addEventListener('click', avancar);
  $('#painel-voltar').addEventListener('click', voltar);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#modal-ad').hidden) fecharAdicionais(); else if (!$('#painel').hidden) fecharPainel();
  });

  // ---------- início ----------
  const estadoAgora = () => (window.BBHorario
    ? window.BBHorario.estadoLoja({ loja_aberta: CFG.LOJA_ABERTA, horarios: CFG.HORARIOS })
    : { aberta: CFG.LOJA_ABERTA !== false, texto: '' });
  setInterval(() => renderTopo(), 60000);   // abre e fecha sozinho com a página aberta
  function renderTopo() {
    const st = $('#status-loja');
    const est = estadoAgora();
    st.textContent = est.aberta ? 'Aberto agora' : 'Fechado agora';
    st.classList.toggle('fechado', !est.aberta);
    const partes = [];
    // com horário automático, mostra "Fecha à meia-noite" / "Abre hoje às 17h"; sem ele, o texto livre do painel
    if (est.texto && !est.manual) partes.push(est.texto); else if (CFG.TEXTO_HORARIO) partes.push(CFG.TEXTO_HORARIO);
    partes.push(Number(CFG.TAXA_ENTREGA) ? `Entrega ${brl(CFG.TAXA_ENTREGA)}` : 'Entrega grátis');
    $('#info-entrega').textContent = partes.join(' · ');
    const w = digitos(CFG.WHATSAPP);
    if (w && !/^550+$/.test(w)) $('#rodape-whats').innerHTML = `<a href="https://wa.me/${w}" target="_blank" rel="noopener">Fale com a gente no WhatsApp</a>`;
  }

  (async function iniciar() {
    renderTopo();
    try {
      produtos = await carregarTudo();
      renderTopo();
    } catch {
      $('#cardapio').innerHTML = '<p class="carregando">Não foi possível carregar o cardápio. Atualize a página.</p>';
      return;
    }
    // remove da sacola itens que saíram do cardápio
    Object.entries(carrinho).forEach(([k, v]) => { if (!produtos.some((p) => String(p.id) === String(v.id))) delete carrinho[k]; });
    store.set('bb_carrinho', carrinho);
    renderCardapio();
    renderBarra();
  })();
})();
