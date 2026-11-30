/* ============================================================
   pages/historicos.js — Fluxo 8: Históricos (4 abas)
   Físicos · Sistemáticos · Devoluções · Movimentações
   ============================================================ */
(function () {
  const { el, $, $$, toast, escapeHtml, fmtDateTime, statusBadge, confirmDialog, todayISO } = window.U;

  const TABS = [
    { key: 'fisicos', label: 'Físicos', tipo: 'registro_fisico' },
    { key: 'sistematicos', label: 'Sistemáticos', tipo: 'importacao_sistematica' },
    { key: 'devolucoes', label: 'Devoluções', tipo: 'devolucao' },
    { key: 'movimentacoes', label: 'Movimentações', tipo: null } // todos
  ];

  let activeTab = 'movimentacoes';

  async function render(container) {
    container.innerHTML = `
      <h2 class="page-title">Históricos</h2>
      <div class="card">
        <div class="tabs" id="hist-tabs"></div>
        <div class="row">
          <label>De <input type="date" id="hist-desde" /></label>
          <label>Até <input type="date" id="hist-ate" value="${todayISO()}" /></label>
          <label style="align-self:end">&nbsp;<button class="btn btn-ghost btn-block" id="hist-filtrar">Filtrar</button></label>
        </div>
      </div>
      <div class="card">
        <div class="table-wrap">
          <table>
            <thead><tr>
              <th>Data/Hora</th><th>Tipo</th><th>Pacote</th>
              <th>Status Ant.</th><th>Status Novo</th><th>Operador</th><th>Detalhes</th><th></th>
            </tr></thead>
            <tbody id="hist-body"><tr><td colspan="8" class="empty">Carregando...</td></tr></tbody>
          </table>
        </div>
      </div>
    `;

    const tabsWrap = $('#hist-tabs', container);
    TABS.forEach(t => {
      const b = el('button', { class: 'tab' + (t.key === activeTab ? ' active' : ''), text: t.label });
      b.addEventListener('click', () => { activeTab = t.key; $$('.tab', tabsWrap).forEach(x => x.classList.remove('active')); b.classList.add('active'); load(container); });
      tabsWrap.appendChild(b);
    });
    $('#hist-filtrar', container).addEventListener('click', () => load(container));

    await load(container);
  }

  async function load(container) {
    const tab = TABS.find(t => t.key === activeTab);
    const desde = $('#hist-desde', container).value || null;
    const ate = $('#hist-ate', container).value || null;
    const body = $('#hist-body', container);
    body.innerHTML = '<tr><td colspan="8" class="empty">Carregando...</td></tr>';

    let rows;
    try {
      rows = await DB.listHistorico({ tipo: tab.tipo, desde, ate });
    } catch (e) {
      // provável índice ausente ao combinar where+orderBy; cai para busca ampla filtrada em memória
      rows = await DB.listHistorico({ desde, ate });
      if (tab.tipo) rows = rows.filter(r => r.tipo === tab.tipo);
    }

    if (!rows.length) { body.innerHTML = '<tr><td colspan="8" class="empty">Nenhum registro no período.</td></tr>'; return; }

    let atuais;
    try {
      const ids = [...new Set(rows.map(r => r.id_pacote).filter(Boolean))];
      atuais = new Map((await U.enriquecerPacotes(await DB.getPacotes(ids))).map(p => [p.id, p]));
    } catch (e) {
      console.error(e); toast('Não foi possível consultar o estado atual dos pacotes.', 'warn');
      atuais = null;
    }

    const tipoLabel = {
      importacao_sistematica: 'Importação', registro_fisico: 'Reg. Físico', tentativa_entrega: 'Tentativa de entrega', segunda_tentativa: '2ª tentativa',
      devolucao: 'Devolução', atualizacao_lote: 'Lote', exclusao: 'Exclusão'
    };

    body.innerHTML = '';
    rows.forEach(r => {
      const tr = el('tr');
      const det = r.detalhes ? JSON.stringify(r.detalhes) : '';
      const atual = r.id_pacote ? (!atuais ? 'Consulta atual indisponível' : atuais.has(r.id_pacote) ? 'Estado atual (não é o evento): ' + U.pacoteDetalhes(atuais.get(r.id_pacote)) : 'Pacote atual não encontrado') : '';
      tr.innerHTML = `
        <td>${fmtDateTime(r.data_hora)}</td>
        <td>${escapeHtml(tipoLabel[r.tipo] || r.tipo)}</td>
        <td class="mono">${escapeHtml(r.id_pacote || '—')}${atual}</td>
        <td>${r.status_anterior ? statusBadge(r.status_anterior) : '—'}</td>
        <td>${r.status_novo ? statusBadge(r.status_novo) : '—'}</td>
        <td>${escapeHtml(r.operador_nome || r.operador || '—')}</td>
        <td class="small muted">${det ? `<details><summary>Dados do evento</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(det)}</pre></details>` : '—'}</td>
        <td></td>`;
      if (Auth.canDelete()) {
        const cell = tr.lastElementChild;
        const del = el('button', { class: 'btn btn-danger btn-sm', text: '🗑' });
        del.addEventListener('click', async () => {
          if (!Auth.requireDelete()) return;
          if (!await confirmDialog('Apagar este registro de histórico?', { title: 'Apagar registro', danger: true })) return;
          await DB.deleteHistorico(r.id);
          // registra a própria exclusão (RN-12)
          await DB.addHistorico({ tipo: 'exclusao', id_pacote: r.id_pacote || null, operador: Auth.current().uid, detalhes: { alvo: 'historico', id: r.id } });
          toast('Registro apagado.', 'ok');
          await load(container);
        });
        cell.appendChild(del);
      }
      body.appendChild(tr);
    });
  }

  Router.register('historicos', { render });
})();
