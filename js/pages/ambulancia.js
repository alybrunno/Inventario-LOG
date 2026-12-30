(function () {
  const { $, el, escapeHtml, toast, beep, normalizeId, confirmDialog } = U;

  async function render(container) {
    container.innerHTML = `<h2 class="page-title">Ambulância</h2><div class="btn-row"><button class="btn btn-primary" id="amb-nova">+ Nova Ambulância</button></div><div class="card"><h3>Ambulâncias</h3><div id="amb-lista"><p class="empty">Carregando...</p></div></div>`;
    const nova = $('#amb-nova', container);
    nova.hidden = !!Auth.isLeitor();
    nova.addEventListener('click', () => { if (!Auth.isLeitor()) criar(container); });
    await listar(container);
  }

  async function listar(container) {
    const lista = $('#amb-lista', container);
    try {
      const grupos = await DB.listAmbulancias();
      lista.innerHTML = '';
      if (!grupos.length) { lista.innerHTML = '<p class="empty">Nenhuma Ambulância cadastrada.</p>'; return; }
      grupos.forEach(grupo => {
        const item = el('div', { class: 'list-item' });
        const estado = { aguardando_retirada: U.STATUS.AGUARDANDO_RETIRADA, finalizando: 'Finalização pendente', expedida: 'Expedida' }[grupo.status] || grupo.status;
        item.innerHTML = `<div class="grow"><b>${escapeHtml(grupo.nome)}</b><div class="muted small">${escapeHtml(grupo.motorista)} · ${escapeHtml(U.fmtDate(grupo.data_saida))} · ${(grupo.itens || []).length} pacote(s) · ${escapeHtml(estado)}</div></div>`;
        const botao = el('button', { class: 'btn btn-ghost btn-sm', text: grupo.status === 'aguardando_retirada' ? 'Conferir' : grupo.status === 'finalizando' ? 'Retomar finalização' : 'Consultar' });
        botao.addEventListener('click', () => conferir(container, grupo));
        item.appendChild(botao);
        if (grupo.status === 'aguardando_retirada' && (Auth.isOperador() || Auth.isSupervisor())) {
          const adicionar = el('button', { class: 'btn btn-ghost btn-sm', text: 'Incluir pacote' });
          adicionar.addEventListener('click', () => incluir(container, grupo));
          item.appendChild(adicionar);
        }
        if (grupo.exclusao_restrita === true && Auth.canDelete()) {
          const apagar = el('button', { class: 'btn btn-danger btn-sm', text: 'Apagar' });
          apagar.addEventListener('click', async () => {
            if (!Auth.requireDelete()) return;
            if (!await confirmDialog('Apagar esta Ambulância? Status e reservas dos pacotes NÃO serão revertidos automaticamente.', { title: 'Apagar Ambulância', danger: true })) return;
            try {
              await DB.deleteDevolucao(grupo.id);
              await DB.addHistorico({ tipo: 'exclusao', operador: Auth.current().uid, detalhes: { alvo: 'ambulancia', id: grupo.id } });
              toast('Ambulância apagada.', 'ok');
              await listar(container);
            } catch (e) { toast('Não foi possível apagar: ' + (e.message || e), 'error'); }
          });
          item.appendChild(apagar);
        }
        lista.appendChild(item);
      });
    } catch (e) { lista.innerHTML = `<p class="empty">Não foi possível carregar as Ambulâncias: ${escapeHtml(e.message || e)}</p>`; }
  }

  function incluir(container, grupo) {
    if (!Auth.isOperador() && !Auth.isSupervisor()) return;
    const body = el('div');
    body.innerHTML = `<p>Inclua um pacote cadastrado por vez em <b>${escapeHtml(grupo.nome)}</b>.</p><p class="muted small">A rota aprovada não será recalculada; o pacote incluído não aparecerá no roteiro original.</p><label>ID do pacote <input id="amb-incluir-id" autocomplete="off" maxlength="200"></label><p id="amb-incluir-mensagem" role="status"></p>`;
    let ocupada = false;
    const input = $('#amb-incluir-id', body);
    const mensagem = $('#amb-incluir-mensagem', body);
    U.modal({ title: 'Incluir pacote — ' + grupo.nome, body, canClose: () => !ocupada, actions: [
      { label: 'Fechar', class: 'btn-ghost' },
      { label: 'Incluir pacote', class: 'btn-primary', keepOpen: true, onClick: async () => {
        if (ocupada || (!Auth.isOperador() && !Auth.isSupervisor())) return false;
        ocupada = true;
        mensagem.textContent = 'Incluindo...';
        try {
          const pacoteId = normalizeId(input.value);
          await DB.incluirPacoteAmbulancia(grupo.id, pacoteId, Auth.current());
          mensagem.textContent = 'Pacote ' + pacoteId + ' incluído.';
          input.value = '';
          await listar(container);
        } catch (e) { mensagem.textContent = e.message || String(e); }
        finally { ocupada = false; }
        return false;
      } }
    ] });
    input.focus();
  }

  async function criar(container) {
    if (!Auth.isOperador() && !Auth.isSupervisor()) return;
    const id = U.uid('AMB-');
    const pacotes = new Map();
    let ocupada = false;
    let pendente = null;
    const body = el('div');
    let motoristas;
    try { motoristas = await DB.listMotoristas(); } catch (erro) { toast('Não foi possível carregar os motoristas: ' + (erro.message || erro), 'error'); return; }
    body.innerHTML = `<label>Nome da Ambulância <input id="amb-nome" required></label><label>Motorista <input id="amb-motorista" list="amb-motoristas" placeholder="Busque ou selecione" autocomplete="off" required><datalist id="amb-motoristas">${motoristas.map(nome => `<option value="${escapeHtml(nome)}"></option>`).join('')}</datalist></label>${motoristas.length ? '' : '<p class="muted">Peça ao Supervisor para cadastrar motoristas.</p>'}<label>Data de saída <input id="amb-data" type="date" required></label><div id="amb-scanner"></div><h4>Pacotes</h4><div id="amb-itens"></div>`;
    function desenhar() {
      const area = $('#amb-itens', body);
      area.innerHTML = '';
      if (!pacotes.size) { area.innerHTML = '<p class="empty">Nenhum pacote adicionado.</p>'; return; }
      pacotes.forEach((pacote, pacoteId) => {
        const item = el('div', { class: 'list-item' });
        item.innerHTML = `<span class="grow">${escapeHtml(pacoteId)} ${U.statusBadge(pacote.status)}${U.tentativasRealizadas(pacote) >= 3 ? '<span class="badge badge-devolucao">Deveria ir para devolução</span>' : ''}</span>`;
        const remover = el('button', { class: 'btn btn-ghost btn-sm', text: 'Remover' });
        remover.addEventListener('click', () => { if (!pendente && (Auth.isOperador() || Auth.isSupervisor())) { pacotes.delete(pacoteId); desenhar(); } });
        item.appendChild(remover); area.appendChild(item);
      });
    }
    let leituraAtiva = null;
    Scanner.mount($('#amb-scanner', body), async (valor, isCurrent, signal) => {
      if (!Auth.isOperador() && !Auth.isSupervisor()) return;
      const pacoteId = normalizeId(valor);
      if (pendente || ocupada) return;
      if (pacotes.has(pacoteId)) { toast('Pacote já incluído.', 'warn'); beep(false); return; }
      ocupada = true;
      const leitura = {};
      leituraAtiva = leitura;
      const liberar = () => { if (leituraAtiva === leitura) { leituraAtiva = null; ocupada = false; } };
      signal.addEventListener('abort', liberar, { once: true });
      try {
        const pacote = await Scanner.medir('getPacote', DB.getPacote(pacoteId));
        if (!isCurrent() || (!Auth.isOperador() && !Auth.isSupervisor())) return;
        if (!pacote) throw new Error('Pacote não cadastrado.');
        if (pacote.reserva_ativa) throw new Error('Pacote já reservado em outro grupo.');
        if (U.FINALIZADOS.includes(pacote.status)) throw new Error('Pacote já finalizado.');
        const abertas = await Scanner.medir('indice', DB.gruposAbertosPorPacote([pacoteId]));
        if (!isCurrent() || (!Auth.isOperador() && !Auth.isSupervisor())) return;
        if (abertas.has(pacoteId)) throw new Error('Pacote pertence a uma devolução aberta.');
        const tentativas = U.tentativasRealizadas(pacote);
        pacotes.set(pacoteId, pacote); desenhar(); Scanner.trace('incluido');
        if (tentativas >= 3) { beep(false); toast('Atenção: este pacote deveria ir para devolução. A inclusão é permitida como exceção.', 'warn', 7000); }
        else beep(true);
      } catch (e) { if (isCurrent()) { beep(false); toast(e.message || String(e), 'error'); } }
      finally { signal.removeEventListener('abort', liberar); liberar(); }
    });
    desenhar();
    U.modal({ title: 'Nova Ambulância', body, wide: true, canClose: () => !Scanner.isSaving(), actions: [
      { label: 'Cancelar', class: 'btn-ghost', onClick: () => Scanner.stop() },
      { label: 'Criar Ambulância', class: 'btn-primary', keepOpen: true, onClick: async close => {
        if (!Auth.isOperador() && !Auth.isSupervisor()) return false;
        if (ocupada) return false;
        if (!pendente) {
          const motorista = motoristas.find(nome => DB.normalizarMotorista(nome) === DB.normalizarMotorista($('#amb-motorista', body).value));
          if (!motorista) { toast('Selecione um motorista cadastrado.', 'warn'); return false; }
          pendente = { id, nome: $('#amb-nome', body).value.trim(), motorista, data_saida: $('#amb-data', body).value, pacotes: [...pacotes.keys()] };
        }
        if (!pendente.nome || !pendente.motorista || !pendente.data_saida || !pendente.pacotes.length) { pendente = null; toast('Informe nome, motorista, data de saída e pacotes.', 'warn'); return false; }
        const finishSaving = Scanner.startSaving();
        if (!finishSaving) return false;
        ocupada = true;
        try { await DB.criarAmbulancia(pendente, Auth.current()); await Scanner.stop(); close(); toast('Ambulância criada; pacotes aguardam retirada.', 'ok'); await listar(container); }
        catch (e) { toast('Não foi possível criar. Tente novamente com os mesmos dados ou consulte a lista: ' + (e.message || e), 'error', 9000); }
        finally { ocupada = false; finishSaving(); }
        return false;
      } }
    ] });
  }

  async function conferir(container, grupo) {
    const ids = (grupo.itens || []).map(item => item.id);
    const conferidos = new Set(grupo.pacotes_conferidos || []);
    const body = el('div');
    const aberto = grupo.status === 'aguardando_retirada';
    body.innerHTML = `<p>${escapeHtml(grupo.nome)} · ${escapeHtml(grupo.motorista)} · ${escapeHtml(U.fmtDate(grupo.data_saida))}</p>${aberto ? '<p class="muted small">Bipe os pacotes fisicamente conferidos.</p><div id="amb-conf-scanner"></div>' : ''}<div id="amb-conf-lista"></div>`;
    function desenhar() {
      $('#amb-conf-lista', body).innerHTML = ids.map(pacoteId => `<div class="list-item"><span class="mono grow">${escapeHtml(pacoteId)}</span><span>${conferidos.has(pacoteId) ? 'Conferido' : 'Faltante'}</span></div>`).join('');
    }
    desenhar();
    if (aberto) Scanner.mount($('#amb-conf-scanner', body), valor => {
      const pacoteId = normalizeId(valor);
      if (!ids.includes(pacoteId)) { beep(false); toast('Pacote não pertence a esta Ambulância.', 'warn'); return; }
      if (conferidos.has(pacoteId)) { toast('Pacote já conferido.', 'warn'); return; }
      conferidos.add(pacoteId); beep(true); desenhar();
    });
    let ocupada = false;
    U.modal({ title: 'Ambulância — ' + grupo.nome, body, wide: true, canClose: () => !Scanner.isSaving(), actions: [
      { label: 'Fechar', class: 'btn-ghost', onClick: () => Scanner.stop() },
      ...(grupo.status === 'expedida' ? [] : [{ label: aberto ? 'Finalizar conferência' : 'Retomar finalização', class: 'btn-primary', keepOpen: true, onClick: async close => {
        if (ocupada) return false;
        ocupada = true;
        let finishSaving;
        try {
          if (aberto) {
            const faltantes = ids.filter(pacoteId => !conferidos.has(pacoteId));
            if (faltantes.length && !await confirmDialog(`Finalizar com ${faltantes.length} pacote(s) faltante(s): ${faltantes.join(', ')}? Eles serão liberados e marcados como faltantes.`, { title: 'Confirmar faltantes' })) return false;
            finishSaving = Scanner.startSaving();
            if (!finishSaving) return false;
            await DB.congelarAmbulancia(grupo.id, [...conferidos], Auth.current(), faltantes.length > 0, ids);
          }
          if (!finishSaving) finishSaving = Scanner.startSaving();
          if (!finishSaving) return false;
          await DB.finalizarAmbulancia(grupo.id);
          await Scanner.stop(); close(); toast('Ambulância expedida.', 'ok'); await listar(container);
        } catch (e) { await Scanner.stop(); close(); toast('Não foi possível concluir. Consulte a lista e retome se estiver pendente: ' + (e.message || e), 'error', 9000); await listar(container); }
        finally { ocupada = false; if (finishSaving) finishSaving(); }
        return false;
      } }])
    ] });
  }

  Router.register('ambulancia', { render });
})();
