(() => {
  'use strict';

  const CFG = window.BRABUS_CONFIG || {};
  const DEMO = !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY || !window.supabase;
  let categorias = [];   // vêm do banco: { slug, nome, subtitulo, ordem, ativo, eh_combo }
  const ehCombo = (slug) => !!categorias.find((c) => c.slug === slug)?.eh_combo;
  function criarSlug(nome) {
    const base = String(nome).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 34) || 'categoria';
    let slug = base.length < 2 ? `${base}-cat` : base, n = 2;
    while (categorias.some((c) => c.slug === slug)) slug = `${base}-${n++}`;
    return slug;
  }
  // Só aparecem pedidos PAGOS (online) ou para PAGAR NA ENTREGA. Não pagos e recusados ficam de fora.
  const FILAS = {
    novos:     ['pago', 'recebido'],
    preparo:   ['em_preparo'],
    entrega:   ['saiu_para_entrega'],
    historico: ['entregue', 'cancelado']
  };
  const ABERTOS = [...FILAS.novos, ...FILAS.preparo, ...FILAS.entrega];
  // contam como venda no caixa (pedido na entrega conta assim que é recebido)
  const VENDIDOS = ['pago', 'recebido', 'em_preparo', 'saiu_para_entrega', 'entregue'];
  // pode excluir: cancelado, pagamento recusado ou pagamento online abandonado há mais de 1 dia
  const podeExcluir = (p) => p.status === 'cancelado' || p.status === 'pagamento_recusado'
    || (p.status === 'aguardando_pagamento' && Date.now() - new Date(p.criado_em).getTime() > 864e5);
  const STATUS = {
    aguardando_pagamento: { nome: 'Aguardando pagamento', tom: 'espera' },
    pago:                 { nome: 'Novo · PAGO',              tom: 'novo',  proximo: ['em_preparo', 'Colocar em preparo'] },
    recebido:             { nome: 'Novo · pagar na entrega', tom: 'novo', proximo: ['em_preparo', 'Colocar em preparo'] },
    em_preparo:           { nome: 'Em preparo',           tom: 'andamento', proximo: ['saiu_para_entrega', 'Pronto, enviar para entrega'] },
    saiu_para_entrega:    { nome: 'Indo para entrega',    tom: 'andamento', proximo: ['entregue', 'Finalizar pedido'] },
    entregue:             { nome: 'Finalizado',           tom: 'fim' },
    cancelado:            { nome: 'Cancelado',            tom: 'erro' },
    pagamento_recusado:   { nome: 'Pagamento recusado',   tom: 'erro' }
  };

  // ---------- utilidades ----------
  const $ = (s) => document.querySelector(s);
  const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const digitos = (s) => String(s || '').replace(/\D/g, '');
  const numero = (s) => { const n = parseFloat(String(s ?? '').replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return isFinite(n) ? n : NaN; };
  const decimal = (v) => Number(v || 0).toFixed(2).replace('.', ',');
  const hora = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const tel = (t) => { const d = digitos(t); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : d; };
  const zap = (t) => { const d = digitos(t); return d.startsWith('55') && d.length > 11 ? d : `55${d}`; };
  let timerAviso;
  function avisar(msg, erro = false) {
    const a = $('#aviso'); a.textContent = msg; a.classList.toggle('erro', erro); a.classList.add('ver');
    clearTimeout(timerAviso); timerAviso = setTimeout(() => a.classList.remove('ver'), 2600);
  }
  function erroLegivel(e) {
    const m = String(e?.message || e || '');
    if (/invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/email not confirmed/i.test(m)) return 'Confirme o e-mail antes de entrar (veja sua caixa de entrada).';
    if (/rate limit|too many/i.test(m)) return 'Muitas tentativas. Espere um pouco e tente de novo.';
    if (/password should be/i.test(m)) return 'A senha precisa ter pelo menos 8 caracteres.';
    if (/failed to fetch|network/i.test(m)) return 'Sem conexão. Confira a internet.';
    return 'Não deu certo. Tente de novo.';
  }

  // Reduz a foto do celular para no máximo 900 px antes de enviar (fica leve e rápida).
  async function reduzirFoto(arquivo) {
    const img = await createImageBitmap(arquivo);
    const escala = Math.min(1, 900 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
  }

  // ---------- dados: Supabase (real) ou memória (demonstração) ----------
  const api = DEMO ? apiDemo() : apiReal();

  function apiReal() {
    const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
    const ok = ({ data, error }) => { if (error) throw error; return data; };
    return {
      aoMudarSessao: (fn) => sb.auth.onAuthStateChange((evento, sessao) => fn(evento, sessao)),
      sessao: async () => (await sb.auth.getSession()).data.session,
      entrar: async (email, senha) => ok(await sb.auth.signInWithPassword({ email, password: senha })),
      sair: async () => { await sb.auth.signOut(); },
      recuperar: async (email) => ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] })),
      novaSenha: async (senha) => ok(await sb.auth.updateUser({ password: senha })),
      ehAdmin: async () => ok(await sb.rpc('eh_admin')) === true,
      produtos: async () => ok(await sb.from('produtos').select('*').order('categoria').order('ordem').order('id')),
      categorias: async () => ok(await sb.from('categorias').select('*').order('ordem').order('nome')),
      salvarCategoria: async (c, novo) => (novo
        ? ok(await sb.from('categorias').insert(c))
        : ok(await sb.from('categorias').update({ nome: c.nome, subtitulo: c.subtitulo, eh_combo: c.eh_combo, ativo: c.ativo, ordem: c.ordem }).eq('slug', c.slug))),
      excluirCategoria: async (slug) => ok(await sb.from('categorias').delete().eq('slug', slug)),
      salvarProduto: async (p) => {
        const campos = { categoria: p.categoria, nome: p.nome, descricao: p.descricao, preco: p.preco, ativo: p.ativo, imagem_url: p.imagem_url, itens_combo: p.itens_combo, aceita_adicionais: p.aceita_adicionais };
        if ('adicionais_gratis' in p) campos.adicionais_gratis = p.adicionais_gratis;
        return p.id ? ok(await sb.from('produtos').update(campos).eq('id', p.id)) : ok(await sb.from('produtos').insert(campos));
      },
      disponivel: async (id, ativo) => ok(await sb.from('produtos').update({ ativo }).eq('id', id)),
      adicionais: async () => ok(await sb.from('adicionais').select('*').order('ordem').order('nome')),
      salvarAdicional: async (a) => (a.id
        ? ok(await sb.from('adicionais').update({ nome: a.nome, preco: a.preco, ativo: a.ativo }).eq('id', a.id))
        : ok(await sb.from('adicionais').insert({ nome: a.nome, preco: a.preco, ativo: true, ordem: a.ordem || 0 }))),
      excluirAdicional: async (id) => ok(await sb.from('adicionais').delete().eq('id', id)),
      excluirProduto: async (id) => ok(await sb.from('produtos').delete().eq('id', id)),
      enviarFoto: async (arquivo) => {
        const blob = await reduzirFoto(arquivo);
        const nome = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        ok(await sb.storage.from('produtos').upload(nome, blob, { contentType: 'image/jpeg', upsert: false }));
        return sb.storage.from('produtos').getPublicUrl(nome).data.publicUrl;
      },
      pedidos: async () => ok(await sb.from('pedidos').select('*').in('status', [...ABERTOS, ...FILAS.historico]).order('criado_em', { ascending: false }).limit(80)),
      // avisa na hora quando um pedido entra ou muda (Supabase Realtime); devolve como parar
      aoMudarPedidos: (fn, aoConectar) => {
        const canal = sb.channel('pedidos-painel')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos' }, () => fn())
          .subscribe((estado) => aoConectar(estado === 'SUBSCRIBED'));
        return () => sb.removeChannel(canal);
      },
      statusPedido: async (id, status) => ok(await sb.from('pedidos').update({ status }).eq('id', id)),
      // caixa: todos os pedidos do período (busca em páginas de 1000)
      caixa: async (inicio, fim) => {
        const campos = 'id,numero,criado_em,status,cliente_nome,subtotal,taxa_entrega,total,forma_pagamento,pagamento_detalhe';
        let todos = [];
        for (let de = 0; de < 20000; de += 1000) {
          const pag = ok(await sb.from('pedidos').select(campos).gte('criado_em', inicio.toISOString()).lt('criado_em', fim.toISOString())
            .order('criado_em', { ascending: false }).range(de, de + 999));
          todos = todos.concat(pag); if (pag.length < 1000) break;
        }
        return todos;
      },
      excluirPedidos: async (ids) => ok(await sb.from('pedidos').delete().in('id', ids).select('id')),
      config: async () => ok(await sb.from('configuracoes').select('*').eq('id', 1).single()),
      salvarConfig: async (c) => ok(await sb.from('configuracoes').update({ ...c, atualizado_em: new Date().toISOString() }).eq('id', 1))
    };
  }

  function apiDemo() {
    let logado = false;
    let prods = (window.CARDAPIO_DEMO || []).map((p, i) => ({ itens_combo: null, ...p, ativo: true, ordem: i, imagem_url: null }));
    let cats = (window.CATEGORIAS_DEMO || []).map((c) => ({ ...c }));
    let adds = (window.ADICIONAIS_DEMO || []).map((a, i) => ({ ...a, ativo: true, ordem: i }));
    let cfg = { loja_aberta: true, taxa_entrega: CFG.TAXA_ENTREGA ?? 5, pedido_minimo: 0, texto_horario: '', whatsapp: '', horarios: [0, 1, 2, 3, 4, 5, 6].map((d) => (d === 6 ? null : { abre: '17:00', fecha: '00:00' })) };
    const agora = Date.now();
    let peds = [
      { id: 'd1', numero: 12, criado_em: new Date(agora - 4 * 60e3).toISOString(), status: 'pago', cliente_nome: 'Cliente de exemplo', cliente_telefone: '87999990000',
        endereco: { rua: 'Rua Exemplo', numero: '100', bairro: 'Centro', referencia: 'Portão laranja' }, itens: [{ nome: 'Rainha da Brasa', qtd: 2, preco: 36.9, obs: 'sem cebola' }, { nome: 'Refrigerante lata', qtd: 2, preco: 6 }],
        subtotal: 85.8, taxa_entrega: 5, total: 90.8, forma_pagamento: 'pix', pagamento_detalhe: null, observacoes: '' },
      { id: 'd2', numero: 11, criado_em: new Date(agora - 18 * 60e3).toISOString(), status: 'em_preparo', cliente_nome: 'Outro cliente', cliente_telefone: '87988887777',
        endereco: { rua: 'Av. Exemplo', numero: '25', bairro: 'Bairro Novo' }, itens: [{ nome: 'Dog Brabo', qtd: 1, preco: 22.9 }, { nome: 'Batata Clássica', qtd: 1, preco: 18.9 }],
        subtotal: 41.8, taxa_entrega: 5, total: 46.8, forma_pagamento: 'entrega', pagamento_detalhe: { entrega_tipo: 'dinheiro', precisa_troco: true, troco_para: 50, troco: 3.2 }, observacoes: 'Interfone quebrado' },
      { id: 'd3', numero: 10, criado_em: new Date(agora - 95 * 60e3).toISOString(), status: 'entregue', cliente_nome: 'Cliente de ontem', cliente_telefone: '87977776666',
        endereco: { rua: 'Rua Teste', numero: '8', bairro: 'Centro' }, itens: [{ nome: 'Brabo Duplo', qtd: 1, preco: 42.9 }], subtotal: 42.9, taxa_entrega: 5, total: 47.9, forma_pagamento: 'cartao', pagamento_detalhe: null }
    ];
    const espera = () => new Promise((ok) => setTimeout(ok, 150));
    // demonstração: um ano de pedidos inventados para a aba Caixa
    let historico = null;
    function historicoDemo() {
      if (historico) return historico;
      let semente = 42; const rnd = () => ((semente = (semente * 16807) % 2147483647) / 2147483647);
      const nomes = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elaine', 'Fábio', 'Gabi', 'Hugo'];
      const formas = [['pix', null], ['cartao', null], ['entrega', { entrega_tipo: 'dinheiro' }], ['entrega', { entrega_tipo: 'pix' }], ['entrega', { entrega_tipo: 'cartao' }]];
      historico = [];
      for (let i = 0; i < 900; i++) {
        const dias = Math.floor(rnd() * 365) + (i < 12 ? 0 : 0.2);
        const d = new Date(agora - dias * 864e5); d.setHours(17 + Math.floor(rnd() * 7), Math.floor(rnd() * 60));
        if (d.getTime() > agora - 2 * 3600e3) d.setTime(agora - (2 + rnd() * 5) * 3600e3);
        const sub = Math.round((20 + rnd() * 90) * 10) / 10; const [forma, det] = formas[Math.floor(rnd() * formas.length)];
        const r = rnd(); const status = r < 0.07 ? 'cancelado' : r < 0.09 ? 'pagamento_recusado' : 'entregue';
        historico.push({ id: 'h' + i, numero: 1000 + i, criado_em: d.toISOString(), status, cliente_nome: nomes[i % nomes.length], subtotal: sub, taxa_entrega: 5, total: sub + 5, forma_pagamento: forma, pagamento_detalhe: det });
      }
      return historico;
    }
    return {
      aoMudarSessao: () => {},
      sessao: async () => (logado ? { user: { email: 'demo' } } : null),
      entrar: async () => { await espera(); logado = true; },
      sair: async () => { logado = false; },
      recuperar: async () => { await espera(); },
      novaSenha: async () => {},
      ehAdmin: async () => true,
      categorias: async () => cats.map((c) => ({ ...c })).sort((a, b) => a.ordem - b.ordem),
      salvarCategoria: async (c, novo) => { await espera(); cats = novo ? [...cats, { ...c }] : cats.map((x) => (x.slug === c.slug ? { ...x, ...c } : x)); },
      excluirCategoria: async (slug) => { cats = cats.filter((c) => c.slug !== slug); },
      produtos: async () => prods.map((p) => ({ ...p })),
      salvarProduto: async (p) => { await espera(); if (p.id) prods = prods.map((x) => (x.id === p.id ? { ...x, ...p } : x)); else prods.push({ ...p, id: Date.now(), ordem: prods.length }); },
      disponivel: async (id, ativo) => { prods = prods.map((x) => (x.id === id ? { ...x, ativo } : x)); },
      adicionais: async () => adds.map((a) => ({ ...a })),
      salvarAdicional: async (a) => { await espera(); adds = a.id ? adds.map((x) => (x.id === a.id ? { ...x, ...a } : x)) : [...adds, { ...a, id: Date.now(), ativo: true }]; },
      excluirAdicional: async (id) => { adds = adds.filter((a) => a.id !== id); },
      excluirProduto: async (id) => { prods = prods.filter((x) => x.id !== id); },
      enviarFoto: async (arquivo) => { const b = await reduzirFoto(arquivo); return URL.createObjectURL(b); },
      pedidos: async () => peds.filter((p) => [...ABERTOS, ...FILAS.historico].includes(p.status)).map((p) => ({ ...p })),
      // demonstração: chega um pedido novo 12 segundos depois de entrar
      aoMudarPedidos: (fn, aoConectar) => {
        aoConectar(true);
        const t = setTimeout(() => {
          peds.unshift({ id: 'd' + Date.now(), numero: 13, criado_em: new Date().toISOString(), status: 'recebido', cliente_nome: 'Cliente de exemplo novo', cliente_telefone: '87999991111',
            endereco: { rua: 'Rua Nova', numero: '7', bairro: 'Centro', referencia: 'Casa de esquina' }, itens: [{ nome: 'Smash Big Triplo', qtd: 1, preco: 49.9, obs: 'cheddar' }, { nome: 'Batata Tradicional (200 g)', qtd: 1, preco: 16 }],
            subtotal: 65.9, taxa_entrega: 5, total: 70.9, forma_pagamento: 'entrega', pagamento_detalhe: { entrega_tipo: 'dinheiro', precisa_troco: true, troco_para: 100, troco: 29.1 }, observacoes: '' });
          fn();
        }, 12000);
        return () => clearTimeout(t);
      },
      statusPedido: async (id, status) => { peds = peds.map((p) => (p.id === id ? { ...p, status } : p)); },
      caixa: async (inicio, fim) => { await espera(); return [...peds, ...historicoDemo()].filter((p) => { const t = new Date(p.criado_em); return t >= inicio && t < fim; }).map((p) => ({ ...p })); },
      excluirPedidos: async (ids) => { await espera(); const ok_ = (p) => !ids.includes(p.id) || !podeExcluir(p); peds = peds.filter(ok_); historico = historicoDemo().filter(ok_); return ids; },
      config: async () => ({ ...cfg }),
      salvarConfig: async (c) => { await espera(); cfg = { ...cfg, ...c }; }
    };
  }

  // ---------- telas ----------
  function mostrar(tela) {
    ['#tela-login', '#tela-senha', '#painel-adm'].forEach((s) => { $(s).hidden = s !== tela; });
    $('#btn-sair').hidden = tela !== '#painel-adm';
    $('#aviso-demo').hidden = !DEMO;
  }

  async function entrarNoPainel() {
    try {
      if (!(await api.ehAdmin())) {
        await api.sair();
        mostrar('#tela-login');
        $('#login-erro').textContent = 'Este e-mail não tem acesso ao painel da loja.';
        return;
      }
    } catch (e) {
      mostrar('#tela-login'); $('#login-erro').textContent = erroLegivel(e); return;
    }
    mostrar('#painel-adm');
    abrirAba('pedidos');
    iniciarAtendimento();
  }

  // ---------- login ----------
  $('#form-login').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const email = $('#login-email').value.trim(), senha = $('#login-senha').value;
    const erro = $('#login-erro'); erro.textContent = '';
    if (!email || !senha) { erro.textContent = 'Preencha e-mail e senha.'; return; }
    const b = ev.submitter || $('#form-login button[type=submit]'); b.disabled = true; b.textContent = 'Entrando…';
    destravarSom(); pedirPermissaoNotificacao();   // o toque em "Entrar" libera som e notificação
    try { await api.entrar(email, senha); $('#login-senha').value = ''; await entrarNoPainel(); }
    catch (e) { erro.textContent = erroLegivel(e); }
    finally { b.disabled = false; b.textContent = 'Entrar'; }
  });

  $('#btn-esqueci').addEventListener('click', async () => {
    const email = $('#login-email').value.trim();
    const erro = $('#login-erro');
    if (!email) { erro.textContent = 'Digite seu e-mail acima e toque de novo em "Esqueci minha senha".'; $('#login-email').focus(); return; }
    try { await api.recuperar(email); erro.textContent = ''; avisar('Enviamos um link para seu e-mail. Abra-o neste celular.'); }
    catch (e) { erro.textContent = erroLegivel(e); }
  });

  $('#form-senha').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const s = $('#nova-senha').value;
    if (s.length < 8) { $('#senha-erro').textContent = 'A senha precisa ter pelo menos 8 caracteres.'; return; }
    try { await api.novaSenha(s); $('#nova-senha').value = ''; avisar('Senha alterada!'); await entrarNoPainel(); }
    catch (e) { $('#senha-erro').textContent = erroLegivel(e); }
  });

  $('#btn-sair').addEventListener('click', async () => { pararAtendimento(); await api.sair(); mostrar('#tela-login'); });

  // ---------- abas ----------
  function abrirAba(nome) {
    ['pedidos', 'cardapio', 'caixa', 'loja'].forEach((n) => {
      const ativo = n === nome;
      $(`#aba-${n}`).setAttribute('aria-selected', String(ativo));
      $(`#sec-${n}`).hidden = !ativo;
    });
    if (nome === 'pedidos') carregarPedidos();
    if (nome === 'cardapio') carregarProdutos();
    if (nome === 'loja') { carregarLoja(); marcarSomEscolhido(); }
    if (nome === 'caixa') carregarCaixa();
  }
  ['pedidos', 'cardapio', 'caixa', 'loja'].forEach((n) => $(`#aba-${n}`).addEventListener('click', () => abrirAba(n)));
  $('.adm-abas').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const abas = [...document.querySelectorAll('.adm-abas [role=tab]')];
    const i = abas.indexOf(document.activeElement); if (i < 0) return;
    const prox = abas[(i + (e.key === 'ArrowRight' ? 1 : abas.length - 1)) % abas.length];
    prox.focus(); prox.click();
  });

  // ---------- PEDIDOS ----------
  let filtro = 'novos';
  let pedidosCache = [];
  const abertosDetalhe = new Set();

  document.querySelectorAll('[data-filtro]').forEach((b) => b.addEventListener('click', () => escolherFila(b.dataset.filtro)));
  function escolherFila(nome) {
    filtro = nome;
    document.querySelectorAll('[data-filtro]').forEach((x) => { const at = x.dataset.filtro === nome; x.classList.toggle('ativo', at); x.setAttribute('aria-pressed', String(at)); });
    renderPedidos();
  }

  async function carregarPedidos() {
    try { pedidosCache = await api.pedidos(); renderPedidos(); verificarNovos(); }
    catch (e) { $('#lista-pedidos').innerHTML = `<p class="vazio">${esc(erroLegivel(e))}</p>`; }
  }

  // ---------- ATENDIMENTO: aviso de pedido novo ----------
  const vistos = new Set();     // pedidos novos que já tocaram o alarme
  let primeiraCarga = true;
  let pararTempoReal = null, timerAtualizar = null, timerSom = null, timerTitulo = null, wakeLock = null;
  let somLigado = true;
  try { somLigado = localStorage.getItem('bb_som') !== '0'; } catch { /* ok */ }
  let audio = null;

  function destravarSom() {
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch { /* sem áudio */ }
    $('#ativar-som').hidden = true;
  }
  // ---------- sons do aviso (escolha salva neste aparelho) ----------
  const ler = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
  let somEscolhido = ler('bb_som_tipo', 'campainha');
  let bufferMeuSom = null;

  function nota(t, freq, dur, { tipo = 'sine', volume = 0.5, ataque = 0.01 } = {}) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = tipo; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(volume, t + ataque); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  const SONS = {
    // ding-dong duplo, alegre
    campainha: (t) => { [[880, 0], [1320, 0.18], [880, 0.5], [1320, 0.68]].forEach(([f, d]) => nota(t + d, f, 0.3, { tipo: 'triangle' })); return 1.0; },
    // sino de balcão: duas batidas com eco longo
    sino: (t) => { [0, 0.9].forEach((d) => { nota(t + d, 1046.5, 1.6, { volume: 0.45 }); nota(t + d, 2093, 1.1, { volume: 0.18 }); nota(t + d, 3136, 0.7, { volume: 0.08 }); }); return 2.5; },
    // alarme forte, para cozinha barulhenta
    alarme: (t) => { for (let i = 0; i < 8; i++) nota(t + i * 0.16, i % 2 ? 740 : 988, 0.13, { tipo: 'square', volume: 0.22, ataque: 0.005 }); return 1.3; }
  };

  async function prepararMeuSom() {
    if (bufferMeuSom || !audio) return bufferMeuSom;
    const dados = ler('bb_som_arquivo', '');
    if (!dados) return null;
    try { bufferMeuSom = await audio.decodeAudioData(await (await fetch(dados)).arrayBuffer()); } catch { bufferMeuSom = null; }
    return bufferMeuSom;
  }
  // toca o som escolhido e devolve quantos segundos ele dura (0 se não tocou)
  function tocarAlarme(tipo = somEscolhido) {
    if (!audio || audio.state !== 'running') return 0;
    const t = audio.currentTime + 0.02;
    if (tipo === 'meu') {
      if (!bufferMeuSom) { prepararMeuSom().then((b) => { if (b) tocarAlarme('meu'); }); return 1; }
      const fonte = audio.createBufferSource(); const g = audio.createGain(); g.gain.value = 1;
      fonte.buffer = bufferMeuSom; fonte.connect(g).connect(audio.destination); fonte.start(t, 0, Math.min(bufferMeuSom.duration, 15));
      return Math.min(bufferMeuSom.duration, 15);
    }
    return (SONS[tipo] || SONS.campainha)(t);
  }
  function tocarCampainha() { if (somLigado) tocarAlarme(); }

  function pedirPermissaoNotificacao() {
    try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch { /* ok */ }
  }

  function verificarNovos() {
    const novos = pedidosCache.filter((p) => FILAS.novos.includes(p.status) && !vistos.has(p.id));
    novos.forEach((p) => vistos.add(p.id));
    contarFilas();
    if (primeiraCarga) { primeiraCarga = false; if (novos.length) mostrarAlerta(novos, false); return; }
    if (novos.length) mostrarAlerta(novos, true);
  }

  function mostrarAlerta(novos, comSom) {
    const ultimo = novos[0];
    const pagamento = ultimo.status === 'pago' ? 'PAGO' : 'pagar na entrega';
    $('#alerta-texto').textContent = novos.length > 1
      ? `${novos.length} pedidos novos chegaram!`
      : `Pedido #${ultimo.numero} · ${brl(ultimo.total)} · ${pagamento}`;
    $('#alerta-pedido').hidden = false;
    if (!comSom) return;
    if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
    try {
      if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
        new Notification(`Novo pedido #${ultimo.numero} — BrabusBurg`, { body: `${ultimo.cliente_nome} · ${brl(ultimo.total)} · ${pagamento}`, icon: 'img/icone.png', tag: 'pedido-' + ultimo.id, requireInteraction: true });
      }
    } catch { /* ok */ }
    // repete o som (com uma pausa entre uma vez e outra) até ela tocar em "Ver pedido" — no máximo 2 minutos
    clearInterval(timerSom);
    const inicio = Date.now(); let proximo = 0;
    timerSom = setInterval(() => {
      if (Date.now() - inicio > 120000) return clearInterval(timerSom);
      if (Date.now() < proximo) return;
      const dura = somLigado ? tocarAlarme() : 0;
      proximo = Date.now() + (Math.max(dura, 0.5) + 1.5) * 1000;
    }, 300);
    clearInterval(timerTitulo); let pisca = false;
    timerTitulo = setInterval(() => { document.title = (pisca = !pisca) ? '🔔 NOVO PEDIDO!' : 'Painel da loja — BrabusBurg'; }, 1000);
  }
  function fecharAlerta() {
    $('#alerta-pedido').hidden = true;
    clearInterval(timerSom); clearInterval(timerTitulo); document.title = 'Painel da loja — BrabusBurg';
  }
  $('#alerta-ver').addEventListener('click', () => { destravarSom(); fecharAlerta(); abrirAba('pedidos'); escolherFila('novos'); window.scrollTo(0, 0); });

  function contarFilas() {
    Object.entries(FILAS).forEach(([fila, sts]) => {
      const n = pedidosCache.filter((p) => sts.includes(p.status)).length;
      const el = document.querySelector(`[data-conta="${fila}"]`);
      if (el) { el.textContent = fila === 'historico' ? '' : n; el.hidden = fila === 'historico' || !n; }
    });
  }

  function marcarConexao(aoVivo) {
    $('#ao-vivo').classList.toggle('on', aoVivo);
    $('#ao-vivo-texto').textContent = aoVivo ? 'Recebendo pedidos ao vivo' : 'Atualizando a cada 15 segundos';
  }
  function atualizarBotaoSom() {
    $('#btn-som').setAttribute('aria-pressed', String(somLigado));
    $('#btn-som-texto').textContent = somLigado ? 'Som ligado' : 'Som desligado';
  }
  $('#btn-som').addEventListener('click', () => {
    somLigado = !somLigado; try { localStorage.setItem('bb_som', somLigado ? '1' : '0'); } catch { /* ok */ }
    atualizarBotaoSom(); destravarSom(); if (somLigado) tocarCampainha();
  });
  $('#ativar-som').addEventListener('click', () => { destravarSom(); pedirPermissaoNotificacao(); tocarCampainha(); });

  // ---------- escolher o som (aba Loja) ----------
  function marcarSomEscolhido() {
    document.querySelectorAll('input[name="som"]').forEach((r) => { r.checked = r.value === somEscolhido; r.closest('.opcao').classList.toggle('marcada', r.checked); });
    const nome = ler('bb_som_arquivo_nome', '');
    $('#som-arquivo-nome').textContent = nome ? `Arquivo: ${nome}` : 'Nenhum arquivo escolhido ainda.';
  }
  function escolherSom(tipo) {
    somEscolhido = tipo; gravar('bb_som_tipo', tipo); marcarSomEscolhido();
    destravarSom(); tocarAlarme(tipo);
    avisar('Som do aviso escolhido!');
  }
  document.querySelectorAll('input[name="som"]').forEach((r) => r.addEventListener('change', () => {
    if (r.value === 'meu' && !ler('bb_som_arquivo', '')) { marcarSomEscolhido(); $('#som-arquivo').click(); return; }
    escolherSom(r.value);
  }));
  document.querySelectorAll('[data-ouvir]').forEach((b) => b.addEventListener('click', async () => {
    destravarSom();
    if (b.dataset.ouvir === 'meu') { if (!(await prepararMeuSom())) { $('#som-erro').textContent = 'Escolha um arquivo de áudio primeiro.'; return; } }
    tocarAlarme(b.dataset.ouvir);
  }));
  $('#som-arquivo').addEventListener('change', async (ev) => {
    const f = ev.target.files?.[0]; ev.target.value = '';
    const erro = $('#som-erro'); erro.textContent = '';
    if (!f) return;
    if (!/^audio\//.test(f.type) && !/\.(mp3|m4a|aac|wav|ogg|oga|opus)$/i.test(f.name)) { erro.textContent = 'Escolha um arquivo de áudio (MP3, M4A, WAV ou OGG).'; return; }
    if (f.size > 1.5 * 1024 * 1024) { erro.textContent = 'Arquivo grande demais. Use um som curto, de até 1,5 MB (uns 15 segundos).'; return; }
    const dados = await new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = falha; r.readAsDataURL(f); });
    destravarSom();
    try { bufferMeuSom = await audio.decodeAudioData(await (await fetch(dados)).arrayBuffer()); }
    catch { erro.textContent = 'Não consegui tocar esse arquivo. Tente um MP3.'; return; }
    if (!gravar('bb_som_arquivo', dados)) { bufferMeuSom = null; erro.textContent = 'Não deu para guardar o arquivo neste aparelho. Tente um som menor.'; return; }
    gravar('bb_som_arquivo_nome', f.name);
    escolherSom('meu');
  });

  async function manterTelaLigada() {
    try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch { /* ok */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && timerAtualizar) { manterTelaLigada(); carregarPedidos(); } });

  function iniciarAtendimento() {
    pararAtendimento();
    primeiraCarga = true; vistos.clear();
    atualizarBotaoSom();
    $('#ativar-som').hidden = !!(audio && audio.state === 'running');
    let espera;
    pararTempoReal = api.aoMudarPedidos(() => { clearTimeout(espera); espera = setTimeout(() => { carregarPedidos(); if (!$('#sec-caixa').hidden) carregarCaixa(true); }, 400); }, marcarConexao);
    timerAtualizar = setInterval(carregarPedidos, 15000);   // reserva, caso o tempo real caia
    manterTelaLigada();
    carregarPedidos();
  }
  function pararAtendimento() {
    if (pararTempoReal) { try { pararTempoReal(); } catch { /* ok */ } pararTempoReal = null; }
    clearInterval(timerAtualizar); timerAtualizar = null; fecharAlerta();
    try { wakeLock?.release(); } catch { /* ok */ } wakeLock = null;
  }

  function textoPagamento(p) {
    if (p.forma_pagamento !== 'entrega') return `Pago online · ${{ pix: 'Pix', cartao: 'Cartão', mercadopago: 'Mercado Pago' }[p.forma_pagamento] || ''}`;
    const d = p.pagamento_detalhe || {};
    const tipo = { dinheiro: 'Dinheiro', cartao: 'Maquininha', pix: 'Pix' }[d.entrega_tipo] || '';
    if (d.entrega_tipo === 'dinheiro' && d.precisa_troco) return `Na entrega · Dinheiro · troco p/ ${brl(d.troco_para)} (levar ${brl(d.troco)})`;
    if (d.entrega_tipo === 'dinheiro') return 'Na entrega · Dinheiro · sem troco';
    return `Na entrega · ${tipo}`;
  }

  function mensagemCliente(p) {
    const nome = String(p.cliente_nome || '').split(' ')[0];
    const m = {
      em_preparo: `Oi, ${nome}! Seu pedido #${p.numero} da BrabusBurg já está em preparo.`,
      saiu_para_entrega: `Oi, ${nome}! Seu pedido #${p.numero} da BrabusBurg saiu para entrega e já já chega aí!`,
      entregue: `Obrigado por pedir na BrabusBurg, ${nome}! Bom apetite!`
    }[p.status] || `Oi, ${nome}! Aqui é da BrabusBurg, sobre o seu pedido #${p.numero}.`;
    return `https://wa.me/${zap(p.cliente_telefone)}?text=${encodeURIComponent(m)}`;
  }

  function renderPedidos() {
    const lista = pedidosCache.filter((p) => FILAS[filtro].includes(p.status));
    if (filtro !== 'historico') lista.reverse();   // quem pediu antes aparece primeiro
    contarFilas();
    if (!lista.length) {
      $('#lista-pedidos').innerHTML = `<p class="vazio">${{ novos: 'Nenhum pedido novo. Quando chegar, você ouve o aviso.', preparo: 'Nenhum pedido em preparo.', entrega: 'Nenhum pedido a caminho.', historico: 'Nenhum pedido finalizado ainda.' }[filtro]}</p>`;
      return;
    }
    $('#lista-pedidos').innerHTML = lista.map((p) => {
      const st = STATUS[p.status] || { nome: p.status, tom: 'espera' };
      const e = p.endereco || {};
      const end = [`${e.rua}, ${e.numero}`, e.complemento, e.bairro].filter(Boolean).join(' · ');
      const mapa = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${e.rua}, ${e.numero} - ${e.bairro} ${e.cep || ''}`)}`;
      const aberto = abertosDetalhe.has(p.id);
      return `
      <article class="ped ped-${st.tom}">
        <header class="ped-topo">
          <strong class="ped-num">#${esc(p.numero)}</strong>
          <span class="ped-hora">${esc(hora(p.criado_em))}</span>
          <span class="ped-status">${esc(st.nome)}</span>
        </header>
        <p class="ped-cliente">${esc(p.cliente_nome)} · <a href="${mensagemCliente(p)}" target="_blank" rel="noopener">${esc(tel(p.cliente_telefone))}</a></p>
        <ul class="ped-itens">${(p.itens || []).map((i) => `<li>${esc(i.qtd)}× ${esc(i.nome)}${i.adicionais?.length ? ` <strong class="ped-ad">+ ${esc(i.adicionais.map((a) => a.nome).join(', '))}</strong>` : ''}${i.obs ? ` <em>(${esc(i.obs)})</em>` : ''}</li>`).join('')}</ul>
        <p class="ped-total"><strong>${brl(p.total)}</strong> · ${esc(textoPagamento(p))}</p>
        ${p.status === 'pago' ? '<p class="ped-pago">Pagamento confirmado pelo Mercado Pago</p>' : ''}
        <button type="button" class="link" data-detalhe="${esc(p.id)}" aria-expanded="${aberto}">${aberto ? 'Esconder endereço' : 'Ver endereço'}</button>
        ${aberto ? `<div class="ped-detalhe">
          <p>${esc(end)}${e.cep ? ` · CEP ${esc(e.cep)}` : ''}</p>
          ${e.referencia ? `<p>Ref.: ${esc(e.referencia)}</p>` : ''}
          ${p.observacoes ? `<p>Obs.: ${esc(p.observacoes)}</p>` : ''}
          <p><a href="${mapa}" target="_blank" rel="noopener">Abrir no mapa</a></p>
        </div>` : ''}
        <div class="ped-acoes">
          ${st.proximo ? `<button type="button" class="btn-principal" data-status="${esc(p.id)}" data-novo="${st.proximo[0]}">${esc(st.proximo[1])}</button>` : ''}
          ${['em_preparo', 'saiu_para_entrega', 'entregue'].includes(p.status) ? `<a class="btn-zap" href="${mensagemCliente(p)}" target="_blank" rel="noopener">Avisar cliente no WhatsApp</a>` : ''}
          ${ABERTOS.includes(p.status) ? `<button type="button" class="btn-perigo-mini" data-status="${esc(p.id)}" data-novo="cancelado">Cancelar pedido</button>` : ''}
        </div>
      </article>`;
    }).join('');
  }

  const confirmando = new Map();
  $('#lista-pedidos').addEventListener('click', async (ev) => {
    const det = ev.target.closest('[data-detalhe]');
    if (det) { const id = det.dataset.detalhe; abertosDetalhe.has(id) ? abertosDetalhe.delete(id) : abertosDetalhe.add(id); renderPedidos(); return; }
    const b = ev.target.closest('[data-status]');
    if (!b) return;
    const { status: id, novo } = b.dataset;
    if (novo === 'cancelado' && confirmando.get(id) !== true) {
      confirmando.set(id, true); b.textContent = 'Toque de novo para cancelar';
      setTimeout(() => { confirmando.delete(id); if (b.isConnected) b.textContent = 'Cancelar pedido'; }, 4000);
      return;
    }
    confirmando.delete(id);
    b.disabled = true;
    try {
      await api.statusPedido(id, novo); avisar(`Pedido: ${STATUS[novo].nome}`);
      fecharAlerta();
      await carregarPedidos();
      const fila = Object.keys(FILAS).find((f) => FILAS[f].includes(novo));
      if (fila && fila !== 'historico' && fila !== filtro && !pedidosCache.some((p) => FILAS[filtro].includes(p.status))) escolherFila(fila);
    }
    catch (e) { avisar(erroLegivel(e), true); b.disabled = false; }
  });

  // ---------- CARDÁPIO ----------
  let produtosCache = [];
  async function carregarProdutos() {
    try { [produtosCache, categorias] = await Promise.all([api.produtos(), api.categorias()]); renderProdutos(); }
    catch (e) { $('#lista-produtos').innerHTML = `<p class="vazio">${esc(erroLegivel(e))}</p>`; }
  }
  function renderProdutos() {
    $('#lista-produtos').innerHTML = categorias.map((c) => {
      const itens = produtosCache.filter((p) => p.categoria === c.slug);
      return `<h2 class="adm-cat">${esc(c.nome)} <small>${itens.length}${c.ativo ? '' : ' · escondida'}</small></h2>
        <ul class="adm-prods">${itens.map((p) => `
          <li class="adm-prod${p.ativo ? '' : ' esgotado'}">
            <button type="button" class="adm-prod-abrir" data-editar="${p.id}" aria-label="Editar ${esc(p.nome)}">
              <span class="adm-prod-foto">${p.imagem_url ? `<img src="${esc(p.imagem_url)}" alt="">` : ''}</span>
              <span class="adm-prod-info"><strong>${esc(p.nome)}</strong><span>${brl(p.preco)}${p.ativo ? '' : ' · esgotado'}</span>${p.itens_combo?.length ? `<span class="adm-prod-combo">${esc(descreverCombo(p.itens_combo))}</span>` : ''}</span>
            </button>
            <label class="chave mini" title="Disponível">
              <input type="checkbox" data-ativo="${p.id}"${p.ativo ? ' checked' : ''} aria-label="${esc(p.nome)} disponível">
              <span class="chave-trilho" aria-hidden="true"></span>
            </label>
          </li>`).join('') || '<li class="vazio-mini">Nenhum produto nesta categoria.</li>'}</ul>`;
    }).join('');
  }
  $('#lista-produtos').addEventListener('change', async (ev) => {
    const c = ev.target.closest('[data-ativo]'); if (!c) return;
    const id = Number(c.dataset.ativo) || c.dataset.ativo;
    try { await api.disponivel(id, c.checked); avisar(c.checked ? 'Voltou para o cardápio' : 'Marcado como esgotado'); await carregarProdutos(); }
    catch (e) { c.checked = !c.checked; avisar(erroLegivel(e), true); }
  });
  $('#lista-produtos').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-editar]'); if (!b) return;
    abrirProduto(produtosCache.find((p) => String(p.id) === b.dataset.editar));
  });
  $('#btn-novo').addEventListener('click', () => abrirProduto(null));

  // ---------- editar produto ----------
  let editando = null;
  let fotoNova = null;
  let excluirArmado = false;
  let combo = [];   // [{ id, qtd }]
  function descreverCombo(lista) {
    return (lista || []).map((i) => `${i.qtd}x ${produtosCache.find((p) => String(p.id) === String(i.id))?.nome || 'item removido'}`).join(' + ');
  }
  const ehBebidaAdm = (slug) => slug === 'bebidas' || /bebida/i.test(categorias.find((c) => c.slug === slug)?.nome || '');
  function mostrarChaveAdicionais() {
    const bebida = ehBebidaAdm($('#prod-cat').value);
    $('#linha-aceita-ad').hidden = bebida;
    $('#linha-ad-gratis').hidden = bebida || !$('#prod-aceita-ad').checked;
  }
  $('#prod-cat').addEventListener('change', mostrarChaveAdicionais);
  $('#prod-aceita-ad').addEventListener('change', mostrarChaveAdicionais);

  function renderCombo() {
    if (/combo/.test($('#prod-erro').textContent)) $('#prod-erro').textContent = '';
    const visivel = ehCombo($('#prod-cat').value);
    $('#combo-editor').hidden = !visivel;
    if (!visivel) return;
    $('#combo-itens').innerHTML = combo.map((i, n) => {
      const p = produtosCache.find((x) => String(x.id) === String(i.id));
      return `<li>
        <span class="combo-nome">${esc(p?.nome || 'Item removido')}${p && !p.ativo ? ' <em>(esgotado)</em>' : ''}</span>
        <div class="stepper horizontal" role="group" aria-label="Quantidade de ${esc(p?.nome || 'item')}">
          <button type="button" data-combo-menos="${n}" aria-label="Tirar um">−</button><span>${i.qtd}</span><button type="button" data-combo-mais="${n}" aria-label="Pôr mais um">+</button>
        </div>
      </li>`;
    }).join('') || '<li class="vazio-mini">Nenhum item ainda. Adicione pelo menos 2.</li>';
    const usados = new Set(combo.map((i) => String(i.id)));
    $('#combo-add').innerHTML = '<option value="">Escolha um produto…</option>' + categorias.filter((c) => !c.eh_combo).map((c) => {
      const ops = produtosCache.filter((p) => p.categoria === c.slug && !usados.has(String(p.id)));
      return ops.length ? `<optgroup label="${esc(c.nome)}">${ops.map((p) => `<option value="${p.id}">${esc(p.nome)} — ${brl(p.preco)}</option>`).join('')}</optgroup>` : '';
    }).join('');
    const separado = combo.reduce((s, i) => s + (Number(produtosCache.find((x) => String(x.id) === String(i.id))?.preco) || 0) * i.qtd, 0);
    const preco = numero($('#prod-preco').value);
    $('#combo-resumo').innerHTML = combo.length
      ? `Separado sairia <strong>${brl(separado)}</strong>${preco > 0 && separado > preco ? ` · o cliente economiza <strong>${brl(separado - preco)}</strong>` : ''}`
      : '';
  }
  $('#prod-cat').addEventListener('change', renderCombo);
  $('#prod-preco').addEventListener('input', () => { if (!$('#combo-editor').hidden) renderCombo(); });
  $('#combo-add').addEventListener('change', (e) => {
    if (!e.target.value) return;
    combo.push({ id: Number(e.target.value) || e.target.value, qtd: 1 }); renderCombo(); $('#combo-add').focus();
  });
  $('#combo-itens').addEventListener('click', (e) => {
    const mais = e.target.closest('[data-combo-mais]'), menos = e.target.closest('[data-combo-menos]');
    if (mais) { const i = combo[+mais.dataset.comboMais]; i.qtd = Math.min(10, i.qtd + 1); }
    if (menos) { const n = +menos.dataset.comboMenos; combo[n].qtd -= 1; if (combo[n].qtd < 1) combo.splice(n, 1); }
    if (mais || menos) renderCombo();
  });

  function abrirProduto(p) {
    const primeira = categorias.find((c) => !c.eh_combo)?.slug || categorias[0]?.slug;
    editando = p ? { ...p } : { categoria: primeira, ativo: true, imagem_url: null };
    combo = (editando.itens_combo || []).map((i) => ({ id: i.id, qtd: Number(i.qtd) || 1 }));
    $('#prod-cat').innerHTML = categorias.map((c) => `<option value="${esc(c.slug)}">${esc(c.nome)}</option>`).join('');
    fotoNova = null; excluirArmado = false;
    $('#modal-titulo').textContent = p ? 'Editar produto' : 'Novo produto';
    $('#prod-nome').value = editando.nome || '';
    $('#prod-desc').value = editando.descricao || '';
    $('#prod-preco').value = p ? decimal(editando.preco) : '';
    $('#prod-cat').value = editando.categoria;
    $('#prod-ativo').checked = editando.ativo !== false;
    $('#prod-erro').textContent = '';
    $('#btn-excluir').hidden = !p;
    $('#btn-excluir').textContent = 'Excluir produto';
    $('#prod-foto').value = '';
    previaFoto(editando.imagem_url);
    $('#prod-aceita-ad').checked = p ? !!editando.aceita_adicionais : !ehBebidaAdm(editando.categoria);
    $('#prod-ad-gratis').value = p && Number(editando.adicionais_gratis) > 0 ? String(editando.adicionais_gratis) : '';
    mostrarChaveAdicionais();
    renderCombo();
    $('#modal-produto').hidden = false;
    document.body.classList.add('travado');
    setTimeout(() => $('#prod-nome').focus(), 50);
  }
  function fecharProduto() { $('#modal-produto').hidden = true; document.body.classList.remove('travado'); }
  function previaFoto(url) {
    $('#foto-previa').innerHTML = url ? `<img src="${esc(url)}" alt="Foto do produto">` : '<span>Sem foto</span>';
    $('#foto-rotulo').textContent = url ? 'Trocar foto' : 'Escolher foto';
  }
  document.querySelectorAll('#modal-produto [data-fechar]').forEach((b) => b.addEventListener('click', fecharProduto));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal-produto').hidden) fecharProduto(); });

  $('#prod-foto').addEventListener('change', (ev) => {
    const f = ev.target.files?.[0]; if (!f) return;
    if (!f.type.startsWith('image/')) { $('#prod-erro').textContent = 'Escolha uma imagem.'; return; }
    fotoNova = f; previaFoto(URL.createObjectURL(f));
  });

  $('#form-produto').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const erro = $('#prod-erro'); erro.textContent = '';
    const nome = $('#prod-nome').value.trim();
    const preco = numero($('#prod-preco').value);
    if (nome.length < 2) { erro.textContent = 'Dê um nome ao produto.'; $('#prod-nome').focus(); return; }
    if (!(preco >= 0) || !isFinite(preco)) { erro.textContent = 'Informe o preço. Ex.: 29,90'; $('#prod-preco').focus(); return; }
    const eCombo = ehCombo($('#prod-cat').value);
    if (eCombo && combo.reduce((s, i) => s + i.qtd, 0) < 2) { erro.textContent = 'Um combo precisa ter pelo menos 2 itens.'; $('#combo-add').focus(); return; }
    const gratis = Math.min(10, Math.max(0, parseInt($('#prod-ad-gratis').value, 10) || 0));
    const b = $('#btn-salvar-prod'); b.disabled = true; b.textContent = fotoNova ? 'Enviando foto…' : 'Salvando…';
    try {
      let imagem_url = editando.imagem_url || null;
      if (fotoNova) imagem_url = await api.enviarFoto(fotoNova);
      await api.salvarProduto({
        id: editando.id, nome, preco: Math.round(preco * 100) / 100,
        descricao: $('#prod-desc').value.trim() || null, categoria: $('#prod-cat').value,
        ativo: $('#prod-ativo').checked, imagem_url,
        itens_combo: eCombo ? combo.map((i) => ({ id: Number(i.id) || i.id, qtd: i.qtd })) : null,
        aceita_adicionais: ehBebidaAdm($('#prod-cat').value) ? false : $('#prod-aceita-ad').checked,
        // só envia o campo quando o banco já tem a coluna (ou quando a dona preencheu), para não quebrar quem não rodou o SQL
        ...((gratis > 0 || produtosCache.some((x) => 'adicionais_gratis' in x)) ? { adicionais_gratis: ehBebidaAdm($('#prod-cat').value) || !$('#prod-aceita-ad').checked ? 0 : gratis } : {})
      });
      fecharProduto(); avisar('Produto salvo!'); await carregarProdutos();
    } catch (e) { erro.textContent = erroLegivel(e); }
    finally { b.disabled = false; b.textContent = 'Salvar'; }
  });

  $('#btn-excluir').addEventListener('click', async () => {
    const b = $('#btn-excluir');
    if (!excluirArmado) {
      excluirArmado = true; b.textContent = 'Toque de novo para excluir de vez';
      setTimeout(() => { excluirArmado = false; if (b.isConnected) b.textContent = 'Excluir produto'; }, 4000);
      return;
    }
    const emCombos = produtosCache.filter((p) => (p.itens_combo || []).some((i) => String(i.id) === String(editando.id)));
    if (emCombos.length) { $('#prod-erro').textContent = `Este produto faz parte de: ${emCombos.map((p) => p.nome).join(', ')}. Tire ele desses combos antes de excluir (ou só desligue "Disponível").`; return; }
    try { await api.excluirProduto(editando.id); fecharProduto(); avisar('Produto excluído'); await carregarProdutos(); }
    catch (e) { $('#prod-erro').textContent = erroLegivel(e); }
  });

  // ---------- CATEGORIAS ----------
  let catEditando = null;
  function abrirCategorias() {
    limparFormCategoria();
    renderCategorias();
    $('#modal-categorias').hidden = false; document.body.classList.add('travado');
    setTimeout(() => $('#cat-titulo').focus(), 50);
  }
  function fecharCategorias() { $('#modal-categorias').hidden = true; document.body.classList.remove('travado'); carregarProdutos(); }
  function limparFormCategoria() {
    catEditando = null;
    $('#cat-nome').value = ''; $('#cat-sub').value = ''; $('#cat-combo').checked = false; $('#cat-erro').textContent = '';
    $('#cat-form-titulo').textContent = 'Nova categoria'; $('#cat-salvar').textContent = 'Adicionar categoria'; $('#cat-cancelar').hidden = true;
  }
  function renderCategorias() {
    $('#lista-categorias').innerHTML = categorias.map((c, i) => {
      const qtd = produtosCache.filter((p) => p.categoria === c.slug).length;
      return `<li class="adm-catrow${c.ativo ? '' : ' escondida'}">
        <div class="adm-catrow-info"><strong>${esc(c.nome)}</strong><span>${qtd} produto${qtd === 1 ? '' : 's'}${c.eh_combo ? ' · combos' : ''}${c.ativo ? '' : ' · escondida'}</span></div>
        <div class="adm-catrow-acoes">
          <button type="button" class="icone-btn" data-cat-subir="${i}" aria-label="Subir ${esc(c.nome)}"${i === 0 ? ' disabled' : ''}>↑</button>
          <button type="button" class="icone-btn" data-cat-descer="${i}" aria-label="Descer ${esc(c.nome)}"${i === categorias.length - 1 ? ' disabled' : ''}>↓</button>
          <button type="button" class="link" data-cat-editar="${i}">Editar</button>
          <button type="button" class="link" data-cat-ver="${i}">${c.ativo ? 'Esconder' : 'Mostrar'}</button>
          ${qtd ? '' : `<button type="button" class="link perigo" data-cat-excluir="${i}">Excluir</button>`}
        </div>
      </li>`;
    }).join('');
  }
  $('#btn-categorias').addEventListener('click', abrirCategorias);
  document.querySelectorAll('[data-fechar-cat]').forEach((b) => b.addEventListener('click', fecharCategorias));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal-categorias').hidden) fecharCategorias(); });
  $('#cat-cancelar').addEventListener('click', limparFormCategoria);

  $('#form-categoria').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const nome = $('#cat-nome').value.trim();
    if (nome.length < 2) { $('#cat-erro').textContent = 'Dê um nome para a categoria.'; $('#cat-nome').focus(); return; }
    const dados = { nome, subtitulo: $('#cat-sub').value.trim(), eh_combo: $('#cat-combo').checked };
    try {
      if (catEditando) await api.salvarCategoria({ ...catEditando, ...dados }, false);
      else await api.salvarCategoria({ ...dados, slug: criarSlug(nome), ordem: (categorias.at(-1)?.ordem || 0) + 1, ativo: true }, true);
      avisar(catEditando ? 'Categoria atualizada!' : 'Categoria criada!');
      categorias = await api.categorias(); limparFormCategoria(); renderCategorias();
    } catch (e) { $('#cat-erro').textContent = erroLegivel(e); }
  });

  let catExcluirArmado = null;
  $('#lista-categorias').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    const d = b.dataset;
    try {
      if (d.catSubir || d.catDescer) {
        const i = Number(d.catSubir ?? d.catDescer), j = d.catSubir ? i - 1 : i + 1;
        const lista = categorias.slice(); [lista[i], lista[j]] = [lista[j], lista[i]];
        await Promise.all(lista.map((c, n) => (c.ordem === n + 1 ? null : api.salvarCategoria({ ...c, ordem: n + 1 }, false))));
      } else if (d.catEditar) {
        catEditando = categorias[+d.catEditar];
        $('#cat-nome').value = catEditando.nome; $('#cat-sub').value = catEditando.subtitulo || ''; $('#cat-combo').checked = !!catEditando.eh_combo;
        $('#cat-form-titulo').textContent = `Editar "${catEditando.nome}"`; $('#cat-salvar').textContent = 'Salvar alterações'; $('#cat-cancelar').hidden = false;
        $('#cat-nome').focus(); return;
      } else if (d.catVer) {
        const c = categorias[+d.catVer]; await api.salvarCategoria({ ...c, ativo: !c.ativo }, false);
        avisar(c.ativo ? 'Categoria escondida do cardápio' : 'Categoria de volta no cardápio');
      } else if (d.catExcluir) {
        const c = categorias[+d.catExcluir];
        if (catExcluirArmado !== c.slug) { catExcluirArmado = c.slug; b.textContent = 'Toque de novo'; setTimeout(() => { catExcluirArmado = null; if (b.isConnected) b.textContent = 'Excluir'; }, 4000); return; }
        await api.excluirCategoria(c.slug); avisar('Categoria excluída');
      } else return;
      categorias = await api.categorias(); renderCategorias();
    } catch (e) { avisar(erroLegivel(e), true); }
  });

  // ---------- ADICIONAIS ----------
  let adicionaisCache = [], adEditando = null, adExcluirArmado = null;
  async function abrirAdicionaisAdm() {
    limparFormAdicional();
    try { adicionaisCache = await api.adicionais(); } catch (e) { avisar(erroLegivel(e), true); return; }
    renderAdicionaisAdm();
    $('#modal-adicionais').hidden = false; document.body.classList.add('travado');
    setTimeout(() => $('#adic-titulo').focus(), 50);
  }
  function fecharAdicionaisAdm() { $('#modal-adicionais').hidden = true; document.body.classList.remove('travado'); }
  function limparFormAdicional() {
    adEditando = null; $('#adic-nome').value = ''; $('#adic-preco').value = ''; $('#adic-erro').textContent = '';
    $('#adic-form-titulo').textContent = 'Novo adicional'; $('#adic-salvar').textContent = 'Adicionar'; $('#adic-cancelar').hidden = true;
  }
  function renderAdicionaisAdm() {
    $('#lista-adicionais').innerHTML = adicionaisCache.map((a, i) => `
      <li class="adm-catrow${a.ativo ? '' : ' escondida'}">
        <div class="adm-catrow-info"><strong>${esc(a.nome)} · <span class="adic-preco">+ ${brl(a.preco)}</span></strong><span>${a.ativo ? 'Disponível' : 'Desligado (não aparece para o cliente)'}</span></div>
        <div class="adm-catrow-acoes">
          <button type="button" class="link" data-adic-editar="${i}">Editar</button>
          <button type="button" class="link" data-adic-ver="${i}">${a.ativo ? 'Desligar' : 'Ligar'}</button>
          <button type="button" class="link perigo" data-adic-excluir="${i}">Excluir</button>
        </div>
      </li>`).join('') || '<li class="vazio-mini">Nenhum adicional ainda. Cadastre o primeiro acima.</li>';
  }
  $('#btn-adicionais').addEventListener('click', abrirAdicionaisAdm);
  document.querySelectorAll('[data-fechar-adic]').forEach((b) => b.addEventListener('click', fecharAdicionaisAdm));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal-adicionais').hidden) fecharAdicionaisAdm(); });
  $('#adic-cancelar').addEventListener('click', limparFormAdicional);
  $('#form-adicional').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const nome = $('#adic-nome').value.trim(), preco = numero($('#adic-preco').value);
    if (nome.length < 2) { $('#adic-erro').textContent = 'Dê um nome. Ex.: Bacon'; $('#adic-nome').focus(); return; }
    if (!(preco >= 0)) { $('#adic-erro').textContent = 'Informe o preço. Ex.: 4,00'; $('#adic-preco').focus(); return; }
    try {
      await api.salvarAdicional(adEditando
        ? { ...adEditando, nome, preco: Math.round(preco * 100) / 100 }
        : { nome, preco: Math.round(preco * 100) / 100, ordem: adicionaisCache.length + 1 });
      avisar(adEditando ? 'Adicional atualizado!' : 'Adicional criado!');
      adicionaisCache = await api.adicionais(); limparFormAdicional(); renderAdicionaisAdm(); $('#adic-nome').focus();
    } catch (e) { $('#adic-erro').textContent = erroLegivel(e); }
  });
  $('#lista-adicionais').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    const d = b.dataset;
    try {
      if (d.adicEditar) {
        adEditando = adicionaisCache[+d.adicEditar];
        $('#adic-nome').value = adEditando.nome; $('#adic-preco').value = decimal(adEditando.preco);
        $('#adic-form-titulo').textContent = `Editar "${adEditando.nome}"`; $('#adic-salvar').textContent = 'Salvar alterações'; $('#adic-cancelar').hidden = false;
        $('#adic-nome').focus(); return;
      }
      if (d.adicVer) {
        const a = adicionaisCache[+d.adicVer]; await api.salvarAdicional({ ...a, ativo: !a.ativo });
        avisar(a.ativo ? 'Adicional desligado' : 'Adicional ligado');
      } else if (d.adicExcluir) {
        const a = adicionaisCache[+d.adicExcluir];
        if (adExcluirArmado !== a.id) { adExcluirArmado = a.id; b.textContent = 'Toque de novo'; setTimeout(() => { adExcluirArmado = null; if (b.isConnected) b.textContent = 'Excluir'; }, 4000); return; }
        await api.excluirAdicional(a.id); avisar('Adicional excluído');
      } else return;
      adicionaisCache = await api.adicionais(); renderAdicionaisAdm();
    } catch (e) { avisar(erroLegivel(e), true); }
  });

  // ---------- CAIXA (financeiro) ----------
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const DIA_SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const dd = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  // o dia do caixa vai das 6h às 6h: pedido da 0h30 entra na noite de trabalho que começou antes da meia-noite
  const CORTE = 6;
  const turno = (d) => new Date(new Date(d).getTime() - CORTE * 3600e3);
  const caixa = { tipo: 'dia', ref: turno(Date.now()), dados: [], carregando: false };
  let excluirArmadoCx = null;

  function limitesPeriodo(tipo, ref) {
    const r = new Date(ref); let ini, fim, rotulo;
    if (tipo === 'dia') {
      ini = new Date(r.getFullYear(), r.getMonth(), r.getDate()); fim = new Date(ini); fim.setDate(fim.getDate() + 1);
      const hoje = turno(Date.now()); hoje.setHours(0, 0, 0, 0);
      const dif = Math.round((hoje - ini) / 864e5);
      rotulo = dif === 0 ? `Hoje, ${dd(ini)}` : dif === 1 ? `Ontem, ${dd(ini)}` : `${DIA_SEM[ini.getDay()]}, ${dd(ini)}/${ini.getFullYear()}`;
    } else if (tipo === 'semana') {
      ini = new Date(r.getFullYear(), r.getMonth(), r.getDate() - r.getDay()); fim = new Date(ini); fim.setDate(fim.getDate() + 7);
      const ult = new Date(fim); ult.setDate(ult.getDate() - 1); rotulo = `${dd(ini)} a ${dd(ult)}`;
    } else if (tipo === 'mes') {
      ini = new Date(r.getFullYear(), r.getMonth(), 1); fim = new Date(r.getFullYear(), r.getMonth() + 1, 1);
      rotulo = `${MESES[ini.getMonth()][0].toUpperCase()}${MESES[ini.getMonth()].slice(1)} de ${ini.getFullYear()}`;
    } else {
      ini = new Date(r.getFullYear(), 0, 1); fim = new Date(r.getFullYear() + 1, 0, 1); rotulo = String(ini.getFullYear());
    }
    ini.setHours(CORTE); fim.setHours(CORTE);
    return { ini, fim, rotulo };
  }
  function moverPeriodo(passo) {
    const r = new Date(caixa.ref);
    if (caixa.tipo === 'dia') r.setDate(r.getDate() + passo);
    else if (caixa.tipo === 'semana') r.setDate(r.getDate() + 7 * passo);
    else if (caixa.tipo === 'mes') { r.setDate(1); r.setMonth(r.getMonth() + passo); }
    else r.setFullYear(r.getFullYear() + passo);
    caixa.ref = r; carregarCaixa();
  }

  async function carregarCaixa(silencioso = false) {
    const { ini, fim, rotulo } = limitesPeriodo(caixa.tipo, caixa.ref);
    $('#cx-rotulo').textContent = rotulo;
    $('#cx-prox').disabled = fim > new Date();
    document.querySelectorAll('[data-cx-tipo]').forEach((b) => { const a = b.dataset.cxTipo === caixa.tipo; b.classList.toggle('ativo', a); b.setAttribute('aria-pressed', String(a)); });
    if (!silencioso) $('#cx-conteudo').innerHTML = '<p class="dica">Carregando…</p>';
    try { caixa.dados = await api.caixa(ini, fim); renderCaixa(ini, fim); }
    catch (e) { $('#cx-conteudo').innerHTML = `<p class="erro">${esc(erroLegivel(e))}</p>`; }
  }

  function formaDe(p) {
    if (p.forma_pagamento === 'entrega') return { dinheiro: 'Dinheiro na entrega', cartao: 'Cartão na entrega', pix: 'Pix na entrega' }[p.pagamento_detalhe?.entrega_tipo] || 'Na entrega';
    return { pix: 'Pix online', cartao: 'Cartão online', mercadopago: 'Mercado Pago' }[p.forma_pagamento] || 'Online';
  }

  function grupos(ini, fim, vendas) {
    // barras do gráfico: horas no dia, dias na semana/mês, meses no ano
    const g = [];
    if (caixa.tipo === 'dia') {
      // horas na ordem da noite de trabalho (17h, 18h … 23h, 0h, 1h …)
      const pos = (h) => (h - CORTE + 24) % 24;
      const horas = vendas.map((p) => pos(new Date(p.criado_em).getHours()));
      const de = Math.min(pos(17), ...horas), ate = Math.max(pos(23), ...horas);
      for (let i = de; i <= ate; i++) g.push({ rot: `${(i + CORTE) % 24}h`, v: 0, chave: i });
      vendas.forEach((p) => { const x = g.find((b) => b.chave === pos(new Date(p.criado_em).getHours())); if (x) x.v += Number(p.total); });
    } else if (caixa.tipo === 'ano') {
      for (let m = 0; m < 12; m++) g.push({ rot: MES_CURTO[m], v: 0, chave: m });
      vendas.forEach((p) => { g[turno(p.criado_em).getMonth()].v += Number(p.total); });
    } else {
      for (let d = turno(ini); d < turno(fim); d.setDate(d.getDate() + 1)) g.push({ rot: caixa.tipo === 'semana' ? DIA_SEM[d.getDay()] : String(d.getDate()), v: 0, chave: d.toDateString() });
      vendas.forEach((p) => { const x = g.find((b) => b.chave === turno(p.criado_em).toDateString()); if (x) x.v += Number(p.total); });
    }
    return g;
  }

  function renderCaixa(ini, fim) {
    const todos = caixa.dados;
    const vendas = todos.filter((p) => VENDIDOS.includes(p.status));
    const lixo = todos.filter(podeExcluir);
    const soma = (l) => l.reduce((s, p) => s + Number(p.total || 0), 0);
    const total = soma(vendas);
    const online = vendas.filter((p) => p.forma_pagamento !== 'entrega');
    const entrega = vendas.filter((p) => p.forma_pagamento === 'entrega');
    const porTipo = (t) => entrega.filter((p) => (p.pagamento_detalhe?.entrega_tipo || '') === t);
    const taxas = vendas.reduce((s, p) => s + Number(p.taxa_entrega || 0), 0);
    const barras = grupos(ini, fim, vendas);
    const maior = Math.max(1, ...barras.map((b) => b.v));
    const quando = (p) => { const d = new Date(p.criado_em); return `${caixa.tipo === 'dia' ? '' : `${dd(d)} `}${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const linha = (p, botao) => `<li class="cx-ped${botao ? ' cx-ped-cancelado' : ''}">
        <span class="cx-ped-num">#${esc(p.numero)}</span>
        <span class="cx-ped-info"><strong>${esc(p.cliente_nome)}</strong><small>${esc(quando(p))} · ${esc(botao ? ({ cancelado: 'Cancelado', pagamento_recusado: 'Pagamento recusado', aguardando_pagamento: 'Pagamento não concluído' }[p.status]) : formaDe(p))}</small></span>
        <span class="cx-ped-valor">${brl(p.total)}</span>
        ${botao ? `<button type="button" class="btn-perigo cx-excluir" data-cx-excluir="${esc(p.id)}">Excluir</button>` : ''}
      </li>`;
    const mostra = (l) => (l.length > 150 ? l.slice(0, 150) : l);

    $('#cx-conteudo').innerHTML = `
      <div class="cx-total">
        <span>Total vendido</span>
        <strong>${brl(total)}</strong>
        <small>${vendas.length} ${vendas.length === 1 ? 'pedido' : 'pedidos'}${vendas.length ? ` · ticket médio ${brl(total / vendas.length)}` : ''}</small>
      </div>
      <div class="cx-grade">
        <div class="cx-card"><span>Online · Mercado Pago</span><strong>${brl(soma(online))}</strong><small>${online.length} ${online.length === 1 ? 'pedido' : 'pedidos'} · cai na conta do Mercado Pago</small></div>
        <div class="cx-card"><span>Recebido na entrega</span><strong>${brl(soma(entrega))}</strong><small>${entrega.length} ${entrega.length === 1 ? 'pedido' : 'pedidos'}</small></div>
      </div>
      <ul class="cx-detalhe">
        <li><span>Pix online</span><b>${brl(soma(online.filter((p) => p.forma_pagamento === 'pix')))}</b></li>
        <li><span>Cartão online</span><b>${brl(soma(online.filter((p) => p.forma_pagamento !== 'pix')))}</b></li>
        <li><span>Dinheiro na entrega</span><b>${brl(soma(porTipo('dinheiro')))}</b></li>
        <li><span>Pix na entrega</span><b>${brl(soma(porTipo('pix')))}</b></li>
        <li><span>Cartão na entrega (maquininha)</span><b>${brl(soma(porTipo('cartao')))}</b></li>
        <li class="cx-sep"><span>Desses, taxas de entrega</span><b>${brl(taxas)}</b></li>
      </ul>
      <p class="dica">O Mercado Pago desconta a tarifa dele dos pagamentos online. O valor que sobra, já sem a tarifa, aparece no app do Mercado Pago. O dia do caixa vai das 6h às 6h, para os pedidos depois da meia-noite contarem na noite certa.</p>
      ${vendas.length ? `<div class="cx-grafico" role="img" aria-label="Vendas do período">
        ${barras.map((b) => `<div class="cx-barra" title="${esc(b.rot)}: ${brl(b.v)}"><div class="cx-barra-v" style="height:${Math.round((b.v / maior) * 100)}%"></div><span>${esc(b.rot)}</span></div>`).join('')}
      </div>` : '<p class="vazio-cx">Nenhuma venda neste período.</p>'}
      ${vendas.length ? `<details class="cx-lista"><summary>Ver os ${vendas.length} pedidos vendidos</summary><ul>${mostra(vendas).map((p) => linha(p, false)).join('')}</ul>${vendas.length > 150 ? '<p class="dica">Mostrando os 150 mais recentes.</p>' : ''}</details>` : ''}
      <div class="cx-cancelados">
        <div class="cx-cancelados-topo"><h3>Cancelados e não concluídos</h3>${lixo.length > 1 ? `<button type="button" class="btn-perigo" id="cx-excluir-todos">Excluir todos (${lixo.length})</button>` : ''}</div>
        <p class="dica">Esses pedidos não entram no total. Excluir apaga de vez e não tem como desfazer.</p>
        ${lixo.length ? `<ul>${mostra(lixo).map((p) => linha(p, true)).join('')}</ul>` : '<p class="vazio-cx">Nada para limpar neste período.</p>'}
      </div>`;
  }

  async function excluirDoCaixa(ids, botao, textoOriginal) {
    if (excluirArmadoCx !== botao) {
      excluirArmadoCx = botao; botao.textContent = 'Toque de novo para excluir';
      setTimeout(() => { if (excluirArmadoCx === botao) { excluirArmadoCx = null; if (botao.isConnected) botao.textContent = textoOriginal; } }, 4000);
      return;
    }
    excluirArmadoCx = null; botao.disabled = true; botao.textContent = 'Excluindo…';
    try {
      const apagados = await api.excluirPedidos(ids);
      const n = Array.isArray(apagados) ? apagados.length : ids.length;
      avisar(n ? (n === 1 ? 'Pedido excluído.' : `${n} pedidos excluídos.`) : 'Nada foi excluído. Rode o SQL da atualização do Caixa no Supabase.', !n);
      await carregarCaixa(true);
    } catch (e) { avisar(erroLegivel(e), true); botao.disabled = false; botao.textContent = textoOriginal; }
  }

  document.querySelectorAll('[data-cx-tipo]').forEach((b) => b.addEventListener('click', () => { caixa.tipo = b.dataset.cxTipo; caixa.ref = turno(Date.now()); carregarCaixa(); }));
  $('#cx-ant').addEventListener('click', () => moverPeriodo(-1));
  $('#cx-prox').addEventListener('click', () => moverPeriodo(1));
  $('#cx-conteudo').addEventListener('click', (e) => {
    const um = e.target.closest('[data-cx-excluir]');
    if (um) return excluirDoCaixa([um.dataset.cxExcluir], um, 'Excluir');
    const todos = e.target.closest('#cx-excluir-todos');
    if (todos) return excluirDoCaixa(caixa.dados.filter(podeExcluir).map((p) => p.id), todos, todos.textContent);
  });

  // ---------- LOJA ----------
  const HORARIO_PADRAO = [0, 1, 2, 3, 4, 5, 6].map((d) => (d === 6 ? null : { abre: '17:00', fecha: '00:00' }));
  let lojaTemHorarios = false, lojaCfg = {};
  const OPCOES_HORA = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
  function seletorHora(attr, d, valor, rotulo, ligado) {
    const v = OPCOES_HORA.includes(valor) ? valor : null;
    const extra = valor && !v ? `<option value="${esc(valor)}" selected>${esc(valor)}</option>` : '';
    return `<select ${attr}="${d}" aria-label="${rotulo}"${ligado ? '' : ' disabled'}>${extra}${OPCOES_HORA.map((o) => `<option value="${o}"${o === v ? ' selected' : ''}>${o}</option>`).join('')}</select>`;
  }
  function renderHorarios(h) {
    $('#lista-horarios').innerHTML = window.BBHorario.NOMES.map((nome, d) => {
      const v = h[d]; const Nome = nome[0].toUpperCase() + nome.slice(1);
      return `<div class="horario-linha${v ? '' : ' folga'}" data-dia="${d}">
        <label class="horario-dia"><input type="checkbox" data-h-abre-dia="${d}"${v ? ' checked' : ''}> <span class="dia-longo">${Nome}</span><span class="dia-curto" aria-hidden="true">${Nome.slice(0, 3)}</span></label>
        <span class="horario-horas">
          ${seletorHora('data-h-abre', d, v?.abre || '17:00', `${nome}: abre às`, !!v)}
          <span class="horario-as">às</span>
          ${seletorHora('data-h-fecha', d, v?.fecha || '00:00', `${nome}: fecha às`, !!v)}
        </span>
        <span class="horario-folga">Folga</span>
      </div>`;
    }).join('');
  }
  function lerHorarios() {
    return window.BBHorario.NOMES.map((n, d) => (!$(`[data-h-abre-dia="${d}"]`).checked ? null
      : { abre: $(`[data-h-abre="${d}"]`).value, fecha: $(`[data-h-fecha="${d}"]`).value }));
  }
  function mostrarAgora() {
    const est = window.BBHorario.estadoLoja({ loja_aberta: $('#cfg-aberta').checked, horarios: lojaTemHorarios ? lerHorarios() : null });
    const el = $('#cfg-agora');
    el.className = `cfg-agora ${est.aberta ? 'on' : 'off'}`;
    el.textContent = `Agora o cardápio mostra: ${est.aberta ? 'ABERTO' : 'FECHADO'}${est.texto ? ` · ${est.texto}` : ''}`;
    $('#cfg-aberta-texto').textContent = $('#cfg-aberta').checked ? 'Receber pedidos: ligado' : 'Receber pedidos: desligado (loja fechada)';
  }
  $('#cfg-aberta').addEventListener('change', mostrarAgora);
  $('#lista-horarios').addEventListener('change', (e) => {
    const c = e.target.closest('[data-h-abre-dia]');
    if (c) { const d = c.dataset.hAbreDia; const linha = c.closest('.horario-linha'); linha.classList.toggle('folga', !c.checked); linha.querySelectorAll('select').forEach((i) => { i.disabled = !c.checked; }); }
    mostrarAgora();
  });
  async function carregarLoja() {
    try {
      const c = await api.config(); lojaCfg = c;
      lojaTemHorarios = 'horarios' in c;
      $('#cfg-aberta').checked = !!c.loja_aberta;
      renderHorarios(Array.isArray(c.horarios) && c.horarios.length === 7 ? c.horarios : HORARIO_PADRAO);
      $('#cfg-horarios').hidden = !lojaTemHorarios;
      $('#cfg-taxa').value = decimal(c.taxa_entrega);
      $('#cfg-minimo').value = decimal(c.pedido_minimo);
      $('#cfg-whats').value = tel(digitos(c.whatsapp).replace(/^55(?=\d{10,11}$)/, ''));
      mostrarAgora();
      if (!lojaTemHorarios) $('#loja-erro').textContent = 'Para a loja abrir e fechar sozinha, rode o SQL da atualização do horário no Supabase.';
    } catch (e) { $('#loja-erro').textContent = erroLegivel(e); }
  }
  $('#form-loja').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const erro = $('#loja-erro'); erro.textContent = '';
    const taxa = numero($('#cfg-taxa').value || '0'), minimo = numero($('#cfg-minimo').value || '0');
    const w = digitos($('#cfg-whats').value);
    if (!(taxa >= 0)) { erro.textContent = 'Taxa de entrega inválida.'; return; }
    if (!(minimo >= 0)) { erro.textContent = 'Pedido mínimo inválido.'; return; }
    if (w.length < 10) { erro.textContent = 'Informe o WhatsApp com DDD. É para ele que os pedidos vão.'; return; }
    const horarios = lerHorarios();
    const ruim = horarios.findIndex((h) => h && (!h.abre || !h.fecha || h.abre === h.fecha));
    if (lojaTemHorarios && ruim >= 0) { erro.textContent = `Confira o horário de ${window.BBHorario.NOMES[ruim]}: a hora de abrir e a de fechar não podem ser iguais.`; return; }
    if (lojaTemHorarios && horarios.every((h) => !h)) { erro.textContent = 'Marque pelo menos um dia de funcionamento.'; return; }
    try {
      await api.salvarConfig({
        loja_aberta: $('#cfg-aberta').checked, taxa_entrega: Math.round(taxa * 100) / 100, pedido_minimo: Math.round(minimo * 100) / 100,
        whatsapp: zap(w), ...(lojaTemHorarios ? { horarios } : {})
      });
      avisar('Configurações salvas!');
    } catch (e) { erro.textContent = erroLegivel(e); }
  });
  setInterval(() => { if (!$('#sec-loja').hidden && $('#cfg-agora').textContent) mostrarAgora(); }, 60000);
  $('#cfg-whats').addEventListener('input', (e) => { e.target.value = tel(digitos(e.target.value).slice(0, 11)); });

  // ---------- início ----------
  (async function iniciar() {
    let recuperando = /type=recovery/.test(location.hash);
    api.aoMudarSessao((evento) => {
      if (evento === 'PASSWORD_RECOVERY') { recuperando = true; mostrar('#tela-senha'); }
    });
    if (recuperando) { mostrar('#tela-senha'); return; }
    const s = await api.sessao().catch(() => null);
    if (s) await entrarNoPainel(); else mostrar('#tela-login');
  })();
})();
