(function () {
  const { $, escapeHtml, toast, beep, confirmDialog } = window.U;
  let saida = null;
  let ocupado = false;
  let sequencia = 0;
  let motoristas = [];
  let containerAtual = null;
  let montagemAtual = 0;
  window.addEventListener('inventariolog:navegacao', () => { montagemAtual++; });
  const montagemValida = (container, montagem) => montagem === montagemAtual && container === containerAtual && container.isConnected && location.hash.split('?')[0] === '#segunda-tentativa';
  const prefixo = () => 'inventariolog:saida:' + Auth.current().uid + ':';
  const chaveSessao = sessao => prefixo() + 'sessao:' + sessao;
  const chaveLeitura = (sessao, leitura) => prefixo() + 'leitura:' + sessao + ':' + leitura;
  const chaveReconhecimento = (sessao, leitura) => prefixo() + 'reconhecida:' + sessao + ':' + leitura;

  function leituras(sessao) {
    const prefixoLeitura = prefixo() + 'leitura:' + sessao + ':';
    const itens = [];
    for (let indice = 0; indice < localStorage.length; indice++) {
      const chave = localStorage.key(indice);
      if (chave && chave.startsWith(prefixoLeitura)) itens.push(JSON.parse(localStorage.getItem(chave)));
    }
    return itens.filter(Boolean).sort((primeiro, segundo) => primeiro.instante - segundo.instante || (primeiro.ordem || 0) - (segundo.ordem || 0));
  }

  function recuperar() {
    const sessoes = [];
    const prefixoSessao = prefixo() + 'sessao:';
    for (let indice = 0; indice < localStorage.length; indice++) {
      const chave = localStorage.key(indice);
      if (chave && chave.startsWith(prefixoSessao)) sessoes.push(JSON.parse(localStorage.getItem(chave)));
    }
    return sessoes.find(item => item && leituras(item.id).some(leitura => leitura.tipo === 'pendente' || leitura.tipo === 'enviado' && leitura.desfazendo || leitura.tipo === 'nao_enviado' && !localStorage.getItem(chaveReconhecimento(item.id, leitura.leitura_id)))) || sessoes.find(item => item && (item.status === 'aberto' || item.status === 'abrindo')) || null;
  }

  function salvarLeitura(item, atual = saida) {
    localStorage.setItem(chaveLeitura(atual.id, item.leitura_id), JSON.stringify(item));
  }

  async function render(container) {
    containerAtual = container;
    const montagem = ++montagemAtual;
    const lista = await DB.listMotoristas();
    if (!montagemValida(container, montagem)) return;
    motoristas = lista;
    try { saida = recuperar(); } catch (_) { toast('Não foi possível recuperar a saída neste aparelho.', 'error'); return; }
    if (saida && saida.status === 'abrindo') {
      const retomada = saida;
      try {
        if (!navigator.locks) throw new Error('Este navegador não permite coordenar a abertura entre abas.');
        await navigator.locks.request(prefixo() + 'abertura', async () => {
          const compartilhada = JSON.parse(localStorage.getItem(chaveSessao(retomada.id)) || 'null');
          if (!compartilhada || compartilhada.status !== 'abrindo') return;
          await DB.abrirLote(retomada.id, Auth.current());
          compartilhada.status = 'aberto';
          localStorage.setItem(chaveSessao(retomada.id), JSON.stringify(compartilhada));
        });
        if (!montagemValida(container, montagem)) return;
        saida = recuperar();
      } catch (erro) { if (montagemValida(container, montagem)) toast('Não foi possível retomar a abertura. Recarregue e tente novamente: ' + (erro.message || erro), 'error', 7000); return; }
    }
    desenhar(container);
  }

  function desenhar(container) {
    const montagem = montagemAtual;
    if (!montagemValida(container, montagem)) return;
    const entradaAnterior = $('#segunda-scanner input', container);
    const textoAnterior = entradaAnterior ? entradaAnterior.value : '';
    const focoAnterior = entradaAnterior && document.activeElement === entradaAnterior;
    const ativa = !!saida;
    const encerrada = ativa && saida.status === 'encerrado';
    const cabecalho = ativa ? saida.cabecalho : {};
    const itens = ativa ? leituras(saida.id) : [];
    const pendente = itens.find(item => item.tipo === 'pendente');
    const pendenteDesfazer = itens.find(item => item.tipo === 'enviado' && item.desfazendo);
    const enviados = itens.filter(item => item.tipo === 'enviado').length;
    container.innerHTML = `<div class="recebimento"><div class="recebimento-cabecalho"><div class="recebimento-indice">SAÍDA · OPERAÇÃO</div><h2 class="page-title">Nova Tentativa em lote</h2><p class="muted">Configure a saída uma vez e envie os pacotes em sequência.</p></div>
      <section class="card"><div class="recebimento-indice">01 · IDENTIFICAÇÃO</div><h3>Dados da saída</h3><form id="segunda-dados"><div class="recebimento-campos">
      <label>Motorista <input id="segunda-motorista" list="segunda-motoristas" placeholder="Busque ou selecione" autocomplete="off" value="${escapeHtml(cabecalho.motorista || '')}" ${ativa ? 'disabled' : 'required'}><datalist id="segunda-motoristas">${motoristas.map(nome => `<option value="${escapeHtml(nome)}"></option>`).join('')}</datalist></label>
      <label>Data da rota <input id="segunda-data" type="date" value="${escapeHtml(cabecalho.data_rota || U.todayISO())}" ${ativa ? 'disabled' : 'required'}></label>
      <label>Transportadora <select id="segunda-transp" ${ativa ? 'disabled' : 'required'}><option value="">Selecione</option>${U.TRANSPORTADORAS.map(nome => `<option ${nome === cabecalho.transportadora ? 'selected' : ''}>${escapeHtml(nome)}</option>`).join('')}</select></label>
      <label>Rota (opcional) <input id="segunda-rota" value="${escapeHtml(cabecalho.rota || '')}" ${ativa ? 'disabled' : ''}></label>
      <label>Observação (opcional) <textarea id="segunda-observacao" ${ativa ? 'disabled' : ''}>${escapeHtml(cabecalho.observacao || '')}</textarea></label></div>
      ${!motoristas.length ? '<p class="muted">Peça ao Supervisor para cadastrar motoristas.</p>' : ''}${ativa ? '<p class="muted small">Saída em andamento</p>' : `<div class="btn-row"><button class="btn btn-primary" type="submit" ${motoristas.length ? '' : 'disabled'}>Iniciar saída</button></div>`}</form></section>
      <section class="card"><div class="recebimento-indice">02 · LEITURA CONTÍNUA</div><h3>Bipar pacotes</h3>${ativa && !encerrada ? '<p class="muted small">Bipe com leitor USB, digite ou use a câmera.</p><div id="segunda-scanner"></div>' : '<p class="muted small">Inicie a saída para habilitar a leitura.</p>'}</section>
      ${ativa ? `<section class="card"><h3>Enviados nesta sessão <span class="pill-count" id="segunda-count">${enviados}</span></h3><div class="recebimento-lista" id="segunda-list">${itens.length ? itens.slice().reverse().map(item => `<div class="recebimento-item"><strong>${escapeHtml(item.id)}</strong><span>${escapeHtml(item.descricao || '')}</span><b>${escapeHtml(({ enviado: 'Enviado', recusado: 'Recusado', repetido: 'Já enviado', pendente: 'Aguardando', nao_enviado: 'Não enviada — saída encerrada', desfeito: 'Desfeito' })[item.tipo])}</b>${item.tipo === 'enviado' && item.desfazendo ? `<button type="button" class="btn btn-ghost" data-desfazer="${escapeHtml(item.leitura_id)}">Confirmar desfazer pendente</button>` : item.tipo === 'enviado' && !encerrada ? (item.desfazivel ? `<button type="button" class="btn btn-ghost" data-desfazer="${escapeHtml(item.leitura_id)}">Desfazer</button>` : '<span class="muted small">Desfazer indisponível para saída antiga</span>') : ''}</div>`).join('') : '<p class="empty">Nenhum pacote enviado ainda.</p>'}</div><div class="btn-row">${pendente ? '<button type="button" class="btn btn-ghost" id="segunda-retry">Tentar novamente leitura pendente</button>' : ''}${encerrada ? (!pendente && !pendenteDesfazer ? '<button type="button" class="btn btn-primary" id="segunda-reconhecer">Entendi, iniciar nova saída</button>' : '') : '<button type="button" class="btn btn-primary" id="segunda-encerrar">Encerrar saída</button>'}</div></section>` : ''}</div>`;
    if (!ativa) {
      $('#segunda-dados', container).addEventListener('submit', async evento => {
        evento.preventDefault();
        if (ocupado) return;
        const motorista = motoristas.find(nome => DB.normalizarMotorista(nome) === DB.normalizarMotorista($('#segunda-motorista', container).value));
        if (!motorista) { toast('Selecione um motorista cadastrado.', 'warn'); return; }
        const atual = { id: DB.novoIdComprovante(), status: 'aberto', cabecalho: { motorista, data_rota: $('#segunda-data', container).value, transportadora: $('#segunda-transp', container).value, rota: $('#segunda-rota', container).value.trim(), observacao: $('#segunda-observacao', container).value.trim() } };
        ocupado = true;
        let abriu = false;
        try {
          if (!navigator.locks) throw new Error('Este navegador não permite coordenar a abertura entre abas.');
          await navigator.locks.request(prefixo() + 'abertura', async () => {
            if (recuperar()) { if (montagemValida(container, montagem)) toast('Já existe uma saída ou leitura pendente neste aparelho. Recarregue para retomá-la.', 'warn', 7000); return; }
            atual.status = 'abrindo';
            localStorage.setItem(chaveSessao(atual.id), JSON.stringify(atual));
            await DB.abrirLote(atual.id, Auth.current());
            atual.status = 'aberto';
            localStorage.setItem(chaveSessao(atual.id), JSON.stringify(atual));
            if (montagemValida(container, montagem)) { saida = atual; abriu = true; }
          });
          if (abriu && montagemValida(container, montagem)) desenhar(container);
        } catch (erro) { if (montagemValida(container, montagem)) toast('Não foi possível iniciar a saída: ' + (erro.message || erro), 'error'); }
        finally { ocupado = false; }
      });
      return;
    }
    container.querySelectorAll('[data-desfazer]').forEach(botao => {
      botao.onclick = async () => {
        const atual = saida;
        const item = leituras(atual.id).find(leitura => leitura.leitura_id === botao.dataset.desfazer);
        if (!item || item.tipo !== 'enviado' || ocupado) return;
        if (!item.desfazendo && !await confirmDialog(`Desfazer a saída do pacote ${item.id}?`, { title: 'Desfazer saída' })) return;
        if (!montagemValida(container, montagem) || ocupado || saida !== atual) return;
        ocupado = true;
        item.desfazendo = true;
        try {
          salvarLeitura(item, atual);
          await DB.desfazerTentativa(item.id, atual.id, item.leitura_id, Auth.current());
          item.tipo = 'desfeito'; item.descricao = 'Saída desfeita.'; item.desfazendo = false;
          salvarLeitura(item, atual);
          toast(`Saída do pacote ${item.id} desfeita.`, 'ok');
        } catch (erro) {
          const mensagem = erro.message || String(erro);
          if (/alterado após|encerrada ou indisponível|associado a|reservado|indisponível para saída antiga|não está mais ativa/i.test(mensagem)) {
            item.desfazendo = false;
            try { salvarLeitura(item, atual); } catch (_) {}
          }
          toast('Não foi possível confirmar o desfazer: ' + mensagem, 'error', 7000);
        } finally {
          ocupado = false;
          if (montagemValida(container, montagem) && saida && saida.id === atual.id) {
            const compartilhada = JSON.parse(localStorage.getItem(chaveSessao(atual.id)) || 'null');
            if (compartilhada) saida = compartilhada;
            if (leituras(atual.id).some(leitura => leitura.tipo === 'pendente')) processar(container);
            else desenhar(container);
          }
        }
      };
    });
    if (encerrada && !pendente) {
      const reconhecer = $('#segunda-reconhecer', container);
      if (reconhecer) reconhecer.onclick = () => {
        itens.filter(item => item.tipo === 'nao_enviado').forEach(item => localStorage.setItem(chaveReconhecimento(saida.id, item.leitura_id), '1'));
        saida = recuperar();
        desenhar(container);
      };
      return;
    }
    if (!encerrada) Scanner.mount($('#segunda-scanner', container), (id, isCurrent, signal, iniciar, aguardar, captura) => receber(id, container, isCurrent, iniciar, captura), {
      fila: true,
      iniciar: () => ({ sessao: saida && saida.id }),
      rejeitar: () => {},
      finalizarCamera: () => {}
    });
    const entradaNova = $('#segunda-scanner input', container);
    if (entradaNova && textoAnterior) entradaNova.value = textoAnterior;
    if (entradaNova && focoAnterior) entradaNova.focus();
    const retry = $('#segunda-retry', container);
    if (retry) retry.onclick = () => processar(container);
    const encerrar = $('#segunda-encerrar', container);
    if (encerrar) encerrar.onclick = async () => {
      if (ocupado || leituras(saida.id).some(item => item.tipo === 'pendente' || item.desfazendo)) { toast('Resolva a leitura ou desfazer pendente antes de encerrar.', 'warn'); return; }
      const atual = saida;
      if (!await confirmDialog(`Encerrar saída com ${enviados} pacote(s) enviado(s)?`, { title: 'Encerrar saída' })) return;
      if (!montagemValida(container, montagem)) return;
      if (ocupado || saida !== atual || leituras(atual.id).some(item => item.tipo === 'pendente' || item.desfazendo)) { toast('Resolva a leitura ou desfazer pendente antes de encerrar.', 'warn'); return; }
      ocupado = true;
      try {
        await DB.encerrarLote(atual.id, Auth.current());
        atual.status = 'encerrado';
        localStorage.setItem(chaveSessao(atual.id), JSON.stringify(atual));
        if (montagemValida(container, montagem)) { saida = recuperar(); desenhar(container); }
      } catch (erro) { if (montagemValida(container, montagem)) toast('Não foi possível encerrar a saída: ' + (erro.message || erro), 'error'); }
      finally { ocupado = false; }
    };
  }

  async function receber(id, container, isCurrent, iniciar, captura) {
    if (!saida || !captura || captura.sessao !== saida.id) { toast('Saída indisponível; bipe novamente.', 'warn'); return; }
    const atual = saida;
    const itens = leituras(atual.id);
    if (!ocupado && itens.some(item => item.tipo === 'pendente')) { toast('Resolva a leitura pendente antes de continuar.', 'warn'); return; }
    const item = { id, leitura_id: DB.novoIdComprovante(), instante: Date.now(), ordem: ++sequencia, tipo: 'pendente', descricao: 'Aguardando confirmação da saída.' };
    if (itens.some(leitura => leitura.id === id && leitura.tipo === 'enviado')) {
      item.tipo = 'repetido'; item.descricao = 'Pacote já enviado nesta saída.';
      try { salvarLeitura(item, atual); } catch (_) { toast('Não foi possível guardar a leitura neste aparelho.', 'error'); return; }
      beep(false); toast('Pacote já enviado nesta saída.', 'warn'); if (!ocupado) desenhar(container); return;
    }
    try { salvarLeitura(item, atual); } catch (_) { toast('Não foi possível guardar a leitura neste aparelho.', 'error'); return; }
    if (!ocupado) await processar(container, { item, isCurrent, iniciar });
  }

  async function processar(container, contexto = {}) {
    if (ocupado || !saida) return;
    const atual = saida;
    const item = contexto.item || leituras(atual.id).find(leitura => leitura.tipo === 'pendente');
    if (!item) return;
    const terminar = contexto.iniciar ? contexto.iniciar() : Scanner.startSaving();
    if (!terminar) { toast('Leitura pendente; tente novamente.', 'warn'); return; }
    ocupado = true;
    try {
      const resultado = await DB.registrarTentativa(item.id, { ...atual.cabecalho, sessao_id: atual.id, leitura_id: item.leitura_id }, Auth.current());
      item.tipo = resultado.desfeito ? 'desfeito' : resultado.repetido ? 'repetido' : 'enviado';
      item.desfazivel = resultado.desfazivel === true;
      item.descricao = resultado.desfeito ? 'Saída já desfeita.' : resultado.repetido ? 'Pacote já enviado nesta saída.' : `Enviado para ${resultado.tentativa_numero}ª tentativa.`;
      try { salvarLeitura(item, atual); }
      catch (_) { item.tipo = 'pendente'; throw new Error('Não foi possível salvar a confirmação neste aparelho.'); }
      beep(!resultado.repetido); toast(resultado.repetido ? 'Pacote já enviado nesta saída.' : `Pacote ${item.id} enviado para ${resultado.tentativa_numero}ª tentativa.`, resultado.repetido ? 'warn' : 'ok');
    } catch (erro) {
      const mensagem = erro.message || String(erro);
      if (erro.code === 'saida-encerrada' || /não encontrado|reservado|devolução aberta|limite de 3 tentativas|somente pacotes|número de tentativas inválido|motorista.*cadastrado/i.test(mensagem)) {
        item.tipo = erro.code === 'saida-encerrada' ? 'nao_enviado' : 'recusado'; item.descricao = erro.code === 'saida-encerrada' ? 'Não enviada — saída encerrada. Bipe novamente em uma nova saída.' : mensagem;
        try { salvarLeitura(item, atual); } catch (_) { item.tipo = 'pendente'; }
      }
      beep(false); toast(item.tipo === 'pendente' ? 'Saída pendente de confirmação. Verifique a conexão e tente novamente.' : 'Pacote recusado: ' + mensagem, 'error', 7000);
    } finally {
      ocupado = false;
      terminar();
      if (saida && saida.id === atual.id && container === containerAtual && location.hash.split('?')[0] === '#segunda-tentativa') {
        try {
          const compartilhada = JSON.parse(localStorage.getItem(chaveSessao(atual.id)) || 'null');
          if (compartilhada) saida = compartilhada;
        } catch (_) { toast('Não foi possível atualizar a saída neste aparelho.', 'error'); }
        const proximo = leituras(atual.id).find(leitura => leitura.tipo === 'pendente');
        if (item.tipo !== 'pendente' && proximo) processar(container);
        else desenhar(container);
      }
    }
  }

  window.addEventListener('storage', evento => {
    if (!saida || ocupado || !containerAtual || !containerAtual.isConnected || location.hash.split('?')[0] !== '#segunda-tentativa' || !evento.key || !evento.key.startsWith(prefixo())) return;
    const entrada = $('#segunda-scanner input', containerAtual);
    if (entrada && entrada.value || document.querySelector('.camera-overlay') || Scanner.isSaving()) return;
    try {
      const compartilhada = JSON.parse(localStorage.getItem(chaveSessao(saida.id)) || 'null');
      if (!compartilhada) { toast('A saída desta aba não está mais disponível. Recarregue a página.', 'warn'); return; }
      saida = compartilhada;
      desenhar(containerAtual);
    } catch (_) { toast('Não foi possível atualizar a saída neste aparelho.', 'error'); }
  });

  Router.register('segunda-tentativa', { render });
})();
