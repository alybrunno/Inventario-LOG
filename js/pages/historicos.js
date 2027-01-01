/* ============================================================
   pages/historicos.js — Fluxo 8: Históricos (4 abas)
   Físicos · Sistemáticos · Devoluções · Movimentações
   ============================================================ */
(function () {
  const { el, $, $$, toast, escapeHtml, fmtDateTime, statusBadge, confirmDialog, todayISO } = window.U;

  const TABS = [
    { key: 'fisicos', label: 'Físicos', tipo: 'registro_fisico' },
    { key: 'sistematicos', label: 'Sistemáticos', tipo: ['importacao_sistematica', 'motivo_preenchido_importacao'] },
    { key: 'devolucoes', label: 'Devoluções', tipo: 'devolucao' },
    { key: 'movimentacoes', label: 'Movimentações', tipo: null },
    { key: 'comprovantes', label: 'Comprovantes', tipo: null }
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
          <label id="hist-busca-label" hidden>Pacote <input type="search" id="hist-busca" placeholder="Buscar pacote" /></label>
          <label id="hist-motorista-label" hidden>Motorista <input id="hist-motorista" list="hist-motoristas" placeholder="Busque ou selecione" autocomplete="off" /><datalist id="hist-motoristas"></datalist></label>
          <label style="align-self:end">&nbsp;<button class="btn btn-ghost btn-block" id="hist-filtrar">Filtrar</button></label>
        </div>
      </div>
      <div class="card" id="hist-eventos">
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
      <div class="card" id="hist-comprovantes" hidden></div>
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

  async function loadComprovantes(container, desde, ate) {
    const area = $('#hist-comprovantes', container);
    area.innerHTML = '<p class="empty">Carregando comprovantes...</p>';
    try {
      const documentos = await DB.listComprovantes();
      if (activeTab !== 'comprovantes') return;
      const cadastrados = await DB.listMotoristas();
      const todosGrupos = Receipts.agruparComprovantes(documentos.filter(doc => doc.tipo === 'insucesso' || doc.tipo === 'insucesso_registro'));
      const porChave = new Map();
      [...cadastrados, ...todosGrupos.map(grupo => grupo.motorista)].forEach(nome => {
        const chave = DB.normalizarMotorista(nome);
        if (chave && !porChave.has(chave)) porChave.set(chave, nome);
      });
      const motoristas = [...porChave.values()];
      $('#hist-motoristas', container).innerHTML = motoristas.map(nome => `<option value="${escapeHtml(nome)}"></option>`).join('');
      const busca = $('#hist-busca', container).value.trim().toLocaleLowerCase('pt-BR');
      const motoristaInformado = $('#hist-motorista', container).value.trim();
      const motorista = motoristas.find(nome => DB.normalizarMotorista(nome) === DB.normalizarMotorista(motoristaInformado));
      if (motoristaInformado && !motorista) { area.innerHTML = '<p class="empty">Selecione um motorista da lista de comprovantes ou cadastrados.</p>'; return; }
      const inicio = desde ? new Date(desde + 'T00:00:00').getTime() : null;
      const fim = ate ? new Date(ate + 'T23:59:59.999').getTime() : null;
      const grupos = todosGrupos.filter(grupo => {
        const data = Receipts.instante(grupo.dataHora);
        return (!data || ((!inicio || data >= inicio) && (!fim || data <= fim))) && (!busca || grupo.pacotes.some(p => String(p.id).toLocaleLowerCase('pt-BR').includes(busca))) && (!motorista || DB.normalizarMotorista(grupo.motorista) === DB.normalizarMotorista(motorista));
      });
      area.innerHTML = '<p class="muted small">Agrupados por sessão e motorista; período pela primeira confirmação. Comprovantes antigos podem ter dados incompletos.</p>';
      if (!grupos.length) { area.innerHTML += '<p class="empty">Nenhum comprovante encontrado.</p>'; return; }
      grupos.forEach(grupo => {
        const item = el('div', { class: 'list-item', style: 'flex-wrap:wrap;overflow-wrap:anywhere' });
        const detalhes = el('div', { class: 'grow' });
        detalhes.innerHTML = `<b>Comprovante ${escapeHtml(grupo.id)}</b><div>${escapeHtml(fmtDateTime(grupo.dataHora))} · Motorista: ${escapeHtml(grupo.motorista)} · Operador: ${escapeHtml(grupo.operador)} · ${grupo.pacotes.length} pacote(s)${grupo.legado ? ' · Registro antigo' : ''}</div>`;
        const abrir = el('button', { class: 'btn btn-primary', text: 'Abrir / reemitir' });
        abrir.addEventListener('click', () => Receipts.abrirComprovante(grupo));
        item.appendChild(detalhes); item.appendChild(abrir); area.appendChild(item);
      });
    } catch (e) { area.innerHTML = '<p class="empty">Erro ao carregar comprovantes. Tente novamente.</p>'; toast('Erro ao carregar comprovantes: ' + (e.message || e), 'error'); }
  }

  async function load(container) {
    const tab = TABS.find(t => t.key === activeTab);
    const desde = $('#hist-desde', container).value || null;
    const ate = $('#hist-ate', container).value || null;
    const comprovantes = tab.key === 'comprovantes';
    $('#hist-eventos', container).hidden = comprovantes;
    $('#hist-comprovantes', container).hidden = !comprovantes;
    $('#hist-busca-label', container).hidden = !comprovantes;
    $('#hist-motorista-label', container).hidden = !comprovantes;
    if (comprovantes) return loadComprovantes(container, desde, ate);
    const body = $('#hist-body', container);
    body.innerHTML = '<tr><td colspan="8" class="empty">Carregando...</td></tr>';

    let rows;
    try {
      rows = await DB.listHistorico({ tipo: tab.tipo, desde, ate });
    } catch (e) {
      // provável índice ausente ao combinar where+orderBy; cai para busca ampla filtrada em memória
      rows = await DB.listHistorico({ desde, ate });
      if (tab.tipo) rows = rows.filter(r => (Array.isArray(tab.tipo) ? tab.tipo : [tab.tipo]).includes(r.tipo));
    }

    if (!rows.length) { body.innerHTML = '<tr><td colspan="8" class="empty">Nenhum registro no período.</td></tr>'; return; }

    let atuais;
    try {
      const ids = [...new Set(rows.map(r => r.id_pacote).filter(Boolean))];
      atuais = new Map((await U.enriquecerPacotes(await DB.getPacotes(ids))).map(p => [p.id, p]));
    } catch (e) {
      console.error('Falha inesperada.', e && (e.code || e.name)); toast('Não foi possível consultar o estado atual dos pacotes.', 'warn');
      atuais = null;
    }

    const tipoLabel = {
      importacao_sistematica: 'Importação', motivo_preenchido_importacao: 'Motivo preenchido pela importação', registro_fisico: 'Reg. Físico', leitura_desfeita: 'Leitura desfeita', tentativa_desfeita: 'Saída desfeita', tentativa_entrega: 'Tentativa de entrega', segunda_tentativa: '2ª tentativa',
      devolucao: 'Devolução', ambulancia: 'Ambulância', atualizacao_lote: 'Lote', exclusao: 'Exclusão'
    };

    let nomesDev = new Map();
    try { nomesDev = await DB.nomesDevolucoes(rows.map(r => r.detalhes && r.detalhes.devolucao_id).filter(Boolean)); } catch (e) { /* mantém os ids */ }
    body.innerHTML = '';
    rows.forEach(r => {
      const tr = el('tr');
      const dd = r.detalhes && r.detalhes.devolucao_id && nomesDev.get(r.detalhes.devolucao_id);
      const det = r.detalhes ? JSON.stringify(dd && dd !== r.detalhes.devolucao_id ? { ...r.detalhes, devolucao_nome: dd } : r.detalhes, (chave, valor) => ['motivo_real', 'tentativa_reversao'].includes(chave) ? undefined : valor) : '';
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
