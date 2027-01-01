(function () {
  const { escapeHtml, pacoteCampos, normalizeId, statusBadge } = window.U;
  const texto = valor => valor === null || valor === undefined || String(valor).trim() === '' ? 'Não informado' : String(valor);
  const booleano = valor => valor === true ? 'Sim' : valor === false ? 'Não' : 'Não informado';
  const instante = valor => {
    if (valor === null || valor === undefined || valor === '') return null;
    const data = typeof valor.toDate === 'function' ? valor.toDate() : new Date(valor);
    return Number.isNaN(data.getTime()) ? null : data;
  };
  const dataHora = valor => { const data = instante(valor); return data ? data.toLocaleString('pt-BR') : 'Não informado'; };
  const campo = (rotulo, valor) => `<div class="pacote-campo"><dt>${escapeHtml(rotulo)}</dt><dd>${escapeHtml(texto(valor))}</dd></div>`;
  const grupo = (titulo, campos, classe = '') => `<section class="pacote-grupo ${classe}"><h4>${escapeHtml(titulo)}</h4><dl>${campos.map(([rotulo, valor]) => campo(rotulo, valor)).join('')}</dl></section>`;

  function resumo(pacote) {
    const campos = Object.fromEntries(pacoteCampos(pacote));
    return `<div class="pacote-secao-header"><div><h3>Estado atual</h3><p>Informações atuais, não um retrato das movimentações anteriores.</p></div></div>${pacote.status === U.STATUS.PARA_DEVOLUCAO || pacote.precisa_devolucao === true && pacote.status === U.STATUS.NO_PISO ? '<div class="aviso-devolucao"><span class="badge badge-devolucao">Enviar para devolução</span></div>' : ''}${pacote.pacote_faltante === true ? '<div class="aviso-devolucao"><span class="badge badge-devolucao">Pacote faltante</span></div>' : ''}<div class="pacote-resumo-grid">
      ${grupo('Operação', [['Motorista', campos.Motorista], ['Transportadora', campos.Transportadora], ['Rota', campos.Rota], ['Data da rota', campos['Data da rota']]])}
      ${grupo('Motivos e tentativa', [['Motivo sistemático', campos['Motivo sistemático']], ['Tentativas', campos['Número da tentativa']]])}
      ${grupo('Localidade', [['Cidade', campos.Cidade]])}
      ${grupo('Importação', [['Operador da importação', campos['Operador da importação']], ['Importado em', campos['Importado em']]])}
      </div><details class="pacote-detalhes"><summary>Ver todos os dados do pacote</summary><dl class="pacote-detalhes-grid">${pacoteCampos(pacote).map(([rotulo, valor]) => campo(rotulo, valor)).join('')}</dl></details>`;
  }

  function nomeEvento(evento) {
    const acao = evento.detalhes && evento.detalhes.acao;
    if (evento.tipo === 'devolucao') {
      return ({ incluido_devolucao: 'Inclusão em devolução', removido_devolucao: 'Remoção da devolução', nova_devolucao_bip_fora: 'Inclusão em nova devolução', conferido_devolvido: 'Conferência de devolução', faltante: 'Pacote faltante na devolução' })[acao] || 'Devolução';
    }
    if (evento.tipo === 'ambulancia') return ({ preparacao: 'Preparação de Ambulância', expedicao: 'Expedição de Ambulância', faltante: 'Pacote faltante na Ambulância' })[acao] || 'Ambulância';
    if (evento.tipo === 'tentativa_entrega') return evento.detalhes && [2, 3].includes(Number(evento.detalhes.tentativa_numero)) ? `Saída para ${Number(evento.detalhes.tentativa_numero)}ª tentativa` : 'Saída para tentativa de entrega';
    return ({ motivo_preenchido_importacao: 'Motivo preenchido pela importação', importacao_sistematica: 'Importação CSV', registro_fisico: 'Registro físico', leitura_desfeita: 'Leitura desfeita', tentativa_desfeita: 'Saída desfeita', segunda_tentativa: 'Saída para 2ª tentativa', atualizacao_lote: 'Atualização em lote', exclusao: 'Exclusão', insucesso: 'Insucesso' })[evento.tipo] || texto(evento.tipo);
  }

  function detalhesEvento(evento) {
    const detalhes = evento.detalhes && typeof evento.detalhes === 'object' ? evento.detalhes : {};
    const dados = evento.tipo === 'importacao_sistematica' && detalhes.dados_importados && typeof detalhes.dados_importados === 'object' ? detalhes.dados_importados : detalhes;
    const campos = [];
    if (evento.tipo === 'registro_fisico' || evento.tipo === 'importacao_sistematica' || evento.tipo === 'motivo_preenchido_importacao') {
      [['motorista', 'Motorista'], ['cidade', 'Cidade'], ['motivo_sistematico', 'Motivo sistemático']].forEach(([chave, rotulo]) => {
        if (Object.prototype.hasOwnProperty.call(dados, chave)) campos.push([rotulo, dados[chave]]);
      });
      if (evento.tipo === 'registro_fisico' && Object.prototype.hasOwnProperty.call(dados, 'transportadora_nova')) {
        campos.push(['Transportadora anterior', dados.transportadora_anterior], ['Transportadora nova', dados.transportadora_nova]);
      }
      if (dados.tentativa_numero != null) campos.push(['Tentativas', dados.tentativa_numero]);
      if (dados.precisa_devolucao === true) campos.push(['Aviso', 'Enviar para devolução']);
    }
    if (evento.tipo === 'segunda_tentativa' || evento.tipo === 'tentativa_entrega') {
      [['motorista', 'Motorista'], ['data_rota', 'Data da rota'], ['transportadora', 'Transportadora'], ['rota', 'Rota'], ['observacao', 'Observação']].forEach(([chave, rotulo]) => {
        if (Object.prototype.hasOwnProperty.call(dados, chave)) campos.push([rotulo, chave === 'data_rota' ? U.fmtDate(dados[chave]) : dados[chave]]);
      });
    }
    if (evento.tipo === 'ambulancia') {
      [['nome', 'Ambulância'], ['motorista', 'Motorista'], ['data_saida', 'Data de saída'], ['tentativa', 'Saída']].forEach(([chave, rotulo]) => {
        if (Object.prototype.hasOwnProperty.call(dados, chave)) campos.push([rotulo, chave === 'data_saida' ? U.fmtDate(dados[chave]) : dados[chave]]);
      });
    }
    if (evento.tipo === 'devolucao' && (detalhes.devolucao_nome || detalhes.devolucao_id)) campos.push(['Devolução', detalhes.devolucao_nome || detalhes.devolucao_id]);
    if (evento.tipo === 'atualizacao_lote' && detalhes.status_aplicado != null) campos.push(['Status aplicado', U.normalizarStatus(detalhes.status_aplicado)]);
    return campos.length ? `<dl class="pacote-evento-campos">${campos.map(([rotulo, valor]) => campo(rotulo, valor)).join('')}</dl>` : '';
  }

  function referenciaCadastro(pacote, eventos) {
    if (!pacote) return null;
    const data = instante(pacote.importado_em);
    if (!data && !pacote.operador_importacao_nome && !pacote.operador_importacao) return null;
    const equivalente = data && eventos.some(evento => {
      if (evento.tipo !== 'importacao_sistematica') return false;
      const dataEvento = instante(evento.data_hora);
      if (!dataEvento || dataEvento.getTime() !== data.getTime()) return false;
      return !(pacote.operador_importacao && evento.operador && pacote.operador_importacao !== evento.operador);
    });
    return equivalente ? null : { cadastro: true, data_hora: pacote.importado_em, operador_nome: pacote.operador_importacao_nome, operador: pacote.operador_importacao };
  }

  function cardEvento(evento) {
    if (evento.cadastro) return `<article class="pacote-evento pacote-evento-cadastro"><div class="pacote-evento-topo"><h4>Importação CSV — dados do cadastro</h4><span class="pacote-evento-origem">Dados do cadastro</span></div><div class="pacote-evento-meta"><span>${escapeHtml(dataHora(evento.data_hora))}</span><span>Operador: ${escapeHtml(texto(evento.operador_nome))}</span></div><p class="pacote-evento-aviso">Informação do cadastro; evento histórico detalhado não disponível.</p><details class="pacote-evento-tecnico"><summary>Dados técnicos</summary><dl>${campo('UID da importação', evento.operador)}</dl></details></article>`;
    const transicao = evento.status_anterior != null || evento.status_novo != null ? `<p class="pacote-transicao"><span>${escapeHtml(texto(U.normalizarStatus(evento.status_anterior)))}</span><span aria-hidden="true"> → </span><span>${escapeHtml(texto(U.normalizarStatus(evento.status_novo)))}</span></p>` : '';
    return `<article class="pacote-evento"><div class="pacote-evento-topo"><h4>${escapeHtml(nomeEvento(evento))}${evento._saidaDesfeita ? ' — desfeita' : ''}</h4></div><div class="pacote-evento-meta"><span>${escapeHtml(dataHora(evento.data_hora))}</span><span>Operador: ${escapeHtml(texto(evento.operador_nome))}</span></div>${transicao}${detalhesEvento(evento)}<details class="pacote-evento-tecnico"><summary>Dados técnicos do evento</summary><pre>${escapeHtml(JSON.stringify(evento, (chave, valor) => ['motivo_real', 'tentativa_reversao'].includes(chave) ? undefined : valor, 2))}</pre></details></article>`;
  }

  async function render(container, params) {
    if (!Auth.current()) return;
    const id = normalizeId(params.get('id'));
    container.innerHTML = `<div class="pacote-pagina"><header class="pacote-header"><button type="button" class="btn btn-ghost" id="pacote-voltar">← Voltar</button><div><p class="pacote-eyebrow">Histórico do pacote</p><h2>${escapeHtml(id || 'Não informado')}</h2></div><div id="pacote-status"></div></header><div class="card pacote-atual" id="pacote-atual"><p class="empty">Carregando estado atual...</p></div><div class="card pacote-historico" id="pacote-historico"><p class="empty">Carregando movimentações...</p></div></div>`;
    container.querySelector('#pacote-voltar').addEventListener('click', () => Router.back());
    const atual = container.querySelector('#pacote-atual');
    const historico = container.querySelector('#pacote-historico');
    if (!id || id.includes('/')) {
      atual.innerHTML = '<h3>Estado atual</h3><p>Informe um ID de pacote válido.</p>';
      historico.innerHTML = '<h3>Movimentações registradas</h3><p>Não foi possível consultar sem um ID válido.</p>';
      return;
    }
    const ativo = () => Auth.current() && location.hash.split('?')[0] === '#pacote' && new URLSearchParams(location.hash.split('?').slice(1).join('?')).get('id') === id;
    const [pacoteResultado, eventosResultado] = await Promise.allSettled([DB.getPacote(id), DB.historicoPacote(id)]);
    if (!ativo()) return;
    const pacote = pacoteResultado.status === 'fulfilled' ? pacoteResultado.value : null;
    if (pacoteResultado.status === 'rejected') {
      atual.innerHTML = `<h3>Estado atual</h3><p>Erro ao consultar: ${escapeHtml((pacoteResultado.reason && pacoteResultado.reason.message) || pacoteResultado.reason || 'Erro desconhecido')}</p>`;
    } else if (!pacote) {
      atual.innerHTML = '<h3>Estado atual</h3><p>Pacote não encontrado ou excluído. Movimentações registradas continuam abaixo.</p>';
    } else {
      if (eventosResultado.status === 'fulfilled') {
        const fisico = eventosResultado.value.find(ev => ev.tipo === 'registro_fisico' && ev.id_pacote === id);
        if (fisico) pacote._registroFisico = { nome: fisico.operador_nome, uid: fisico.operador };
      } else pacote._registroFisico = { nome: 'Consulta indisponível', uid: 'Consulta indisponível' };
      container.querySelector('#pacote-status').innerHTML = statusBadge(pacote.status || 'Não informado');
      atual.innerHTML = resumo(pacote);
    }
    if (eventosResultado.status === 'rejected') {
      historico.innerHTML = `<h3>Movimentações registradas</h3><p>Erro ao consultar histórico: ${escapeHtml((eventosResultado.reason && eventosResultado.reason.message) || eventosResultado.reason || 'Erro desconhecido')}</p>`;
      return;
    }
    let eventos = eventosResultado.value.slice();
    try {
      const nomes = await DB.nomesDevolucoes(eventos.map(ev => ev.detalhes && ev.detalhes.devolucao_id).filter(Boolean));
      eventos = eventos.map(ev => ev.detalhes && ev.detalhes.devolucao_id && nomes.get(ev.detalhes.devolucao_id) !== ev.detalhes.devolucao_id ? { ...ev, detalhes: { ...ev.detalhes, devolucao_nome: nomes.get(ev.detalhes.devolucao_id) } } : ev);
    } catch (e) { /* mantém os ids */ }
    const saidasDesfeitas = new Set(eventos.filter(evento => evento.tipo === 'tentativa_desfeita').map(evento => evento.detalhes && evento.detalhes.comprovante_saida_id));
    eventos = eventos.map(evento => evento.tipo === 'tentativa_entrega' && evento.detalhes && saidasDesfeitas.has(evento.detalhes.comprovante_saida_id) ? { ...evento, _saidaDesfeita: true } : evento);
    const referencia = referenciaCadastro(pacote, eventos);
    if (referencia) eventos.push(referencia);
    eventos.sort((primeiro, segundo) => (instante(segundo.data_hora)?.getTime() || 0) - (instante(primeiro.data_hora)?.getTime() || 0));
    historico.innerHTML = `<div class="pacote-secao-header"><div><h3>Movimentações registradas</h3><p>Mais recentes primeiro. Eventos históricos e informações do cadastro são identificados separadamente.</p></div></div><div class="pacote-timeline">${eventos.length ? eventos.map(cardEvento).join('') : '<p class="empty">Nenhuma movimentação identificada para este pacote.</p>'}</div>`;
  }

  Router.register('pacote', { render });
})();
