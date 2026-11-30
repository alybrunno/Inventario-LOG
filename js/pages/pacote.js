(function () {
  const { escapeHtml, pacoteCampos, normalizeId } = window.U;

  async function render(container, params) {
    if (!Auth.current()) return;
    const id = normalizeId(params.get('id'));
    container.innerHTML = `<button type="button" class="btn btn-ghost" id="pacote-voltar">← Voltar</button><h2 class="page-title">Histórico do pacote ${escapeHtml(id || 'não informado')}</h2><div class="card" id="pacote-atual"><p class="empty">Carregando estado atual...</p></div><div class="card" id="pacote-historico"><p class="empty">Carregando movimentações...</p></div>`;
    container.querySelector('#pacote-voltar').addEventListener('click', () => Router.back());
    const atual = container.querySelector('#pacote-atual');
    const historico = container.querySelector('#pacote-historico');
    if (!id || id.includes('/')) {
      atual.innerHTML = '<h3>Estado atual</h3><p>Informe um ID de pacote válido.</p>';
      historico.innerHTML = '<h3>Movimentações registradas</h3><p>Não foi possível consultar sem um ID válido.</p>';
      return;
    }
    const ativo = () => Auth.current() && location.hash.split('?')[0] === '#pacote' && new URLSearchParams(location.hash.split('?').slice(1).join('?')).get('id') === id;
    const pacotePromise = DB.getPacote(id);
    const eventosPromise = DB.historicoPacote(id);
    const [pacoteResultado, eventosResultado] = await Promise.allSettled([pacotePromise, eventosPromise]);
    if (!ativo()) return;
    if (pacoteResultado.status === 'rejected') {
      atual.innerHTML = `<h3>Estado atual</h3><p>Erro ao consultar: ${escapeHtml((pacoteResultado.reason && pacoteResultado.reason.message) || pacoteResultado.reason || 'Erro desconhecido')}</p>`;
    } else if (!pacoteResultado.value) {
      atual.innerHTML = '<h3>Estado atual</h3><p>Pacote não encontrado ou excluído. Movimentações registradas continuam abaixo.</p>';
    } else {
      const pacote = pacoteResultado.value;
      if (eventosResultado.status === 'fulfilled') {
        const fisico = eventosResultado.value.find(ev => ev.tipo === 'registro_fisico' && ev.id_pacote === id);
        if (fisico) pacote._registroFisico = { nome: fisico.operador_nome, uid: fisico.operador };
      } else pacote._registroFisico = { nome: 'Consulta indisponível', uid: 'Consulta indisponível' };
      atual.innerHTML = `<h3>Estado atual</h3><p class="muted small">Dados atuais, não um retrato de eventos anteriores.</p><div class="pacote-dados">${pacoteCampos(pacote).map(([label, valor]) => `<div><b>${escapeHtml(label)}:</b> ${escapeHtml(valor)}</div>`).join('')}</div>`;
    }
    if (eventosResultado.status === 'rejected') {
      historico.innerHTML = `<h3>Movimentações registradas</h3><p>Erro ao consultar histórico: ${escapeHtml((eventosResultado.reason && eventosResultado.reason.message) || eventosResultado.reason || 'Erro desconhecido')}</p>`;
      return;
    }
    const eventos = eventosResultado.value;
    const texto = valor => valor === null || valor === undefined || valor === '' ? 'Não informado' : String(valor);
    const data = valor => {
      if (!valor) return 'Não informado';
      const instante = typeof valor.toDate === 'function' ? valor.toDate() : new Date(valor);
      return Number.isNaN(instante.getTime()) ? 'Não informado' : instante.toLocaleString('pt-BR');
    };
    historico.innerHTML = `<h3>Movimentações registradas</h3><p class="muted small">Mais recentes primeiro. Importações antigas podem não identificar os pacotes; não são reconstruídas a partir do estado atual.</p>${eventos.length ? eventos.map(ev => `<article class="pacote-evento"><h4>${escapeHtml(texto(ev.tipo))}</h4><div><b>Data/hora:</b> ${escapeHtml(data(ev.data_hora))}</div><div><b>Operador:</b> ${escapeHtml(texto(ev.operador_nome))} · <b>UID:</b> ${escapeHtml(texto(ev.operador))}</div><div><b>Status anterior:</b> ${escapeHtml(texto(ev.status_anterior))}</div><div><b>Status novo:</b> ${escapeHtml(texto(ev.status_novo))}</div><div><b>Detalhes registrados:</b></div><pre>${escapeHtml(ev.detalhes == null ? 'Não informado' : JSON.stringify(ev.detalhes, null, 2))}</pre></article>`).join('') : '<p class="empty">Nenhuma movimentação identificada para este pacote.</p>'}`;
  }

  Router.register('pacote', { render });
})();
