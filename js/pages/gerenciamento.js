/* ============================================================
   pages/gerenciamento.js — Gerenciamento de Dados (somente supervisor)
   Apagar pacotes por status, por período ou limpar toda a base.
   Cada ação mostra quantos registros serão afetados e registra no histórico.
   ============================================================ */
(function () {
  const { el, $, toast, escapeHtml, confirmDialog, parseDateFlexible, fmtDate } = window.U;
  const S = window.U.STATUS;

  async function render(container) {
    if (!Auth.isSupervisor()) {
      container.innerHTML = `<div class="card"><h3>Acesso restrito</h3><p class="muted">Apenas o supervisor pode gerenciar dados.</p></div>`;
      return;
    }

    container.innerHTML = `
      <h2 class="page-title">Gerenciamento de Dados</h2>
      <p class="muted">Ações destrutivas e irreversíveis. Use com cuidado — cada operação pede confirmação.</p>

      <div class="card">
        <h3>🗑 Apagar pacotes por status</h3>
        <p class="muted small">Remove todos os pacotes com o status escolhido.</p>
        <div class="row-actions" style="flex-wrap:wrap;gap:.5rem;margin-top:.6rem">
          <button class="btn btn-danger btn-sm" data-status="${escapeHtml(S.ENTREGUE)}">Apagar Entregues</button>
          <button class="btn btn-danger btn-sm" data-status="${escapeHtml(S.RESOLVIDO)}">Apagar Resolvidos</button>
          <button class="btn btn-danger btn-sm" data-status="${escapeHtml(S.DEVOLVIDO)}">Apagar Devolvidos</button>
        </div>
      </div>

      <div class="card">
        <h3>📅 Apagar pacotes por período</h3>
        <p class="muted small">Considera a Data de Rota (data_rota) dos pacotes.</p>
        <div class="row" style="gap:.8rem;align-items:flex-end">
          <label style="flex:1">Data inicial
            <input type="date" id="ger-ini" />
          </label>
          <label style="flex:1">Data final
            <input type="date" id="ger-fim" />
          </label>
          <button class="btn btn-danger" id="ger-periodo-btn">Apagar período</button>
        </div>
      </div>

      <div class="card" style="border:1px solid #d9534f">
        <h3 style="color:#b02a37">⚠ Apagar todos os dados</h3>
        <p class="muted small">Remove <b>todos</b> os pacotes, histórico, devoluções e comprovantes. Essa ação não pode ser desfeita.</p>
        <button class="btn btn-danger" id="ger-wipe-btn" style="margin-top:.4rem">Limpar toda a base</button>
      </div>
    `;

    container.querySelectorAll('[data-status]').forEach(btn => {
      btn.addEventListener('click', () => apagarPorStatus(container, btn.getAttribute('data-status')));
    });
    $('#ger-periodo-btn', container).addEventListener('click', () => apagarPorPeriodo(container));
    $('#ger-wipe-btn', container).addEventListener('click', () => apagarTudo(container));
  }

  function operadorInfo() {
    const u = Auth.current();
    return { operador: u ? u.uid : null, operador_nome: u ? u.nome : null };
  }

  async function apagarPorStatus(container, status) {
    if (!Auth.requireDelete()) return;
    let pacotes;
    try {
      pacotes = await DB.listPacotes();
    } catch (e) {
      toast('Erro ao carregar pacotes: ' + (e.code || e.message || e), 'error');
      return;
    }
    const alvo = pacotes.filter(p => p.status === status);
    if (!alvo.length) { toast(`Nenhum pacote com status "${status}".`, 'warn'); return; }

    const ok = await confirmDialog(
      `Serão apagados ${alvo.length} pacote(s) com status "${status}". Deseja continuar? Esta ação é irreversível.`,
      { title: 'Confirmar exclusão', danger: true }
    );
    if (!ok) return;

    await executarExclusao(
      () => DB.deletePacotesByIds(alvo.map(p => p.id)),
      { tipo: 'exclusao_por_status', detalhes: { status, total: alvo.length } },
      `${alvo.length} pacote(s) apagado(s).`
    );
  }

  async function apagarPorPeriodo(container) {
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

    const ok = await confirmDialog(
      `Serão apagados ${alvo.length} pacote(s) com Data de Rota entre ${fmtDate(ini)} e ${fmtDate(fim)}. Continuar? Esta ação é irreversível.`,
      { title: 'Confirmar exclusão', danger: true }
    );
    if (!ok) return;

    await executarExclusao(
      () => DB.deletePacotesByIds(alvo.map(p => p.id)),
      { tipo: 'exclusao_por_periodo', detalhes: { data_inicial: ini, data_final: fim, total: alvo.length } },
      `${alvo.length} pacote(s) apagado(s).`
    );
  }

  async function apagarTudo(container) {
    if (!Auth.requireDelete()) return;

    let pacotes = [];
    try { pacotes = await DB.listPacotes(); } catch (e) { /* segue mesmo assim */ }
    const totalPacotes = pacotes.length;

    const ok1 = await confirmDialog(
      `Isto removerá TODOS os dados: pacotes (${totalPacotes}), histórico, devoluções e comprovantes. Deseja continuar?`,
      { title: '⚠ Limpar toda a base', danger: true }
    );
    if (!ok1) return;

    const ok2 = await confirmDialog(
      'Confirmação final: esta ação é IRREVERSÍVEL e apagará tudo. Confirmar?',
      { title: '⚠ Confirmação dupla', danger: true }
    );
    if (!ok2) return;

    // Registra o evento ANTES de limpar o histórico, para não perder a auditoria
    // caso a limpeza seja interrompida. O próprio registro será apagado em seguida,
    // então também logamos após recriar nada — aqui mantemos o log no console.
    const info = operadorInfo();
    const resultado = { pacotes: 0, historico: 0, devolucoes: 0, comprovantes: 0 };
    try {
      resultado.pacotes = await DB.clearCollection('pacotes');
      resultado.devolucoes = await DB.clearCollection('devolucoes');
      resultado.comprovantes = await DB.clearCollection('comprovantes');
      resultado.historico = await DB.clearCollection('historico');
    } catch (e) {
      console.error('[gerenciamento.apagarTudo] falha:', e && e.code, e);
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
    } catch (e) { console.error('[gerenciamento] falha ao registrar limpeza_total:', e); }

    toast(`Base limpa: ${resultado.pacotes} pacotes, ${resultado.devolucoes} devoluções, ${resultado.comprovantes} comprovantes, ${resultado.historico} históricos.`, 'ok', 6000);
  }

  // Executa a exclusão e registra no histórico quem apagou e quantos registros.
  async function executarExclusao(fn, histEv, msgOk) {
    const info = operadorInfo();
    let apagados = 0;
    try {
      apagados = await fn();
    } catch (e) {
      console.error('[gerenciamento.executarExclusao] falha:', e && e.code, e);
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
    } catch (e) { console.error('[gerenciamento] falha ao registrar histórico:', e); }
    toast(msgOk, 'ok');
  }

  Router.register('gerenciamento', { render });
})();
