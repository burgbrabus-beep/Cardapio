/*
 * Horário automático da loja (fuso de Pernambuco).
 * horarios = 7 posições (0 = domingo … 6 = sábado); cada uma é null (fechado) ou { abre: "17:00", fecha: "00:00" }.
 * Se "fecha" for menor ou igual a "abre", a loja fecha no dia seguinte (ex.: 17:00 às 00:00 ou 18:00 às 02:00).
 * A mesma lógica está copiada no worker, para o servidor também recusar pedido fora do horário.
 */
(function () {
  const FUSO = 'America/Recife';
  const SEMANA = 7 * 1440;
  const NOMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const DIAS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  function agoraNoFuso(data) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: FUSO, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(data).map((x) => [x.type, x.value]));
    return DIAS[p.weekday] * 1440 + (Number(p.hour) % 24) * 60 + Number(p.minute);
  }
  const minutos = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  function horaBonita(hhmm) {
    const t = minutos(hhmm); if (t === null) return '';
    const h = Math.floor(t / 60), m = t % 60;
    return `${h}h${m ? String(m).padStart(2, '0') : ''}`;
  }
  function intervalos(horarios) {
    const lista = [];
    horarios.forEach((d, dia) => {
      if (!d) return;
      const a = minutos(d.abre), f = minutos(d.fecha);
      if (a === null || f === null) return;
      const ini = dia * 1440 + a, fim = dia * 1440 + (f <= a ? f + 1440 : f);
      lista.push({ ini, fim, dia, d }, { ini: ini - SEMANA, fim: fim - SEMANA, dia, d }, { ini: ini + SEMANA, fim: fim + SEMANA, dia, d });
    });
    return lista.sort((x, y) => x.ini - y.ini);
  }

  // { aberta, texto } — texto curto para o topo do cardápio
  function estadoLoja(cfg, data = new Date()) {
    if (cfg && cfg.loja_aberta === false) return { aberta: false, texto: 'Fechado no momento', manual: true };
    const horarios = cfg && Array.isArray(cfg.horarios) && cfg.horarios.length === 7 ? cfg.horarios : null;
    if (!horarios) return { aberta: true, texto: '' };
    const agora = agoraNoFuso(data);
    const lista = intervalos(horarios);
    if (!lista.length) return { aberta: false, texto: 'Fechado' };
    const atual = lista.find((i) => agora >= i.ini && agora < i.fim);
    if (atual) {
      const fecha = minutos(atual.d.fecha);
      return { aberta: true, texto: fecha === 0 ? 'Fecha à meia-noite' : `Fecha às ${horaBonita(atual.d.fecha)}` };
    }
    const prox = lista.find((i) => i.ini > agora);
    const hoje = Math.floor(agora / 1440), diaProx = Math.floor(prox.ini / 1440);
    const quando = diaProx === hoje ? 'hoje' : diaProx === hoje + 1 ? 'amanhã' : NOMES[prox.dia];
    return { aberta: false, texto: `Abre ${quando} às ${horaBonita(prox.d.abre)}` };
  }

  window.BBHorario = { estadoLoja, horaBonita, NOMES };
})();
