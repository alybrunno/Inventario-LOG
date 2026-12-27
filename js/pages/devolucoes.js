/* ============================================================
   pages/devolucoes.js — Fluxo 3: Devoluções (criação + conferência)
   ============================================================ */
(function () {
  const { el, $, toast, beep, statusBadge, escapeHtml, confirmDialog, fmtDateTime, normalizeId } = window.U;
  const S = window.U.STATUS;

  function carregarOperadores(pacotes, detalhes, body, renderizar) {
    if (!pacotes.length) return;
    const pendentes = pacotes.map(pacote => ({ ...pacote, _registroFisico: { nome: 'Consultando…', uid: 'Consultando…' } }));
    pendentes.forEach(pacote => detalhes.set(pacote.id, pacote));
    renderizar();
    const renderizarPreservandoDetalhes = () => {
      const abertos = new Set([...body.querySelectorAll('.list-item-pacote')]
        .filter(item => item.querySelector('details')?.open)
        .map(item => item.querySelector('.mono')?.textContent));
      renderizar();
      body.querySelectorAll('.list-item-pacote').forEach(item => {
        if (abertos.has(item.querySelector('.mono')?.textContent)) {
          const detalhes = item.querySelector('details');
          if (detalhes) detalhes.open = true;
        }
      });
    };
    U.enriquecerPacotes(pacotes, { notificar: false }).then(resultado => {
      if (!body.isConnected) return;
      let mudou = false;
      resultado.forEach((pacote, indice) => {
        if (detalhes.get(pacote.id) === pendentes[indice]) { detalhes.set(pacote.id, pacote); mudou = true; }
      });
      if (mudou) renderizarPreservandoDetalhes();
    }).catch(error => {
      console.error('Falha ao consultar operadores do registro físico:', error && (error.code || error.name));
      if (!body.isConnected) return;
      let mudou = false;
      pendentes.forEach(pacote => {
        if (detalhes.get(pacote.id) === pacote) {
          detalhes.set(pacote.id, { ...pacote, _registroFisico: { nome: 'Consulta indisponível', uid: 'Consulta indisponível' } });
          mudou = true;
        }
      });
      if (mudou) renderizarPreservandoDetalhes();
    });
  }

  async function render(container) {
    container.innerHTML = `
      <h2 class="page-title">Devoluções</h2>
      <div class="btn-row" style="margin-bottom:1rem">
        <button class="btn btn-primary" id="nova-dev">+ Nova Devolução (noite)</button>
      </div>
      <div class="card">
        <h3>Devoluções</h3>
        <div id="dev-list"><p class="empty">Carregando...</p></div>
      </div>
    `;
    $('#nova-dev', container).addEventListener('click', () => criarDevolucao(container));
    await listar(container);
  }

  async function listar(container) {
    const devs = await DB.listDevolucoes();
    const list = $('#dev-list', container);
    if (!devs.length) { list.innerHTML = '<p class="empty">Nenhuma devolução ainda.</p>'; return; }
    list.innerHTML = '';
    devs.forEach(d => {
      const item = el('div', { class: 'list-item' });
      const statusLbl = { aberta: 'Aberta', conferida: 'Conferida', conferida_com_faltantes: 'Conferida c/ faltantes' }[d.status] || d.status;
      item.innerHTML = `
        <div class="grow">
          <div class="mono">${escapeHtml(d.id)}</div>
          <div class="muted small">Criada: ${fmtDateTime(d.criada_em)} · ${d.pacotes ? d.pacotes.length : 0} pacotes · <b>${statusLbl}</b></div>
        </div>`;
      const btns = el('div', { class: 'btn-row' });
      const bPacotes = el('button', { class: 'btn btn-ghost btn-sm', text: 'Consultar pacotes' });
      bPacotes.addEventListener('click', async () => {
        try {
          const ids = d.pacotes || [];
          const pacotes = await U.enriquecerPacotes(await DB.getPacotes(ids));
          const map = new Map(pacotes.map(p => [p.id, p]));
          const body = el('div');
          body.innerHTML = '<p class="muted">Estado atual dos pacotes</p>' + ids.map(id => map.has(id) ? U.pacoteDetalhes(map.get(id)) : `<p>${escapeHtml(id)}: Pacote atual não encontrado</p>`).join('');
          U.modal({ title: 'Pacotes da devolução', body, wide: true });
        } catch (e) { toast('Erro ao consultar pacotes: ' + (e.message || e), 'error'); }
      });
      btns.appendChild(bPacotes);
      if (d.status === 'aberta') {
        const bConf = el('button', { class: 'btn btn-ok btn-sm', text: 'Conferir (manhã)' });
        bConf.addEventListener('click', () => conferir(container, d.id));
        const bEdit = el('button', { class: 'btn btn-ghost btn-sm', text: 'Adicionar pacotes' });
        bEdit.addEventListener('click', () => criarDevolucao(container, d.id));
        btns.appendChild(bConf); btns.appendChild(bEdit);
      } else {
        const bComp = el('button', { class: 'btn btn-accent btn-sm', text: 'Comprovante' });
        bComp.addEventListener('click', () => gerarComprovante(d.id));
        btns.appendChild(bComp);
      }
      if (Auth.canDelete()) {
        const bDel = el('button', { class: 'btn btn-danger btn-sm', text: '🗑' });
        bDel.addEventListener('click', async () => {
          if (!Auth.requireDelete()) return;
          if (!await confirmDialog('Apagar esta devolução? Os pacotes NÃO terão o status revertido automaticamente.', { title: 'Apagar devolução', danger: true })) return;
          try {
            await DB.deleteDevolucao(d.id);
            await DB.addHistorico({ tipo: 'exclusao', operador: Auth.current().uid, detalhes: { alvo: 'devolucao', id: d.id } });
            toast('Devolução apagada.', 'ok');
            await listar(container);
          } catch (e) { toast('Não foi possível apagar: ' + (e.message || e), 'error'); }
        });
        btns.appendChild(bDel);
      }
      item.appendChild(btns);
      list.appendChild(item);
    });
  }

  async function atualizarListaAposGravacao(container) {
    try {
      await listar(container);
    } catch (error) {
      console.error('Falha ao atualizar a lista após gravação:', error && (error.code || error.name));
      if (!container.isConnected) return;
      toast('Gravação concluída, mas a lista não foi atualizada. Atualize a lista; não repita a gravação.', 'warn', 9000);
      const list = $('#dev-list', container);
      if (!list) return;
      list.innerHTML = '';
      list.appendChild(el('p', { class: 'muted', text: 'Gravação concluída. A lista não foi atualizada.' }));
      const retry = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Atualizar lista' });
      retry.addEventListener('click', async () => {
        retry.disabled = true;
        await atualizarListaAposGravacao(container);
        retry.disabled = false;
      });
      list.appendChild(retry);
    }
  }

  // -------- Etapa A: criação (noite) --------
  async function criarDevolucao(container, existingId) {
    let devId = existingId;
    let incluidos = [];
    if (existingId) {
      const dev = await DB.getDevolucao(existingId);
      incluidos = (dev.pacotes || []).slice();
    }

    const jaIncluidos = new Set(incluidos);
    const detalhesPacotes = new Map((await DB.getPacotes(incluidos)).map(p => [p.id, p]));
    const body = el('div');
    body.innerHTML = `
      <p class="muted small">Bipe cada pacote para adicioná-lo à devolução. Cada pacote incluído fica "Pacote Aguardando Devolução".</p>
      <div id="dev-scanner"></div>
      <h4 style="margin-top:1rem">Incluídos <span class="pill-count" id="dev-count">${incluidos.length}</span></h4>
      <div id="dev-incluidos"></div>
    `;
    const m = U.modal({
      title: existingId ? 'Adicionar pacotes — ' + existingId : 'Nova Devolução',
      canClose: () => !Scanner.isSaving(),
      body,
      actions: [
        { label: 'Fechar', class: 'btn-ghost' },
        { label: 'Salvar Devolução', class: 'btn-primary', keepOpen: true, onClick: async (close) => {
          try { if (await salvar()) close(); }
          catch (e) { toast('Não foi possível salvar a devolução: ' + (e.message || e), 'error'); }
          return false;
        } }
      ]
    });

    const renderIncluidos = () => {
      $('#dev-count', body).textContent = incluidos.length;
      const wrap = $('#dev-incluidos', body);
      if (!incluidos.length) { wrap.innerHTML = '<p class="empty">Nenhum pacote.</p>'; return; }
      wrap.innerHTML = '';
      incluidos.forEach(id => {
        const it = el('div', { class: 'list-item list-item-pacote' });
        it.innerHTML = `<span class="mono grow">${escapeHtml(id)}</span>${statusBadge(S.AGUARDANDO_DEV)}${detalhesPacotes.has(id) ? U.pacoteDetalhes(detalhesPacotes.get(id)) : 'Pacote atual não encontrado'}`;
        const rm = el('button', { class: 'btn btn-ghost btn-sm', text: '✕' });
        rm.addEventListener('click', () => { incluidos = incluidos.filter(x => x !== id); detalhesPacotes.delete(id); renderIncluidos(); });
        it.appendChild(rm);
        wrap.appendChild(it);
      });
    };
    renderIncluidos();
    carregarOperadores([...detalhesPacotes.values()], detalhesPacotes, body, renderIncluidos);

    Scanner.mount($('#dev-scanner', body), async (id, isCurrent) => {
      id = U.extrairIdRegistro(id);
      if (!id) { beep(false); toast('Informe um ID com pelo menos 11 dígitos numéricos.', 'warn'); return; }
      if (incluidos.includes(id)) { toast('Pacote já incluído.', 'warn'); beep(false); return; }
      let pacote;
      try { pacote = await DB.getPacote(id); }
      catch (error) {
        console.error('Falha ao consultar pacote:', error && (error.code || error.name));
        if (isCurrent()) { beep(false); toast('Não foi possível consultar o pacote. Verifique a conexão e tente novamente.', 'error', 6000); }
        return;
      }
      if (!isCurrent()) return;
      if (!pacote) { toast(`Pacote ${id} não existe no inventário.`, 'error'); beep(false); return; }
      if (pacote.reserva_ativa) { toast('Pacote reservado em outro grupo.', 'error'); beep(false); return; }
      if (incluidos.includes(id)) { toast('Pacote já incluído.', 'warn'); beep(false); return; }
      detalhesPacotes.set(id, pacote);
      incluidos.push(id);
      beep(true);
      toast(`Pacote ${id} incluído.`, 'ok');
      renderIncluidos();
      carregarOperadores([pacote], detalhesPacotes, body, renderIncluidos);
    });

    async function salvar() {
      if (!incluidos.length) { toast('Adicione ao menos um pacote.', 'warn'); return; }
      const finishSaving = Scanner.startSaving();
      if (!finishSaving) return false;
      try {
        const operador = Auth.current();
        if (!devId) {
          devId = await DB.createDevolucao({ operador_criacao: operador ? operador.uid : null, pacotes: incluidos });
        } else {
          const removidos = [...jaIncluidos].filter(id => !incluidos.includes(id));
          for (const id of removidos) {
            await DB.removerPacoteDevolucao(devId, id, operador);
            jaIncluidos.delete(id);
          }
          const novos = incluidos.filter(id => !jaIncluidos.has(id));
          if (novos.length) {
            await DB.adicionarPacotesDevolucao(devId, novos, operador ? operador.uid : null);
            novos.forEach(id => jaIncluidos.add(id));
          }
        }
        await Scanner.stop();
        toast(`Devolução ${devId} salva com ${incluidos.length} pacotes.`, 'ok');
        await atualizarListaAposGravacao(container);
        return true;
      } finally { finishSaving(); }
    }
  }

  // -------- Etapa B: conferência (manhã) --------
  async function conferir(container, devId) {
    const dev = await DB.getDevolucao(devId);
    if (!dev) { toast('Devolução não encontrada.', 'error'); return; }
    const lista = (dev.pacotes || []).slice();
    let conferidos = [];
    const foraDaLista = [];
    const detalhesPacotes = new Map((await DB.getPacotes(lista)).map(p => [p.id, p]));

    const body = el('div');
    body.innerHTML = `
      <p class="muted small">Bipe cada pacote. Na lista → Devolvido. Fora da lista → alerta (sugere nova devolução).</p>
      <div id="conf-scanner"></div>
      <div style="margin-top:.8rem">
        Conferidos: <b id="conf-ok">0</b> / ${lista.length} &nbsp;·&nbsp; Fora da lista: <b id="conf-fora">0</b>
      </div>
      <h4 style="margin-top:1rem">Pacotes na lista (estado atual)</h4>
      <div id="conf-pendentes"></div>
    `;
    U.modal({
      title: 'Conferir Devolução — ' + devId,
      canClose: () => !Scanner.isSaving(),
      body,
      actions: [
        { label: 'Cancelar', class: 'btn-ghost', onClick: () => { Scanner.stop(); } },
        { label: 'Concluir Conferência', class: 'btn-primary', keepOpen: true, onClick: async (close) => {
          try {
            const resultado = await concluir();
            if (resultado) {
              close();
              if (resultado.erroComprovante) informarFalhaComprovante(devId);
            }
          } catch (e) { toast('Não foi possível concluir a conferência: ' + (e.message || e), 'error', 9000); }
          return false;
        } }
      ]
    });

    const renderPend = () => {
      $('#conf-ok', body).textContent = conferidos.length;
      $('#conf-fora', body).textContent = foraDaLista.length;
      const pend = lista;
      const wrap = $('#conf-pendentes', body);
      if (!pend.length) { wrap.innerHTML = '<p class="muted small">Nenhum pacote.</p>'; return; }
      wrap.innerHTML = '';
      pend.forEach(id => {
        const it = el('div', { class: 'list-item list-item-pacote' });
        it.innerHTML = `<span class="mono grow">${escapeHtml(id)}</span><span class="muted small">${conferidos.includes(id) ? 'conferido' : 'pendente'}</span>${detalhesPacotes.has(id) ? U.pacoteDetalhes(detalhesPacotes.get(id)) : 'Pacote atual não encontrado'}`;
        wrap.appendChild(it);
      });
    };
    renderPend();
    carregarOperadores([...detalhesPacotes.values()], detalhesPacotes, body, renderPend);

    Scanner.mount($('#conf-scanner', body), async (id, isCurrent, signal, startSaving, aguardarDecisao) => {
      id = U.extrairIdRegistro(id);
      if (!id) { beep(false); toast('Informe um ID com pelo menos 11 dígitos numéricos.', 'warn'); return; }
      if (lista.includes(id)) {
        if (conferidos.includes(id)) { toast('Já conferido.', 'warn'); return; }
        conferidos.push(id);
        beep(true);
        toast(`${id} ✅ na lista → será Devolvido.`, 'ok');
        renderPend();
      } else {
        // RN-08: nunca adiciona silenciosamente
        beep(false);
        const ok = await aguardarDecisao(() => confirmDialog(`⚠ Pacote ${id} NÃO está nesta devolução! Deseja criar uma NOVA devolução para ele?`, { title: 'Pacote fora da lista', signal }));
        if (!isCurrent()) return;
        if (!foraDaLista.includes(id)) foraDaLista.push(id);
        renderPend();
        if (ok) {
          const finishSaving = startSaving();
          if (!finishSaving) return;
          const operador = Auth.current();
          try {
            const novoId = await DB.createDevolucao({ operador_criacao: operador ? operador.uid : null, pacotes: [id] });
            toast(`Nova devolução ${novoId} criada para ${id}.`, 'ok');
          } catch (e) { toast('Não foi possível criar a devolução: ' + (e.message || e), 'error'); }
          finally { finishSaving(); }
        }
      }
    });

    async function concluir() {
      const finishSaving = Scanner.startSaving();
      if (!finishSaving) return false;
      try {
        const operador = Auth.current();
        const faltantes = lista.filter(id => !conferidos.includes(id));

        // conferidos → Devolvido
        for (const id of conferidos) {
          const p = await DB.getPacote(id);
          if (p) await DB.setStatus(p, S.DEVOLVIDO, { operador: operador ? operador.uid : null, tipo: 'devolucao', detalhes: { acao: 'conferido_devolvido', devolucao_id: devId } });
        }
        // faltantes → 2ª tentativa
        for (const id of faltantes) {
          const p = await DB.getPacote(id);
          if (p) await DB.setStatus(p, S.DEV_2TENT, { operador: operador ? operador.uid : null, tipo: 'devolucao', detalhes: { acao: 'faltante', devolucao_id: devId } });
        }

        await DB.updateDevolucao(devId, {
          status: faltantes.length ? 'conferida_com_faltantes' : 'conferida',
          conferida_em: fb.firebase.firestore.FieldValue.serverTimestamp(),
          operador_conferencia: operador ? operador.uid : null,
          pacotes_conferidos: conferidos,
          pacotes_faltantes: faltantes
        });

        await Scanner.stop();
        if (faltantes.length) {
          toast(`⚠ Conferência concluída com ${faltantes.length} faltante(s) → Aguardando 2ª Tentativa.`, 'warn', 5000);
        } else {
          toast('Conferência concluída. Todos devolvidos.', 'ok');
        }
        await atualizarListaAposGravacao(container);
        // oferece comprovante
        const ok = await confirmDialog('Gerar comprovante de devolução (A4/PDF) agora?', { title: 'Comprovante' });
        if (ok) {
          try { await gerarComprovante(devId); }
          catch (error) { console.error('Falha ao gerar comprovante após conferência:', error && (error.code || error.name)); return { erroComprovante: true }; }
        }
        return true;
      } finally { finishSaving(); }
    }
  }

  function informarFalhaComprovante(devId) {
    const body = el('div');
    body.appendChild(el('p', { text: 'A conferência foi concluída, mas não foi possível gerar ou salvar o comprovante. Não foi possível confirmar se o registro foi salvo.' }));
    body.appendChild(el('p', { text: 'Antes de tentar novamente, peça ao administrador para verificar o comprovante pelo horário e pelos pacotes. Comprovantes de devolução não aparecem em Históricos > Comprovantes.' }));
    const estado = el('p', { role: 'status', 'aria-live': 'polite' });
    body.appendChild(estado);
    let tentando = false;
    U.modal({
      title: 'Conferência concluída',
      body,
      canClose: () => !tentando,
      actions: [
        { label: 'Fechar', class: 'btn-ghost' },
        { label: 'Tentar comprovante novamente', class: 'btn-primary', keepOpen: true, onClick: async close => {
          if (tentando) return false;
          tentando = true;
          try {
            const confirmado = await confirmDialog('O administrador confirmou que o comprovante não foi salvo? Tentar novamente sem verificar pode criar um registro duplicado.', { title: 'Verificar comprovante' });
            if (!confirmado) return false;
            const buttons = body.closest('.modal').querySelectorAll('.modal-actions button');
            buttons.forEach(button => { button.disabled = true; });
            estado.textContent = 'Gerando comprovante…';
            await gerarComprovante(devId);
            close();
          } catch (error) {
            console.error('Falha ao tentar novamente o comprovante:', error && (error.code || error.name));
            estado.textContent = 'Não foi possível confirmar o salvamento. Verifique novamente antes de outra tentativa.';
          } finally {
            tentando = false;
            if (body.isConnected) body.closest('.modal').querySelectorAll('.modal-actions button').forEach(button => { button.disabled = false; });
          }
          return false;
        } }
      ]
    });
  }

  async function gerarComprovante(devId) {
    const dev = await DB.getDevolucao(devId);
    if (!dev) return;
    const ids = (dev.pacotes_conferidos && dev.pacotes_conferidos.length) ? dev.pacotes_conferidos : (dev.pacotes || []);
    const pacotes = await DB.getPacotes(ids);
    const operador = Auth.current();
    const node = Receipts.comprovanteDevolucao({
      devolucaoId: devId,
      dataHora: dev.conferida_em || new Date(),
      operador: operador ? operador.nome : '—',
      pacotes
    });
    await DB.addComprovante({ tipo: 'devolucao', pacotes: ids, operador: operador ? operador.uid : null });
    U.modal({ title: 'Comprovante de Devolução', body: node, actions: [{ label: 'Fechar', class: 'btn-ghost' }] });
  }

  Router.register('devolucoes', { render });
})();
