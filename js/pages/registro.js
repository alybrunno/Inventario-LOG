(function () {
  const { $, toast, beep, escapeHtml, confirmDialog, extrairIdRegistro } = window.U;
  const CIDADES = ['Agrestina', 'Altinho', 'Ameixas', 'Barra de Guabiraba', 'Bezerros', 'Belo Jardim', 'Bonito', 'Cachoeira Seca', 'Cachoeirinha', 'Camocim', 'Caruaru', 'Chã Grande', 'Cruzes', 'Cupira', 'Gravatá', 'Jurema', 'Lagoa dos Gatos', 'Panelas', 'Pelada', 'Queimadas', 'Rafael', 'Riacho das Almas', 'Sairé', 'São Caitano', 'São Joaquim', 'Sapucarana', 'Serra do Vento'];
  let lote = null;
  let ocupado = false;
  let motoristas = [];
  let containerAtual = null;
  let motivoSelecionado = 'PENDENTE';
  let sessaoMotivo = null;
  let capturaCamera = null;
  const idAba = U.uid('aba');
  const chave = () => 'inventariolog:lote:' + Auth.current().uid;
  const chaveReconhecimento = (sessao, leitura) => chave() + ':reconhecida:' + sessao + ':' + leitura;
  const naoReconhecidas = valor => valor.leituras.filter(item => item.tipo === 'nao_registrado' && !localStorage.getItem(chaveReconhecimento(valor.sessao_id, item.leitura_id)));
  function combinar(atual, salvo) {
    if (!salvo || salvo.sessao_id !== atual.sessao_id) return;
    const preparar = valor => {
      valor.leituras.forEach((item, indice) => {
        if (!item.leitura_id) item.leitura_id = item.tipo === 'pendente' && valor.pendente && valor.pendente.id === item.id ? (valor.pendente.comprovante.leitura_id ||= DB.novoIdComprovante()) : `legado_${indice}`;
      });
      valor.pendencias ||= {};
      if (valor.pendente) valor.pendencias[valor.pendente.comprovante.leitura_id] = valor.pendente;
    };
    preparar(atual); preparar(salvo);
    const linhas = new Map(salvo.leituras.map(item => [item.leitura_id, item]));
    atual.leituras.forEach(item => {
      const anterior = linhas.get(item.leitura_id);
      if (!anterior || item.tipo === 'desfeito' || (anterior.tipo !== 'desfeito' && (anterior.tipo === 'pendente' || item.tipo !== 'pendente'))) linhas.set(item.leitura_id, item);
    });
    atual.leituras = [...linhas.values()];
    atual.pendencias = { ...salvo.pendencias, ...atual.pendencias };
    atual.leituras.filter(item => item.tipo !== 'pendente').forEach(item => delete atual.pendencias[item.leitura_id]);
    if (!atual.pendente || !atual.pendencias[atual.pendente.comprovante.leitura_id]) atual.pendente = Object.values(atual.pendencias)[0] || null;
  }
  function combinarArmazenado(valor) {
    const chaveLocal = 'inventariolog:lote:' + valor.usuario;
    combinar(valor, valor);
    combinar(valor, JSON.parse(localStorage.getItem(chaveLocal) || 'null'));
    const prefixo = chaveLocal + ':aba:' + valor.sessao_id + ':';
    for (let indice = 0; indice < localStorage.length; indice++) {
      const nome = localStorage.key(indice);
      if (nome && nome.startsWith(prefixo)) combinar(valor, JSON.parse(localStorage.getItem(nome) || 'null'));
    }
  }
  const salvarLocal = (valor = lote) => {
    const chaveLocal = 'inventariolog:lote:' + valor.usuario;
    combinarArmazenado(valor);
    const dados = JSON.stringify(valor);
    localStorage.setItem(chaveLocal + ':aba:' + valor.sessao_id + ':' + idAba, dados);
  };

  function recuperarLote() {
    const chaveLocal = chave();
    const principal = JSON.parse(localStorage.getItem(chaveLocal) || 'null');
    const sessoes = new Map();
    if (principal) sessoes.set(principal.sessao_id, principal);
    const prefixo = chaveLocal + ':aba:';
    for (let indice = 0; indice < localStorage.length; indice++) {
      const nome = localStorage.key(indice);
      if (!nome || !nome.startsWith(prefixo)) continue;
      const salvo = JSON.parse(localStorage.getItem(nome) || 'null');
      if (!salvo || salvo.usuario !== Auth.current().uid || !salvo.sessao_id) continue;
      if (sessoes.has(salvo.sessao_id)) combinar(sessoes.get(salvo.sessao_id), salvo);
      else sessoes.set(salvo.sessao_id, salvo);
    }
    const pendente = [...sessoes.values()].find(valor => (valor.pendente || naoReconhecidas(valor).length) && (!principal || valor.sessao_id !== principal.sessao_id));
    if (pendente) return pendente;
    const atual = principal && sessoes.get(principal.sessao_id);
    return atual && (atual.pendente || naoReconhecidas(atual).length || !localStorage.getItem(chaveLocal + ':encerrado:' + atual.sessao_id)) ? atual : null;
  }

  async function render(container) {
    containerAtual = container;
    motoristas = await DB.listMotoristas();
    if (!ocupado || !lote || lote.usuario !== Auth.current().uid) {
      try { lote = recuperarLote(); } catch (_) { lote = null; }
    }
    if (lote) {
      combinarArmazenado(lote);
      try { if (!localStorage.getItem(chave() + ':encerrado:' + lote.sessao_id)) await DB.abrirLote(lote.sessao_id, Auth.current()); }
      catch (erro) {
        if (erro.code === 'lote-encerrado' && lote.pendente) localStorage.setItem(chave() + ':encerrado:' + lote.sessao_id, '1');
        else toast('Não foi possível retomar o lote: ' + (erro.message || erro), 'error');
      }
    }
    desenhar(container);
  }

  function desenhar(container) {
    const entradaAnterior = $('#scanner-mount input', container);
    const textoAnterior = entradaAnterior ? entradaAnterior.value : '';
    const focoAnterior = entradaAnterior && document.activeElement === entradaAnterior;
    let encerrado = lote && !!localStorage.getItem(chave() + ':encerrado:' + lote.sessao_id);
    if (encerrado && !lote.pendente && !ocupado && !naoReconhecidas(lote).length) {
      lote = recuperarLote();
      encerrado = lote && !!localStorage.getItem(chave() + ':encerrado:' + lote.sessao_id);
    }
    if (!lote || encerrado || sessaoMotivo !== lote.sessao_id) {
      motivoSelecionado = 'PENDENTE';
      sessaoMotivo = lote ? lote.sessao_id : null;
    }
    const ativo = !!lote;
    const cab = lote && lote.cabecalho || {};
    const linhas = ativo ? lote.leituras : [];
    const contar = tipo => linhas.filter(item => item.tipo === tipo).length;
    container.innerHTML = `<div class="recebimento"><div class="recebimento-cabecalho"><div class="recebimento-indice">RECEBIMENTO · OPERAÇÃO</div><h2 class="page-title">Registro Físico em lote</h2><p class="muted">Configure os dados uma vez e receba os pacotes em sequência.</p></div>
      <section class="card"><div class="recebimento-indice">01 · IDENTIFICAÇÃO</div><h3>Dados do lote</h3><p class="muted small">Estas informações acompanham os registros deste lote.</p><form id="lote-cabecalho"><div class="recebimento-campos">
      <label>Motorista <input id="lote-motorista" list="lote-motoristas" placeholder="Busque ou selecione" autocomplete="off" value="${escapeHtml(cab.motorista || '')}" ${ativo ? 'disabled' : 'required'}><datalist id="lote-motoristas">${motoristas.map(nome => `<option value="${escapeHtml(nome)}"></option>`).join('')}</datalist></label>
      <label>Transportadora <select id="lote-transportadora" ${ativo ? 'disabled' : 'required'}><option value="">Selecione</option>${U.TRANSPORTADORAS.map(nome => `<option ${nome === cab.transportadora ? 'selected' : ''}>${escapeHtml(nome)}</option>`).join('')}</select></label>
      <label>Cidade <select id="lote-cidade" ${ativo ? 'disabled' : 'required'}><option value="">Selecione</option>${CIDADES.map(nome => `<option ${nome === cab.cidade ? 'selected' : ''}>${escapeHtml(nome)}</option>`).join('')}</select></label>
      <label>Data da rota <input id="lote-data" type="date" value="${escapeHtml(cab.data_rota || U.todayISO())}" ${ativo ? 'disabled' : 'required'}></label></div>${!motoristas.length ? '<p class="muted" role="status">Peça ao Supervisor para cadastrar motoristas.</p>' : ''}${ativo ? '<p class="muted small">Lote em andamento</p>' : `<div class="btn-row"><button class="btn btn-primary" type="submit" ${motoristas.length ? '' : 'disabled'}>Iniciar lote →</button></div>`}</form></section>
      <section class="card"><div class="recebimento-indice">02 · LEITURA CONTÍNUA</div><h3>Bipar pacotes</h3><p class="muted small">${ativo ? 'Leia com a câmera ou digite o ID para continuar.' : 'Inicie o lote para habilitar o campo de leitura e a câmera.'}</p>${ativo && !encerrado ? `<label>Motivo sistemático <select id="lote-motivo" ${capturaCamera || lote.pendente && !ocupado ? 'disabled' : ''}><option value="PENDENTE">Pendente</option>${U.MOTIVOS.map(motivo => `<option value="${escapeHtml(motivo)}">${escapeHtml(motivo)}</option>`).join('')}</select></label><p class="muted small">Válido somente para o próximo pacote bipado.</p><div id="scanner-mount"></div><div class="recebimento-contadores"><div><b>${contar('recebido')}</b><small>Recebidos</small></div><div><b>${contar('bloqueado')}</b><small>Bloqueados</small></div><div><b>${contar('repetido')}</b><small>Repetidos</small></div><div><b>${contar('pendente')}</b><small>Aguardando</small></div></div>` : ''}</section>
      ${ativo ? `<section class="card"><div class="recebimento-indice">ACOMPANHAMENTO DO LOTE</div><h3>Leituras do lote <span class="pill-count">${linhas.filter(item => item.tipo !== 'desfeito').length}</span></h3><div class="recebimento-lista">${linhas.length ? linhas.slice().reverse().map(item => `<div class="recebimento-item"><strong>${escapeHtml(item.id)}</strong><span>${escapeHtml(item.descricao || '')}${item.tipo === 'recebido' ? `<br><small>Motivo sistemático: ${escapeHtml(item.motivo_sistematico || 'Não informado')}</small>` : item.tipo === 'pendente' ? `<br><small>Motivo selecionado: ${escapeHtml(item.motivo_informado || 'PENDENTE')}</small>` : ''}</span><b>${escapeHtml(({ recebido: 'Recebido', bloqueado: 'Bloqueado', repetido: 'Repetido', pendente: 'Aguardando', desfeito: 'Desfeito', nao_registrado: 'Não registrada' })[item.tipo])}</b>${item.tipo === 'recebido' && !encerrado ? (item.desfazivel ? `<button type="button" class="btn btn-ghost btn-sm" data-desfazer="${escapeHtml(item.leitura_id)}">Desfazer</button>` : '<small>Desfazer indisponível para leitura antiga</small>') : ''}</div>`).join('') : '<p class="empty">Nenhum pacote lido ainda.</p>'}</div><div class="btn-row">${lote.pendente ? '<button class="btn btn-ghost" id="lote-tentar">Tentar novamente leitura pendente</button>' : ''}<button class="btn btn-ghost" id="lote-comprovante" ${contar('recebido') ? '' : 'disabled'}>Abrir comprovante</button>${encerrado ? (!lote.pendente ? '<button class="btn btn-primary" id="lote-reconhecer">Entendi, iniciar novo lote</button>' : '') : '<button class="btn btn-primary" id="lote-encerrar">Encerrar lote</button>'}</div></section>` : ''}</div>`;
    if (!ativo) {
      $('#lote-cabecalho', container).addEventListener('submit', async event => {
        event.preventDefault();
        const informado = $('#lote-motorista', container).value;
        const motorista = motoristas.find(nome => DB.normalizarMotorista(nome) === DB.normalizarMotorista(informado));
        if (!motorista) { toast('Selecione um motorista cadastrado.', 'warn'); return; }
        lote = { usuario: Auth.current().uid, sessao_id: DB.novoIdComprovante(), cabecalho: { motorista, transportadora: $('#lote-transportadora', container).value, cidade: $('#lote-cidade', container).value, data_rota: $('#lote-data', container).value }, leituras: [], pendente: null };
        try {
          const existente = recuperarLote();
          if (existente) { lote = existente; desenhar(container); toast('Já existe um lote ou leitura pendente neste aparelho.', 'warn'); return; }
          await DB.abrirLote(lote.sessao_id, Auth.current());
          salvarLocal();
          localStorage.setItem(chave(), JSON.stringify(lote));
        } catch (erro) { lote = null; toast('Não foi possível iniciar o lote: ' + (erro.message || erro), 'error'); return; }
        desenhar(container);
      });
      return;
    }
    if (encerrado) {
      const reconhecer = $('#lote-reconhecer', container);
      const tentar = $('#lote-tentar', container);
      if (reconhecer) {
        const exibidas = naoReconhecidas(lote);
        reconhecer.onclick = () => {
          exibidas.forEach(item => localStorage.setItem(chaveReconhecimento(lote.sessao_id, item.leitura_id), '1'));
          lote = recuperarLote();
          desenhar(container);
        };
      }
      if (tentar) tentar.onclick = () => { combinarArmazenado(lote); if (lote.pendente) processar(container); else desenhar(container); };
      return;
    }
    Scanner.mount($('#scanner-mount', container), (id, isCurrent, signal, iniciar, aguardar, captura) => receber(id, container, isCurrent, signal, iniciar, aguardar, captura), {
      fila: true,
      iniciar: origem => {
        const captura = { motivo: motivoSelecionado, sessao: lote && lote.sessao_id };
        motivoSelecionado = 'PENDENTE';
        const campo = $('#lote-motivo', container);
        if (campo) campo.value = motivoSelecionado;
        if (origem === 'camera') {
          capturaCamera = captura;
          if (campo) campo.disabled = true;
        }
        return captura;
      },
      rejeitar: (captura, motivo) => toast(motivo === 'invalido' ? 'Código inválido. Motivo não aplicado.' : 'Leitura rejeitada. Motivo não aplicado.', 'warn'),
      finalizarCamera: (captura, entregue, motivo) => {
        if (capturaCamera !== captura) return;
        capturaCamera = null;
        const campo = containerAtual && $('#lote-motivo', containerAtual);
        if (campo) campo.disabled = !lote || !!(lote.pendente && !ocupado);
        if (!entregue) toast(motivo === 'invalido' ? 'Código inválido. Motivo não aplicado.' : 'Câmera encerrada. Motivo não aplicado.', 'warn');
      }
    });
    const entradaNova = $('#scanner-mount input', container);
    if (entradaNova && textoAnterior) entradaNova.value = textoAnterior;
    if (entradaNova && focoAnterior) entradaNova.focus();
    const campoMotivo = $('#lote-motivo', container);
    const focarScanner = () => { const entrada = $('#scanner-mount input', container); if (entrada && !entrada.disabled) entrada.focus(); };
    campoMotivo.value = motivoSelecionado;
    campoMotivo.addEventListener('change', () => { motivoSelecionado = campoMotivo.value; focarScanner(); });
    campoMotivo.addEventListener('blur', evento => {
      motivoSelecionado = campoMotivo.value;
      if (!evento.relatedTarget || evento.relatedTarget === document.body) focarScanner();
    });
    container.querySelectorAll('[data-desfazer]').forEach(botao => botao.addEventListener('click', async () => {
      if (ocupado || !lote) return;
      const atual = lote;
      const leitura = botao.dataset.desfazer;
      const item = atual.leituras.find(valor => valor.leitura_id === leitura);
      if (!item || item.tipo !== 'recebido' || !item.desfazivel) return;
      if (!await confirmDialog(`Desfazer a leitura do pacote ${item.id}?`, { title: 'Desfazer leitura', danger: true })) return;
      combinarArmazenado(atual);
      if (ocupado || lote !== atual || localStorage.getItem(chave() + ':encerrado:' + atual.sessao_id)) { toast('O lote foi encerrado ou está ocupado.', 'warn'); return; }
      ocupado = true;
      botao.disabled = true;
      try {
        await DB.desfazerLeitura(item.id, atual.sessao_id, leitura, Auth.current());
        const linha = atual.leituras.find(valor => valor.leitura_id === leitura);
        linha.tipo = 'desfeito'; linha.descricao = 'Leitura desfeita; pode ser bipado novamente.';
        salvarLocal(atual);
        toast('Leitura desfeita.', 'ok');
      } catch (erro) { toast('Não foi possível desfazer: ' + (erro.message || erro), 'error', 7000); }
      finally { ocupado = false; if (lote === atual) desenhar(container); }
    }));
    $('#lote-encerrar', container).onclick = async () => {
      combinarArmazenado(lote);
      if (ocupado || lote.pendente) { toast('Resolva a leitura pendente antes de encerrar.', 'warn'); return; }
      if (!await confirmDialog(`Resumo: ${contar('recebido')} recebidos, ${contar('bloqueado')} bloqueados e ${contar('repetido')} repetidos. Encerrar lote?`, { title: 'Resumo do lote' })) return;
      combinarArmazenado(lote);
      if (ocupado || lote.pendente) { desenhar(container); toast('Resolva a leitura pendente antes de encerrar.', 'warn'); return; }
      ocupado = true;
      try { await DB.encerrarLote(lote.sessao_id, Auth.current()); }
      catch (erro) { ocupado = false; toast('Não foi possível encerrar o lote: ' + (erro.message || erro), 'error'); return; }
      ocupado = false;
      try { localStorage.setItem(chave() + ':encerrado:' + lote.sessao_id, '1'); } catch (_) { toast('Lote encerrado no servidor; não foi possível atualizar este aparelho.', 'error'); }
      combinarArmazenado(lote);
      if (lote.pendente) toast('Há leituras pendentes após o encerramento. Tente novamente para identificar as não registradas.', 'warn', 7000);
      else lote = recuperarLote();
      desenhar(container);
    };
    $('#lote-comprovante', container).onclick = async () => {
      try {
        const grupos = Receipts.agruparComprovantes(await DB.listComprovantes()).filter(grupo => grupo.sessao_id === lote.sessao_id);
        if (grupos.length) Receipts.abrirComprovante(grupos[0]); else toast('Nenhum comprovante disponível.', 'warn');
      } catch (erro) { toast('Não foi possível carregar o comprovante: ' + (erro.message || erro), 'error'); }
    };
    const tentar = $('#lote-tentar', container);
    if (tentar) tentar.onclick = () => {
      combinarArmazenado(lote);
      if (lote.pendente) processar(container); else desenhar(container);
    };
  }

  async function receber(valor, container, isCurrent, signal, iniciar, aguardar, captura) {
    const id = extrairIdRegistro(valor);
    if (!id || !captura || !lote || captura.sessao !== lote.sessao_id) { toast('Leitura cancelada. Motivo não aplicado.', 'warn'); return; }
    const motivoInformado = captura.motivo;
    combinarArmazenado(lote);
    if (!ocupado && lote.pendente && !(lote.pendente.id === id && lote.pendente.aba_id && lote.pendente.aba_id !== idAba)) { toast('Resolva a leitura pendente antes de continuar. Motivo não aplicado.', 'warn'); return; }
    if (lote.leituras.some(item => item.id === id && item.tipo === 'recebido')) {
      lote.leituras.push({ leitura_id: DB.novoIdComprovante(), id, tipo: 'repetido', descricao: 'Já recebido neste lote; nenhuma alteração.' });
      try { salvarLocal(); } catch (_) { lote.leituras.pop(); toast('Não foi possível salvar o lote neste aparelho. Motivo não aplicado.', 'error'); return; }
      beep(false); toast(`Pacote ${id} já recebido neste lote. Motivo não aplicado.`, 'warn'); if (!ocupado) desenhar(container); return;
    }
    const leituraId = DB.novoIdComprovante();
    const novaPendencia = { id, aba_id: idAba, motivo_sistematico: motivoInformado, comprovante: { id: DB.idComprovanteLote(lote.sessao_id, id), sessao_id: lote.sessao_id, leitura_id: leituraId, reabrir_status: null }, status_anterior: null };
    lote.pendencias ||= {};
    lote.pendencias[leituraId] = novaPendencia;
    if (!ocupado || !lote.pendente) lote.pendente = novaPendencia;
    lote.leituras.push({ leitura_id: leituraId, id, tipo: 'pendente', motivo_informado: motivoInformado, descricao: 'Aguardando confirmação da gravação.' });
    try { salvarLocal(); } catch (_) { lote.leituras.pop(); delete lote.pendencias[leituraId]; if (lote.pendente === novaPendencia) lote.pendente = null; toast('Não foi possível salvar a leitura neste aparelho. Motivo não aplicado.', 'error'); return; }
    if (!ocupado) await processar(container, { isCurrent, signal, iniciar, aguardar });
  }

  async function processar(container, contexto = {}) {
    if (ocupado || !lote.pendente) return;
    const atual = lote;
    const operador = Auth.current();
    const pendenteEmProcesso = atual.pendente;
    ocupado = true;
    let terminar;
    try {
      const pendente = atual.pendente;
      const comprovanteSalvo = await DB.getComprovante(pendente.comprovante.id);
      const estadoLote = await DB.getEstadoLote(atual.sessao_id);
      const encerrado = estadoLote && estadoLote.operador === operador.uid && estadoLote.status === 'encerrado';
      if (comprovanteSalvo || encerrado) {
        terminar = contexto.iniciar ? contexto.iniciar() : Scanner.startSaving();
        if (terminar && Auth.current() && Auth.current().uid === atual.usuario) {
          await gravar(atual, operador);
          if (encerrado && !atual.pendente) localStorage.setItem(chave() + ':encerrado:' + atual.sessao_id, '1');
        } else toast('Leitura pendente de confirmação. Motivo não aplicado a outro pacote.', 'warn');
        return;
      }
      const pacote = await Scanner.medir('getPacote', DB.getPacote(pendente.id));
      if (contexto.isCurrent && !contexto.isCurrent()) { toast('Leitura pendente de confirmação. Motivo não aplicado a outro pacote.', 'warn'); return; }
      const status = pacote && pacote.status;
      if (U.FINALIZADOS.includes(status) && pendente.comprovante.reabrir_status !== status) {
        const confirmar = () => confirmDialog(`O pacote ${pendente.id} está ${status}. Confirmar a reabertura?`, { title: 'Confirmar reabertura', signal: contexto.signal });
        const confirmado = contexto.aguardar ? await contexto.aguardar(confirmar) : await confirmar();
        if (!confirmado || contexto.isCurrent && !contexto.isCurrent()) {
          const item = atual.leituras.find(entrada => entrada.leitura_id === pendente.comprovante.leitura_id);
          item.tipo = 'bloqueado'; item.descricao = 'Reabertura não confirmada.'; atual.pendente = null;
          try { salvarLocal(atual); } catch (_) { item.tipo = 'pendente'; atual.pendente = pendente; }
          toast('Reabertura não confirmada. Motivo não aplicado.', 'warn');
          return;
        }
        pendente.comprovante.reabrir_status = status;
      }
      pendente.status_anterior = status || U.STATUS.EM_ROTA;
      try { salvarLocal(atual); } catch (_) { toast('Não foi possível guardar a confirmação neste aparelho. Motivo não aplicado nesta tentativa; leitura pendente.', 'error'); return; }
      terminar = contexto.iniciar ? contexto.iniciar() : Scanner.startSaving();
      if (!terminar || !Auth.current() || Auth.current().uid !== atual.usuario) { toast('Leitura pendente de confirmação. Motivo não aplicado a outro pacote.', 'warn'); return; }
      await gravar(atual, operador);
    } catch (erro) {
      toast('Leitura pendente de confirmação; motivo não aplicado a outro pacote. Verifique a conexão e tente novamente: ' + (erro.message || erro), 'error', 7000);
    } finally {
      ocupado = false;
      if (terminar) terminar();
      if (lote === atual && container.querySelector('#lote-cabecalho')) {
        combinarArmazenado(atual);
        if (atual.pendente && atual.pendente.comprovante.leitura_id !== pendenteEmProcesso.comprovante.leitura_id) processar(container);
        else desenhar(container);
      }
    }
  }

  async function gravar(atual, operador) {
    const pendente = atual.pendente;
    const dados = { ...atual.cabecalho, id_pacote: pendente.id, status: U.STATUS.NO_PISO, bipado_fisicamente: true, motivo_sistematico: pendente.motivo_sistematico || 'PENDENTE' };
    try {
      const resultado = await DB.registrarFisico(pendente.id, dados, operador, U.STATUS.EM_ROTA, pendente.comprovante);
      const item = atual.leituras.find(entrada => entrada.leitura_id === pendente.comprovante.leitura_id);
      item.tipo = resultado.repetido ? 'repetido' : 'recebido'; item.desfazivel = !resultado.repetido && resultado.desfazivel === true; item.motivo_sistematico = resultado.motivo_sistematico; item.descricao = resultado.repetido ? 'Já recebido neste lote; nenhuma alteração.' : `${resultado.status_anterior || pendente.status_anterior} → ${resultado.status}`;
      atual.pendente = null;
      try { salvarLocal(atual); } catch (_) { atual.pendente = pendente; item.tipo = 'pendente'; item.descricao = 'Gravação enviada; tente novamente para confirmar.'; toast('Não foi possível salvar a confirmação neste aparelho.', 'error'); return; }
      beep(!resultado.repetido); toast(resultado.repetido ? `Pacote ${pendente.id} já recebido neste lote. Motivo não aplicado.` : `Pacote ${pendente.id} → ${resultado.status}.`, resultado.repetido ? 'warn' : 'ok');
    } catch (erro) {
      const item = atual.leituras.find(entrada => entrada.leitura_id === pendente.comprovante.leitura_id);
      if (erro.code === 'lote-encerrado') {
        item.tipo = 'nao_registrado'; item.descricao = 'Não registrada — lote encerrado. Bipe novamente em um novo lote.'; atual.pendente = null;
        try {
          salvarLocal(atual);
          localStorage.setItem(chave() + ':encerrado:' + atual.sessao_id, '1');
        } catch (_) { atual.pendente = pendente; item.tipo = 'pendente'; }
      } else if (erro.code === 'leitura-desfeita') {
        item.tipo = 'desfeito'; item.descricao = 'Leitura já desfeita; bipe novamente.'; atual.pendente = null;
        try { salvarLocal(atual); } catch (_) { atual.pendente = pendente; item.tipo = 'pendente'; }
      } else if (erro.code === 'reabertura-necessaria' || /reservado|devolução aberta/i.test(erro.message || '')) {
        item.tipo = 'bloqueado'; item.descricao = erro.message; atual.pendente = null;
        try { salvarLocal(atual); } catch (_) { atual.pendente = pendente; item.tipo = 'pendente'; }
      }
      const avisoMotivo = atual.pendente ? ' Motivo não aplicado a outro pacote; leitura pendente de confirmação.' : ' Motivo não aplicado.';
      beep(false); toast((erro.code === 'lote-encerrado' ? `Pacote ${pendente.id} não registrado — lote encerrado. Bipe novamente em um novo lote.` : 'Leitura não confirmada: ' + (erro.message || erro)) + avisoMotivo, 'error', 7000);
    }
  }

  window.addEventListener('storage', evento => {
    if (!lote || !containerAtual || !containerAtual.isConnected || !containerAtual.querySelector('#lote-cabecalho') || ocupado || evento.key !== chave() + ':encerrado:' + lote.sessao_id) return;
    combinarArmazenado(lote);
    desenhar(containerAtual);
  });

  Router.register('registro', { render });
})();
