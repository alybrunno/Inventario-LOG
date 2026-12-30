(function () {
  const { $, el, escapeHtml, toast, beep, statusBadge, normalizeId } = window.U;
  const S = U.STATUS;
  const hoje = () => {
    const data = new Date();
    return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}-${String(data.getDate()).padStart(2, '0')}`;
  };

  async function render(container) {
    const motoristas = await DB.listMotoristas();
    const sessao = [];
    let sequencia = 0;
    container.innerHTML = `<h2 class="page-title">Nova Tentativa</h2>
      <div class="row"><div class="card"><h3>Bipar pacote</h3><div id="segunda-scanner"></div></div>
      <div class="card"><h3>Saída para nova tentativa</h3><div id="segunda-form"><p class="empty">Bipe um pacote No Piso para começar.</p></div></div></div>
      <div class="card"><h3>Enviados nesta sessão <span class="pill-count" id="segunda-count">0</span></h3><div id="segunda-list"><p class="empty">Nenhum pacote enviado ainda.</p></div></div>`;

    Scanner.mount($('#segunda-scanner', container), async (id, isCurrent) => {
      id = normalizeId(id);
      if (!id) return;
      const atual = ++sequencia;
      const area = $('#segunda-form', container);
      area.innerHTML = '<p class="empty">Consultando pacote...</p>';
      try {
        const pacote = await Scanner.medir('getPacote', DB.getPacote(id));
        if (atual !== sequencia || !isCurrent()) return;
        if (!pacote) {
          area.innerHTML = '<p>Pacote não encontrado.</p>';
          beep(false);
          return;
        }
        if (pacote.reserva_ativa) { area.innerHTML = '<p>Pacote reservado em outro grupo; não é possível registrar saída.</p>'; beep(false); return; }
        const numeroAtual = U.tentativasRealizadas(pacote);
        if (numeroAtual >= 3) {
          area.innerHTML = `<p><b>Pacote:</b> ${escapeHtml(id)} ${statusBadge(pacote.status)}</p><div class="aviso-devolucao" role="alert">Limite de 3 tentativas atingido — enviar para devolução<br><span class="badge badge-devolucao">Enviar para devolução</span></div><p>Tentativas: ${escapeHtml(pacote.tentativa_numero)}</p>`;
          beep(false);
          return;
        }
        if (!Number.isInteger(numeroAtual) || numeroAtual < 1) {
          area.innerHTML = '<p>Número de tentativas inválido no cadastro.</p>';
          beep(false);
          return;
        }
        if (![S.NO_PISO, S.PARA_3TENT].includes(pacote.status)) {
          area.innerHTML = '<p>Somente pacotes No Piso ou Para 3ª tentativa podem sair para nova tentativa.</p>';
          beep(false);
          return;
        }
        const numero = numeroAtual + 1;
        area.innerHTML = `<p><b>Pacote:</b> ${escapeHtml(id)} ${statusBadge(pacote.status)}</p><p><b>Próxima saída: ${numero}ª tentativa</b></p><form id="segunda-dados">
          <label>Motorista <input id="segunda-motorista" list="segunda-motoristas" placeholder="Busque ou selecione" autocomplete="off" required /><datalist id="segunda-motoristas">${motoristas.map(nome => `<option value="${escapeHtml(nome)}"></option>`).join('')}</datalist></label>${motoristas.length ? '' : '<p class="muted">Peça ao Supervisor para cadastrar motoristas.</p>'}
          <label>Data da rota <input id="segunda-data" type="date" required value="${hoje()}" /></label>
          <label>Transportadora <select id="segunda-transp" required><option value="">Selecione</option>${U.TRANSPORTADORAS.map(transportadora => `<option value="${escapeHtml(transportadora)}">${escapeHtml(transportadora)}</option>`).join('')}</select></label>
          <label>Rota (opcional) <input id="segunda-rota" /></label>
          <label>Observação (opcional) <textarea id="segunda-observacao"></textarea></label>
          <button class="btn btn-primary btn-block" type="submit">Confirmar saída para ${numero}ª tentativa</button></form>`;
        const form = $('#segunda-dados', area);
        $('#segunda-transp', form).value = U.TRANSPORTADORAS.includes(pacote.transportadora) ? pacote.transportadora : '';
        form.addEventListener('submit', async event => {
          event.preventDefault();
          const botao = form.querySelector('button');
          if (botao.disabled) return;
          const motorista = motoristas.find(nome => DB.normalizarMotorista(nome) === DB.normalizarMotorista($('#segunda-motorista', form).value));
          if (!motorista) { toast('Selecione um motorista cadastrado.', 'warn'); return; }
          const finishSaving = Scanner.startSaving();
          if (!finishSaving) return;
          botao.disabled = true;
          try {
            const salvo = await DB.registrarTentativa(id, { tentativa_numero: numero, motorista, data_rota: $('#segunda-data', form).value, transportadora: $('#segunda-transp', form).value, rota: $('#segunda-rota', form).value, observacao: $('#segunda-observacao', form).value }, Auth.current());
            const instante = new Date();
            sessao.push({ ...salvo, ultima_tentativa_em: instante, [numero === 2 ? 'segunda_tentativa_em' : 'terceira_tentativa_em']: instante });
            $('#segunda-count', container).textContent = sessao.length;
            const lista = $('#segunda-list', container);
            lista.innerHTML = '';
            sessao.forEach(item => {
              const linha = el('div', { class: 'list-item' });
              linha.innerHTML = `${U.pacoteDetalhes(item)} <span class="grow">${escapeHtml(item.motorista)}</span> ${statusBadge(item.status)}`;
              lista.appendChild(linha);
            });
            if (atual === sequencia) area.innerHTML = '<p class="empty">Bipe o próximo pacote.</p>';
            beep(true); toast(`Pacote ${id} enviado para ${numero}ª tentativa.`, 'ok');
          } catch (e) { beep(false); toast('Erro ao registrar saída: ' + (e.message || e), 'error'); }
          finally { botao.disabled = false; finishSaving(); }
        });
      } catch (e) {
        if (atual === sequencia && isCurrent()) area.innerHTML = `<p>Erro ao consultar pacote: ${escapeHtml(e.message || e)}</p>`;
      }
    });
  }

  Router.register('segunda-tentativa', { render });
})();
