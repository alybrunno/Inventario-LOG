/* ============================================================
   pages/lote.js — Fluxo 5: Atualização de inventário em lote
   ============================================================ */
(function () {
  const { el, $, toast, escapeHtml, statusBadge, normalizeId } = window.U;
  const S = window.U.STATUS;

  async function render(container) {
    container.innerHTML = `
      <h2 class="page-title">Atualização em Lote</h2>
      <div class="card">
        <label>Cole ou importe os IDs dos pacotes (um por linha, vírgula ou espaço)
          <textarea id="lote-ids" placeholder="ABC123&#10;DEF456&#10;GHI789"></textarea>
        </label>
        <label>Importar de arquivo (.txt / .csv)
          <input type="file" id="lote-file" accept=".txt,.csv,text/plain,text/csv" />
        </label>
        <div class="btn-row">
          <button class="btn btn-ok" data-status="${S.ENTREGUE}">Pacotes Entregues</button>
          <button class="btn btn-ghost" data-status="${S.RESOLVIDO}">Pacotes Resolvidos</button>
          <button class="btn btn-primary" data-status="${S.DEVOLVIDO}">Pacotes Devolvidos</button>
        </div>
      </div>
      <div class="card" id="lote-result" hidden>
        <h3>Resultado</h3>
        <div id="lote-result-body"></div>
      </div>
    `;

    $('#lote-file', container).addEventListener('change', async e => {
      const f = e.target.files[0];
      if (!f) return;
      const txt = await f.text();
      $('#lote-ids', container).value = txt;
      toast('Arquivo carregado.', 'ok');
    });

    container.querySelectorAll('[data-status]').forEach(btn => {
      btn.addEventListener('click', () => aplicar(container, btn.getAttribute('data-status'), btn));
    });
  }

  function parseIds(raw) {
    return [...new Set(
      raw.split(/[\s,;]+/).map(normalizeId).filter(Boolean)
    )];
  }

  async function aplicar(container, novoStatus, btn) {
    const ids = parseIds($('#lote-ids', container).value);
    if (!ids.length) { toast('Informe ao menos um ID.', 'warn'); return; }

    const label = btn.textContent;
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';

    const operador = Auth.current();
    const existentes = await DB.getPacotes(ids);
    const mapEx = {}; existentes.forEach(p => mapEx[p.id] = p);

    const atualizados = [];
    const naoEncontrados = [];

    for (const id of ids) {
      const p = mapEx[id];
      if (!p) { naoEncontrados.push(id); continue; } // RN-11: não cria
      await DB.setStatus(p, novoStatus, {
        operador: operador ? operador.uid : null,
        tipo: 'atualizacao_lote',
        detalhes: { lote: true, status_aplicado: novoStatus }
      });
      atualizados.push(id);
    }

    await DB.addHistorico({
      tipo: 'atualizacao_lote',
      operador: operador ? operador.uid : null,
      status_novo: novoStatus,
      detalhes: { total: ids.length, atualizados: atualizados.length, nao_encontrados: naoEncontrados.length, status_aplicado: novoStatus }
    });

    btn.disabled = false; btn.textContent = label;

    const pacotesAtualizados = await U.enriquecerPacotes(atualizados.map(id => ({ ...mapEx[id], status: novoStatus })));
    const resultCard = $('#lote-result', container);
    resultCard.hidden = false;
    $('#lote-result-body', container).innerHTML = `
      <div class="kv"><span>Status aplicado</span>${statusBadge(novoStatus)}</div>
      <div class="kv"><span>Atualizados</span><b style="color:var(--c-ok)">${atualizados.length}</b></div>
      <div class="kv"><span>Não encontrados</span><b style="color:var(--c-danger)">${naoEncontrados.length}</b></div>
      ${pacotesAtualizados.map(p => U.pacoteDetalhes(p)).join('')}
      ${naoEncontrados.length ? `<p class="small" style="margin-top:.6rem"><b>IDs não encontrados:</b><br/><span class="mono">${naoEncontrados.map(escapeHtml).join(', ')}</span></p>` : ''}
    `;
    toast(`${atualizados.length} atualizados, ${naoEncontrados.length} não encontrados.`, naoEncontrados.length ? 'warn' : 'ok', 4500);
  }

  Router.register('lote', { render });
})();
