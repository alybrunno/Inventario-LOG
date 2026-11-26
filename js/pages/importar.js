/* ============================================================
   pages/importar.js — Fluxo 1: Importação de insucessos (CSV)
   ============================================================ */
(function () {
  const { el, $, toast, parseCSV, extractCity, statusBadge, escapeHtml, todayISO, fmtDate } = window.U;
  const S = window.U.STATUS;

  let parsedRows = [];   // linhas do CSV
  let preview = [];      // [{ id, statusCsv, novoStatus, cidade, jaBipado }]

  async function render(container) {
    container.innerHTML = `
      <h2 class="page-title">Importar Insucessos (CSV)</h2>
      <div class="card">
        <div class="row">
          <label>Arquivo CSV (separador ;)
            <input type="file" id="imp-file" accept=".csv,text/csv" />
          </label>
          <label>DATA_ROTA
            <input type="date" id="imp-data" value="${todayISO()}" />
          </label>
          <label>TRANSPORTADORA
            <input type="text" id="imp-transp" placeholder="Nome da transportadora" />
          </label>
        </div>
        <div class="btn-row">
          <button class="btn btn-ghost" id="imp-preview-btn" disabled>Gerar prévia</button>
          <button class="btn btn-primary" id="imp-confirm-btn" disabled>Processar importação</button>
        </div>
        <p class="muted small">Colunas esperadas: ROTA;PACOTE;MOTIVO;MOTORISTA;ENDERECO;STATUS</p>
      </div>
      <div class="card" id="imp-preview-card" hidden>
        <h3>Prévia <span class="pill-count" id="imp-count">0</span></h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>PACOTE</th><th>STATUS CSV</th><th>→ NOVO STATUS</th><th>CIDADE</th><th>MOTORISTA</th></tr></thead>
            <tbody id="imp-preview-body"></tbody>
          </table>
        </div>
        <p class="muted small">* Pacotes já bipados fisicamente permanecem "Pacote No Piso" (não regridem).</p>
      </div>
    `;

    const fileInput = $('#imp-file', container);
    const previewBtn = $('#imp-preview-btn', container);
    const confirmBtn = $('#imp-confirm-btn', container);

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files[0];
      if (!file) return;
      const text = await file.text();
      const { header, rows } = parseCSV(text, ';');
      if (!header.includes('PACOTE')) {
        toast('CSV inválido: coluna PACOTE não encontrada.', 'error');
        parsedRows = []; previewBtn.disabled = true; return;
      }
      parsedRows = rows.filter(r => (r.PACOTE || '').trim());
      toast(`${parsedRows.length} linhas lidas.`, 'ok');
      previewBtn.disabled = parsedRows.length === 0;
      confirmBtn.disabled = true;
      $('#imp-preview-card', container).hidden = true;
    });

    previewBtn.addEventListener('click', async () => {
      await buildPreview(container);
      confirmBtn.disabled = preview.length === 0;
    });

    confirmBtn.addEventListener('click', async () => {
      const dataRota = $('#imp-data', container).value;
      const transp = $('#imp-transp', container).value.trim();
      if (!dataRota) { toast('Informe a DATA_ROTA.', 'warn'); return; }
      confirmBtn.disabled = true; confirmBtn.innerHTML = '<span class="spinner"></span> Processando...';
      try {
        await processImport(dataRota, transp);
      } catch (e) {
        console.error(e); toast('Erro: ' + (e.message || e), 'error');
      }
      confirmBtn.disabled = false; confirmBtn.textContent = 'Processar importação';
    });
  }

  async function buildPreview(container) {
    const ids = parsedRows.map(r => (r.PACOTE || '').trim());
    const existentes = await DB.getPacotes(ids);
    const mapEx = {};
    existentes.forEach(p => mapEx[p.id] = p);

    preview = parsedRows.map(r => {
      const id = (r.PACOTE || '').trim();
      const statusCsv = (r.STATUS || '').trim().toUpperCase();
      const ex = mapEx[id];
      const jaBipado = ex && ex.bipado_fisicamente === true;
      let novoStatus;
      if (jaBipado) {
        novoStatus = ex.status || S.NO_PISO; // RN-02: não regride; mantém status atual (>= No Piso)
        if (!ex.status) novoStatus = S.NO_PISO;
      } else if (statusCsv === 'PENDENTE') {
        novoStatus = S.EM_ROTA;
      } else if (statusCsv === 'INSUCESSO') {
        novoStatus = S.COM_DRIVER;
      } else {
        novoStatus = ex ? (ex.status || S.COM_DRIVER) : S.COM_DRIVER;
      }
      return {
        id, statusCsv: statusCsv || '—', novoStatus,
        cidade: extractCity(r.ENDERECO), motorista: r.MOTORISTA || '', jaBipado,
        row: r, existente: ex
      };
    });

    const body = $('#imp-preview-body', container);
    body.innerHTML = '';
    preview.slice(0, 300).forEach(p => {
      const tr = el('tr');
      tr.innerHTML = `
        <td class="mono">${escapeHtml(p.id)}</td>
        <td>${escapeHtml(p.statusCsv)}</td>
        <td>${statusBadge(p.novoStatus)}${p.jaBipado ? ' *' : ''}</td>
        <td>${escapeHtml(p.cidade || '—')}</td>
        <td>${escapeHtml(p.motorista || '—')}</td>`;
      body.appendChild(tr);
    });
    $('#imp-count', container).textContent = preview.length;
    $('#imp-preview-card', container).hidden = false;
    if (preview.length > 300) toast('Mostrando 300 de ' + preview.length + ' na prévia.', 'warn');
  }

  async function processImport(dataRota, transportadora) {
    let criados = 0, atualizados = 0, mantidos = 0;
    const operador = Auth.current();
    const opRef = operador ? operador.uid : null;

    // processa em blocos para não travar a UI (RNF-07)
    for (let i = 0; i < preview.length; i++) {
      const p = preview[i];
      const r = p.row;
      const ex = p.existente;

      const base = {
        id_pacote: p.id,
        rota: r.ROTA || (ex ? ex.rota : ''),
        motivo_sistematico: r.MOTIVO || (ex ? ex.motivo_sistematico : ''),
        motorista: r.MOTORISTA || (ex ? ex.motorista : ''),
        endereco: r.ENDERECO || (ex ? ex.endereco : ''),
        cidade: p.cidade || (ex ? ex.cidade : ''),
        status_csv: p.statusCsv,
        data_rota: dataRota,
        transportadora: transportadora || (ex ? ex.transportadora : '')
      };

      if (!ex) {
        base.status = p.novoStatus;
        base.bipado_fisicamente = false;
        base.criado_em = fb.firebase.firestore.FieldValue.serverTimestamp();
        await DB.upsertPacote(p.id, base);
        criados++;
      } else if (p.jaBipado) {
        // RN-02: não regride status; só atualiza dados informativos
        delete base.status;
        await DB.upsertPacote(p.id, base);
        mantidos++;
      } else {
        base.status = p.novoStatus;
        await DB.upsertPacote(p.id, base);
        atualizados++;
      }

      if (i % 25 === 0) await new Promise(r => setTimeout(r, 0)); // cede o thread
    }

    await DB.addHistorico({
      tipo: 'importacao_sistematica',
      operador: opRef,
      detalhes: { total: preview.length, criados, atualizados, mantidos, data_rota: dataRota, transportadora }
    });

    toast(`Importado: ${criados} novos, ${atualizados} atualizados, ${mantidos} mantidos.`, 'ok', 5000);
    parsedRows = []; preview = [];
    Router.navigate('importar');
  }

  Router.register('importar', { render });
})();
