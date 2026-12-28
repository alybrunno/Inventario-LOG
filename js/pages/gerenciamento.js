/* ============================================================
   pages/gerenciamento.js — Gerenciamento de Dados (somente supervisor)
   Seleção granular ao apagar pacotes (por status ou período) e histórico.
   Cada ação mostra quantos registros serão afetados e registra no histórico.
   ============================================================ */
(function () {
  const { el, $, $$, toast, escapeHtml, confirmDialog, modal, parseDateFlexible, fmtDate, fmtDateTime } = window.U;
  const S = window.U.STATUS;

  // Rótulos amigáveis para os tipos de histórico conhecidos.
  const TIPO_LABEL = {
    importacao_sistematica: 'Importação',
    registro_fisico: 'Reg. Físico',
    tentativa_entrega: 'Tentativa de entrega',
    segunda_tentativa: '2ª tentativa',
    insucesso: 'Insucesso físico',
    insucesso_fisico: 'Insucesso físico',
    importacao: 'Importação',
    devolucao: 'Devolução',
    ambulancia: 'Ambulância',
    atualizacao_lote: 'Atualização em lote',
    exclusao: 'Exclusão',
    exclusao_por_status: 'Exclusão por status',
    exclusao_por_periodo: 'Exclusão por período',
    exclusao_selecao: 'Exclusão (seleção)',
    limpeza_total: 'Limpeza total'
  };

  async function render(container) {
    if (!Auth.isSupervisor()) {
      container.innerHTML = `<div class="card"><h3>Acesso restrito</h3><p class="muted">Apenas o supervisor pode gerenciar dados.</p></div>`;
      return;
    }

    container.innerHTML = `
      <h2 class="page-title">Gerenciamento de Dados</h2>
      <p class="muted">Ações destrutivas e irreversíveis. Selecione exatamente o que deseja apagar — cada operação pede confirmação.</p>

      <div class="card">
        <h3>Apagar pacote por ID</h3>
        <form id="ger-id-form" class="row" style="gap:.8rem;align-items:flex-end">
          <label style="flex:1">ID do pacote<input type="text" id="ger-id" autocomplete="off" /></label>
          <button class="btn btn-danger" type="submit">Buscar ID</button>
        </form>
        <div id="ger-id-resultado" aria-live="polite"></div>
      </div>

      <div class="card">
        <h3>🗑 Apagar pacotes por status</h3>
        <p class="muted small">Abre a lista de pacotes do status escolhido para você selecionar quais apagar.</p>
        <div class="row-actions" style="display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.6rem">
          ${U.STATUS_ORDER.map(status => `<button class="btn btn-danger btn-sm" style="white-space:normal" data-status="${escapeHtml(status)}">Apagar ${escapeHtml(status)}</button>`).join('')}
        </div>
      </div>

      <div class="card">
        <h3>📅 Apagar pacotes por período</h3>
        <p class="muted small">Considera a Data de Rota (data_rota). Abre a lista filtrada para seleção.</p>
        <div class="row" style="gap:.8rem;align-items:flex-end">
          <label style="flex:1">Data inicial
            <input type="date" id="ger-ini" />
          </label>
          <label style="flex:1">Data final
            <input type="date" id="ger-fim" />
          </label>
          <button class="btn btn-danger" id="ger-periodo-btn">Buscar período</button>
        </div>
      </div>

      <div class="card">
        <h3>📜 Apagar histórico (seleção)</h3>
        <p class="muted small">Selecione registros de histórico por tipo e/ou período para apagar.</p>
        <div class="row" style="gap:.8rem;align-items:flex-end;flex-wrap:wrap">
          <label style="flex:1;min-width:180px">Tipo
            <select id="ger-hist-tipo">
              <option value="">Todos</option>
              <option value="insucesso">Insucesso físico</option>
              <option value="registro_fisico">Registro físico</option>
              <option value="importacao_sistematica">Importação</option>
              <option value="devolucao">Devolução</option>
              <option value="ambulancia">Ambulância</option>
              <option value="atualizacao_lote">Atualização em lote</option>
              <option value="exclusao">Exclusão</option>
              <option value="exclusao_por_status">Exclusão por status</option>
              <option value="exclusao_por_periodo">Exclusão por período</option>
              <option value="exclusao_selecao">Exclusão (seleção)</option>
              <option value="limpeza_total">Limpeza total</option>
            </select>
          </label>
          <label style="flex:1;min-width:130px">De
            <input type="date" id="ger-hist-de" />
          </label>
          <label style="flex:1;min-width:130px">Até
            <input type="date" id="ger-hist-ate" />
          </label>
          <button class="btn btn-danger" id="ger-hist-btn">Buscar histórico</button>
        </div>
      </div>

      <div class="card" style="border:1px solid #d9534f">
        <h3 style="color:#b02a37">⚠ Apagar todos os dados</h3>
        <p class="muted small">Remove <b>todos</b> os pacotes, histórico, devoluções, Ambulâncias e comprovantes. Essa ação não pode ser desfeita.</p>
        <button class="btn btn-danger" id="ger-wipe-btn" style="margin-top:.4rem">Limpar toda a base</button>
      </div>
    `;

    $('#ger-id-form', container).addEventListener('submit', e => {
      e.preventDefault();
      buscarPorId(container);
    });
    container.querySelectorAll('[data-status]').forEach(btn => {
      btn.addEventListener('click', () => abrirPorStatus(btn.getAttribute('data-status')));
    });
    $('#ger-periodo-btn', container).addEventListener('click', () => abrirPorPeriodo(container));
    $('#ger-hist-btn', container).addEventListener('click', () => abrirHistorico(container));
    $('#ger-wipe-btn', container).addEventListener('click', () => apagarTudo(container));
  }

  function operadorInfo() {
    const u = Auth.current();
    return { operador: u ? u.uid : null, operador_nome: u ? u.nome : null };
  }

  async function buscarPorId(container) {
    if (!Auth.requireDelete()) return;
    const form = $('#ger-id-form', container);
    const botao = $('button', form);
    const resultado = $('#ger-id-resultado', container);
    if (botao.disabled) return;
    const id = U.normalizeId($('#ger-id', form).value);
    resultado.replaceChildren();
    if (!id || id.includes('/')) { toast('Informe um ID de pacote válido.', 'warn'); return; }
    botao.disabled = true;
    try {
      const pacote = await DB.getPacote(id);
      if (!pacote) { resultado.textContent = 'Pacote não encontrado.'; return; }
      const texto = el('p', { class: 'muted small' });
      texto.textContent = `Pacote encontrado: ${id}`;
      const apagar = el('button', { type: 'button', class: 'btn btn-danger btn-sm' }, 'Apagar este pacote');
      resultado.append(texto, apagar);
      apagar.addEventListener('click', async () => {
        if (apagar.disabled || !Auth.requireDelete()) return;
        apagar.disabled = true;
        botao.disabled = true;
        try {
          const confirmado = await confirmDialog(`Apagar somente o pacote ${id}? Esta ação é irreversível.`, { title: 'Confirmar exclusão', danger: true });
          if (!confirmado || !Auth.requireDelete()) return;
          await DB.deletePacotesByIds([id]);
          resultado.replaceChildren();
          toast(`Pacote ${id} apagado.`, 'ok');
        } catch (erro) {
          toast('Erro ao apagar pacote: ' + (erro.code || erro.message || erro), 'error');
        } finally { apagar.disabled = false; botao.disabled = false; }
      });
    } catch (erro) {
      toast('Erro ao buscar pacote: ' + (erro.code || erro.message || erro), 'error');
    } finally { botao.disabled = false; }
  }

  // ---------- Seleção de pacotes ----------
  async function abrirPorStatus(status) {
    if (!Auth.requireDelete()) return;
    let pacotes;
    try {
      pacotes = await DB.listPacotes();
    } catch (e) {
      toast('Erro ao carregar pacotes: ' + (e.code || e.message || e), 'error');
      return;
    }
    const alvo = pacotes.filter(p => U.normalizarStatus(p.status) === U.normalizarStatus(status));
    if (!alvo.length) { toast(`Nenhum pacote com status "${status}".`, 'warn'); return; }
    abrirSelecaoPacotes({
      titulo: `Apagar pacotes — ${status}`,
      pacotes: alvo,
      histEv: (ids) => ({ tipo: 'exclusao_por_status', detalhes: { status, total: ids.length } })
    });
  }

  async function abrirPorPeriodo(container) {
    if (!Auth.requireDelete()) return;
    const ini = $('#ger-ini', container).value;
    const fim = $('#ger-fim', container).value;
    if (!ini || !fim) { toast('Informe data inicial e final.', 'warn'); return; }
    const dIni = new Date(ini + 'T00:00:00');
    const dFim = new Date(fim + 'T23:59:59');
    if (dIni > dFim) { toast('Data inicial não pode ser maior que a final.', 'warn'); return; }

    let pacotes;
    try {
      pacotes = await DB.listPacotes();
    } catch (e) {
      toast('Erro ao carregar pacotes: ' + (e.code || e.message || e), 'error');
      return;
    }
    const alvo = pacotes.filter(p => {
      const d = parseDateFlexible(p.data_rota);
      if (!d) return false;
      return d >= dIni && d <= dFim;
    });
    if (!alvo.length) { toast('Nenhum pacote no período informado.', 'warn'); return; }
    abrirSelecaoPacotes({
      titulo: `Apagar pacotes — ${fmtDate(ini)} a ${fmtDate(fim)}`,
      pacotes: alvo,
      histEv: (ids) => ({ tipo: 'exclusao_por_periodo', detalhes: { data_inicial: ini, data_final: fim, total: ids.length } })
    });
  }

  // Monta o modal com a lista de pacotes e checkboxes de seleção.
  async function abrirSelecaoPacotes({ titulo, pacotes, histEv }) {
    pacotes = await U.enriquecerPacotes(pacotes);
    const body = el('div');
    body.innerHTML = `
      <p class="muted small">${pacotes.length} pacote(s) encontrado(s). Marque os que deseja apagar.</p>
      <div class="table-wrap" style="max-height:52vh;overflow:auto">
        <table>
          <thead><tr>
            <th style="width:36px"><input type="checkbox" class="ger-chk-all" /></th>
            <th>ID Pacote</th><th>Motorista</th><th>Transportadora</th><th>Cidade</th><th>Data Rota</th><th>Dados completos</th>
          </tr></thead>
          <tbody>
            ${pacotes.map(p => `
              <tr>
                <td><input type="checkbox" class="ger-chk" value="${escapeHtml(p.id)}" /></td>
                <td class="mono">${escapeHtml(p.id)}</td>
                <td>${escapeHtml(p.motorista || '—')}</td>
                <td>${escapeHtml(p.transportadora || '—')}</td>
                <td>${escapeHtml(p.cidade || '—')}</td>
                <td>${fmtDate(p.data_rota)}</td><td>${U.pacoteDetalhes(p)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;

    let delBtnRef = null;
    const getSelected = () => $$('.ger-chk', body).filter(c => c.checked).map(c => c.value);
    const refreshCount = () => {
      const n = getSelected().length;
      if (delBtnRef) {
        delBtnRef.textContent = `Apagar selecionados (${n})`;
        delBtnRef.disabled = n === 0;
      }
    };

    const m = modal({
      title: titulo,
      body,
      wide: true,
      actions: [
        { label: 'Fechar', class: 'btn-ghost' },
        {
          label: 'Apagar selecionados (0)',
          class: 'btn-danger',
          keepOpen: true,
          onClick: async (close) => {
            const ids = getSelected();
            if (!ids.length) { toast('Nenhum pacote selecionado.', 'warn'); return false; }
            const ok = await confirmDialog(
              `Serão apagados ${ids.length} pacote(s) selecionado(s). Esta ação é irreversível. Continuar?`,
              { title: 'Confirmar exclusão', danger: true }
            );
            if (!ok) return false;
            await executarExclusao(
              () => DB.deletePacotesByIds(ids),
              histEv(ids),
              `${ids.length} pacote(s) apagado(s).`
            );
            close();
            return false;
          }
        }
      ]
    });

    // Localiza o botão de apagar para atualizar a contagem dinamicamente.
    delBtnRef = $$('.btn-danger', m.box.querySelector('.modal-actions'))[0] || null;

    const chkAll = $('.ger-chk-all', body);
    chkAll.addEventListener('change', () => {
      $$('.ger-chk', body).forEach(c => { c.checked = chkAll.checked; });
      refreshCount();
    });
    $$('.ger-chk', body).forEach(c => c.addEventListener('change', () => {
      const all = $$('.ger-chk', body);
      chkAll.checked = all.length > 0 && all.every(x => x.checked);
      refreshCount();
    }));
    refreshCount();
  }

  // ---------- Seleção de histórico ----------
  async function abrirHistorico(container) {
    if (!Auth.requireDelete()) return;
    const tipo = $('#ger-hist-tipo', container).value || null;
    const desde = $('#ger-hist-de', container).value || null;
    const ate = $('#ger-hist-ate', container).value || null;

    let rows;
    try {
      rows = await DB.listHistorico({ tipo, desde, ate });
    } catch (e) {
      // provável índice ausente ao combinar where+orderBy; cai para busca ampla filtrada em memória
      try {
        rows = await DB.listHistorico({ desde, ate });
        if (tipo) rows = rows.filter(r => r.tipo === tipo);
      } catch (e2) {
        toast('Erro ao carregar histórico: ' + (e2.code || e2.message || e2), 'error');
        return;
      }
    }
    if (!rows.length) { toast('Nenhum registro de histórico com os filtros informados.', 'warn'); return; }

    let atuais;
    try {
      const ids = [...new Set(rows.map(r => r.id_pacote).filter(Boolean))];
      atuais = new Map((await U.enriquecerPacotes(await DB.getPacotes(ids))).map(p => [p.id, p]));
    } catch (e) {
      console.error('Falha inesperada.', e && (e.code || e.name)); toast('Não foi possível consultar o estado atual dos pacotes.', 'warn');
      atuais = null;
    }
    const body = el('div');
    body.innerHTML = `
      <p class="muted small">${rows.length} registro(s) encontrado(s). Marque os que deseja apagar.</p>
      <div class="table-wrap" style="max-height:52vh;overflow:auto">
        <table>
          <thead><tr>
            <th style="width:36px"><input type="checkbox" class="ger-chk-all" /></th>
            <th>Data/Hora</th><th>Tipo</th><th>ID Pacote</th><th>Operador</th><th>Ação</th>
          </tr></thead>
          <tbody>
            ${rows.map(r => {
              const det = r.detalhes ? JSON.stringify(r.detalhes) : '';
              const atual = r.id_pacote ? (!atuais ? 'Consulta atual indisponível' : atuais.has(r.id_pacote) ? 'Estado atual (não é o evento): ' + U.pacoteDetalhes(atuais.get(r.id_pacote)) : 'Pacote atual não encontrado') : '';
              const acao = r.status_anterior || r.status_novo
                ? `${U.normalizarStatus(r.status_anterior) || '—'} → ${U.normalizarStatus(r.status_novo) || '—'}`
                : '—';
              return `
              <tr>
                <td><input type="checkbox" class="ger-chk" value="${escapeHtml(r.id)}" /></td>
                <td>${fmtDateTime(r.data_hora)}</td>
                <td>${escapeHtml(TIPO_LABEL[r.tipo] || r.tipo)}</td>
                <td class="mono">${escapeHtml(r.id_pacote || '—')}${atual}</td>
                <td>${escapeHtml(r.operador_nome || r.operador || '—')}</td>
                <td class="small muted">${escapeHtml(acao)}${det ? `<details><summary>Dados do evento</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(det)}</pre></details>` : ''}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    let delBtnRef = null;
    const getSelected = () => $$('.ger-chk', body).filter(c => c.checked).map(c => c.value);
    const refreshCount = () => {
      const n = getSelected().length;
      if (delBtnRef) {
        delBtnRef.textContent = `Apagar selecionados (${n})`;
        delBtnRef.disabled = n === 0;
      }
    };

    const m = modal({
      title: 'Apagar histórico — seleção',
      body,
      wide: true,
      actions: [
        { label: 'Fechar', class: 'btn-ghost' },
        {
          label: 'Apagar selecionados (0)',
          class: 'btn-danger',
          keepOpen: true,
          onClick: async (close) => {
            const ids = getSelected();
            if (!ids.length) { toast('Nenhum registro selecionado.', 'warn'); return false; }
            const ok = await confirmDialog(
              `Serão apagados ${ids.length} registro(s) de histórico. Esta ação é irreversível. Continuar?`,
              { title: 'Confirmar exclusão', danger: true }
            );
            if (!ok) return false;
            const info = operadorInfo();
            let apagados = 0;
            try {
              apagados = await DB.deleteHistoricoByIds(ids);
            } catch (e) {
              console.error('[gerenciamento.abrirHistorico] falha:', e && e.code);
              toast('Erro ao apagar histórico: ' + (e.code || e.message || e), 'error');
              return false;
            }
            // Registra a própria exclusão (RN-12).
            try {
              await DB.addHistorico({
                tipo: 'exclusao',
                operador: info.operador,
                operador_nome: info.operador_nome,
                detalhes: { alvo: 'historico', apagados }
              });
            } catch (e) { console.error('[gerenciamento] falha ao registrar exclusão de histórico:', e && (e.code || e.name)); }
            toast(`${apagados} registro(s) apagado(s).`, 'ok');
            close();
            return false;
          }
        }
      ]
    });

    delBtnRef = $$('.btn-danger', m.box.querySelector('.modal-actions'))[0] || null;

    const chkAll = $('.ger-chk-all', body);
    chkAll.addEventListener('change', () => {
      $$('.ger-chk', body).forEach(c => { c.checked = chkAll.checked; });
      refreshCount();
    });
    $$('.ger-chk', body).forEach(c => c.addEventListener('change', () => {
      const all = $$('.ger-chk', body);
      chkAll.checked = all.length > 0 && all.every(x => x.checked);
      refreshCount();
    }));
    refreshCount();
  }

  async function apagarTudo(container) {
    if (!Auth.requireDelete()) return;

    let pacotes = [];
    try { pacotes = await DB.listPacotes(); } catch (e) { /* segue mesmo assim */ }
    const totalPacotes = pacotes.length;

    const ok1 = await confirmDialog(
      `Isto removerá TODOS os dados: pacotes (${totalPacotes}), histórico, devoluções, Ambulâncias e comprovantes. Deseja continuar?`,
      { title: '⚠ Limpar toda a base', danger: true }
    );
    if (!ok1) return;

    const ok2 = await confirmDialog(
      'Confirmação final: esta ação é IRREVERSÍVEL e apagará tudo. Confirmar?',
      { title: '⚠ Confirmação dupla', danger: true }
    );
    if (!ok2) return;

    const info = operadorInfo();
    const resultado = { pacotes: 0, historico: 0, devolucoes: 0, comprovantes: 0, ambulancias_mantidas: 0 };
    try {
      resultado.pacotes = await DB.clearCollection('pacotes');
      const devolucoes = await DB.clearCollection('devolucoes', true);
      resultado.devolucoes = devolucoes.apagados;
      resultado.ambulancias_mantidas = devolucoes.mantidos;
      await DB.clearCollection('indice');
      await DB.clearCollection('conferencias');
      resultado.comprovantes = await DB.clearCollection('comprovantes');
      resultado.historico = await DB.clearCollection('historico');
    } catch (e) {
      console.error('[gerenciamento.apagarTudo] falha:', e && e.code);
      toast('Erro ao limpar: ' + (e.code || e.message || e), 'error');
      return;
    }

    // Recria um registro de auditoria da limpeza total (histórico foi zerado).
    try {
      await DB.addHistorico({
        tipo: 'limpeza_total',
        operador: info.operador,
        operador_nome: info.operador_nome,
        detalhes: resultado
      });
    } catch (e) { console.error('[gerenciamento] falha ao registrar limpeza_total:', e && (e.code || e.name)); }

    const mantidas = resultado.ambulancias_mantidas;
    toast(`Base limpa: ${resultado.pacotes} pacotes, ${resultado.devolucoes} devoluções, ${resultado.comprovantes} comprovantes, ${resultado.historico} históricos.${mantidas ? ` ${mantidas} Ambulância(s) foram mantidas; apenas o Supervisor pode apagá-las.` : ''}`, mantidas ? 'warn' : 'ok', 8000);
  }

  // Executa a exclusão e registra no histórico quem apagou e quantos registros.
  async function executarExclusao(fn, histEv, msgOk) {
    const info = operadorInfo();
    let apagados = 0;
    try {
      apagados = await fn();
    } catch (e) {
      console.error('[gerenciamento.executarExclusao] falha:', e && e.code);
      toast('Erro ao apagar: ' + (e.code || e.message || e), 'error');
      return;
    }
    try {
      await DB.addHistorico({
        tipo: histEv.tipo,
        operador: info.operador,
        operador_nome: info.operador_nome,
        detalhes: { ...histEv.detalhes, apagados }
      });
    } catch (e) { console.error('[gerenciamento] falha ao registrar histórico:', e && (e.code || e.name)); }
    toast(msgOk, 'ok');
  }

  Router.register('gerenciamento', { render });
})();
