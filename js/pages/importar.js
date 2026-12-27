/* ============================================================
   pages/importar.js — Fluxo 1: Importação de insucessos (CSV)
   ============================================================ */
(function () {
  const { el, $, toast, parseCSV, extractCity, statusBadge, escapeHtml, todayISO, fmtDate, normalizeId } = window.U;
  const S = window.U.STATUS;

  async function render(container) {
    let parsedRows = [];
    let colunaMotivo = null;
    let preview = [];
    let generation = 0;
    let processing = false;
    container.innerHTML = `
      <h2 class="page-title">Importar Insucessos (CSV)</h2>
      <div class="card">
        <div class="row">
          <label>Arquivo CSV (separado por vírgula ou ponto e vírgula)
            <input type="file" id="imp-file" accept=".csv,text/csv" />
          </label>
          <label>DATA_ROTA
            <input type="date" id="imp-data" value="${todayISO()}" />
          </label>
          <label>TRANSPORTADORA
            <select id="imp-transp"><option value="">Selecione</option>${U.TRANSPORTADORAS.map(transportadora => `<option value="${escapeHtml(transportadora)}">${escapeHtml(transportadora)}</option>`).join('')}</select>
          </label>
        </div>
        <div class="btn-row">
          <button class="btn btn-ghost" id="imp-preview-btn" disabled>Gerar prévia</button>
          <button class="btn btn-primary" id="imp-confirm-btn" disabled>Processar importação</button>
        </div>
        <p class="muted small">Colunas esperadas: ROTA;PACOTE;MOTIVO;MOTORISTA;CIDADE;STATUS. Também são aceitos MOTIVO SISTEMÁTICO no lugar de MOTIVO e ENDERECO no lugar de CIDADE.</p>
      </div>
      <div class="card" id="imp-preview-card" hidden>
        <h3>Prévia <span class="pill-count" id="imp-count">0</span></h3>
        <div id="imp-summary"></div>
        <p class="muted small">Confirmação significa tentativa efetiva de entrega, contato ou comprovação; não significa nova entrega. Pacotes já registrados fisicamente serão ignorados integralmente. Pacotes reservados mantêm o status da reserva; os demais campos seguem as regras normais.</p>
        <div id="imp-preview-body" class="import-preview-list"></div>
      </div>`;

    const fileInput = $('#imp-file', container);
    const dateInput = $('#imp-data', container);
    const carrierInput = $('#imp-transp', container);
    const previewBtn = $('#imp-preview-btn', container);
    const confirmBtn = $('#imp-confirm-btn', container);
    const previewCard = $('#imp-preview-card', container);

    function updateSummary() {
      const operador = Auth.current();
      $('#imp-summary', container).innerHTML = `<p><b>Operador:</b> ${escapeHtml(operador ? operador.nome : '—')} (UID: ${escapeHtml(operador ? operador.uid : '—')}) · <b>Data da rota:</b> ${escapeHtml(fmtDate(dateInput.value))} · <b>Transportadora:</b> ${escapeHtml(carrierInput.value || 'Não selecionada')} · <b>Importação:</b> data e hora serão registradas ao processar.</p><p><b>Ignorados (já registrados fisicamente):</b> ${preview.filter(p => p.jaBipado).length}</p>`;
    }
    dateInput.addEventListener('change', updateSummary);
    carrierInput.addEventListener('change', updateSummary);

    fileInput.addEventListener('change', async () => {
      const current = ++generation;
      parsedRows = []; colunaMotivo = null; preview = [];
      previewBtn.disabled = true; confirmBtn.disabled = true; previewCard.hidden = true;
      const file = fileInput.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        if (current !== generation) return;
        const { header, rows } = parseCSV(text);
        if (!header.includes('PACOTE')) { toast('CSV inválido: coluna PACOTE não encontrada.', 'error'); return; }
        const semCidade = !header.includes('CIDADE') && !header.includes('ENDERECO');
        colunaMotivo = header.includes('MOTIVO') ? 'MOTIVO' : header.find(h => h.replace(/\s+/g, ' ') === 'MOTIVO SISTEMATICO') || null;
        const validRows = rows.filter(r => normalizeId(r.PACOTE));
        const ids = validRows.map(r => normalizeId(r.PACOTE));
        if (new Set(ids).size !== ids.length) { toast('CSV contém pacotes duplicados. Corrija o arquivo antes de importar.', 'error'); return; }
        parsedRows = validRows;
        toast(`${parsedRows.length} linhas lidas.${semCidade ? ' CSV sem coluna CIDADE ou ENDERECO; a cidade não será informada.' : ''}${!colunaMotivo ? ' CSV sem coluna MOTIVO ou MOTIVO SISTEMÁTICO; o motivo sistemático não será informado.' : ''}`, semCidade || !colunaMotivo ? 'warn' : 'ok');
        previewBtn.disabled = parsedRows.length === 0;
      } catch (e) {
        if (current === generation) toast('Erro ao ler CSV: ' + (e.message || e), 'error');
      }
    });

    previewBtn.addEventListener('click', async () => {
      const current = ++generation;
      const anteriores = new Map(preview.map(p => [p.id, p]));
      preview = []; confirmBtn.disabled = true; previewCard.hidden = true; previewBtn.disabled = true;
      try {
        const rows = parsedRows;
        const existentes = await U.enriquecerPacotes(await DB.getPacotes(rows.map(r => normalizeId(r.PACOTE))));
        if (current !== generation) return;
        const mapEx = new Map(existentes.map(p => [p.id, p]));
        preview = rows.map(r => {
          const id = normalizeId(r.PACOTE);
          const statusCsv = (r.STATUS || '').trim().toUpperCase();
          const existente = mapEx.get(id);
          const jaBipado = existente && existente.bipado_fisicamente === true;
          const novoStatus = jaBipado || existente && existente.reserva_ativa ? (existente.status || S.NO_PISO) :
            statusCsv === 'PENDENTE' ? S.EM_ROTA : statusCsv === 'INSUCESSO' ? S.COM_DRIVER : (existente && existente.status || S.COM_DRIVER);
          const anterior = anteriores.get(id);
          return { id, statusCsv, novoStatus, cidade: Object.prototype.hasOwnProperty.call(r, 'CIDADE') ? r.CIDADE.trim() : extractCity(r.ENDERECO), motorista: r.MOTORISTA || '', motivoSistematico: colunaMotivo ? r[colunaMotivo] || '' : '', motivoReal: anterior && anterior.motivoAlterado ? anterior.motivoReal : existente && existente.motivo_real || '', reversao: anterior && anterior.reversaoAlterada ? anterior.reversao : existente && existente.tentativa_reversao === true ? 'sim' : existente && existente.tentativa_reversao === false ? 'nao' : '', motivoAlterado: !!(anterior && anterior.motivoAlterado), reversaoAlterada: !!(anterior && anterior.reversaoAlterada), jaBipado, row: r, existente };
        });
        const body = $('#imp-preview-body', container);
        body.innerHTML = '';
        preview.forEach(p => {
          const tr = el('article', { class: 'import-package' });
          tr.innerHTML = `<div class="import-package-heading"><strong>Pacote ${escapeHtml(p.id)}</strong><span>${statusBadge(p.novoStatus)}${p.jaBipado ? ' — Ignorado (já registrado fisicamente)' : ''}</span></div><div class="import-package-info"><div><b>Status CSV:</b> ${escapeHtml(p.statusCsv || 'Não informado')}</div><div><b>Cidade:</b> ${escapeHtml(p.cidade || 'Não informado')}</div><div><b>Motorista:</b> ${escapeHtml(p.motorista || 'Não informado')}</div><div><b>Motivo sistemático (CSV):</b> ${escapeHtml(p.motivoSistematico || 'Não informado')}</div></div><div class="import-package-fields"><label>Motivo real<select data-campo="motivo" aria-label="Motivo real do pacote ${escapeHtml(p.id)}">${U.motivoOptions(p.motivoReal)}</select></label><label>Confirmação de tentativa de entrega, contato ou comprovação<select data-campo="reversao" aria-label="Confirmação de tentativa do pacote ${escapeHtml(p.id)}"><option value="">Não informado</option><option value="sim">Sim</option><option value="nao">Não</option></select></label></div>${p.existente ? U.pacoteDetalhes(p.existente) : '<span class="muted small">Pacote novo</span>'}`;
          const motivo = $('[data-campo="motivo"]', tr);
          const reversao = $('[data-campo="reversao"]', tr);
          reversao.value = p.reversao;
          motivo.disabled = reversao.disabled = !!p.jaBipado;
          motivo.addEventListener('change', () => { p.motivoReal = motivo.value; p.motivoAlterado = true; });
          reversao.addEventListener('change', () => { p.reversao = reversao.value; p.reversaoAlterada = true; });
          body.appendChild(tr);
        });
        $('#imp-count', container).textContent = preview.length;
        updateSummary();
        previewCard.hidden = false; confirmBtn.disabled = preview.length === 0;
      } catch (e) {
        if (current === generation) toast('Erro ao gerar prévia: ' + (e.message || e), 'error');
      } finally {
        if (current === generation) previewBtn.disabled = parsedRows.length === 0;
      }
    });

    confirmBtn.addEventListener('click', async () => {
      if (processing || !preview.length) return;
      const dataRota = dateInput.value;
      const transportadora = carrierInput.value;
      const operador = Auth.current();
      if (!dataRota) { toast('Informe a DATA_ROTA.', 'warn'); return; }
      if (!U.TRANSPORTADORAS.includes(transportadora)) { toast('Selecione a transportadora.', 'warn'); return; }
      if (!operador || !operador.uid || !operador.nome || operador.nome_auto || operador._perfilIncompleto) { toast('É necessário carregar o nome real do operador autenticado.', 'warn'); return; }
      processing = true; confirmBtn.disabled = true; previewBtn.disabled = true;
      fileInput.disabled = true; dateInput.disabled = true; carrierInput.disabled = true;
      previewCard.querySelectorAll('input, select').forEach(control => { control.disabled = true; });
      confirmBtn.textContent = 'Processando...';
      try {
        let criados = 0, atualizados = 0, ignorados = 0, reservados = 0;
        const devolucoesAbertas = await DB.listDevolucoes('aberta');
        const gruposPorPacote = new Map();
        devolucoesAbertas.forEach(devolucao => (devolucao.pacotes || []).forEach(id => {
          id = normalizeId(id);
          if (!gruposPorPacote.has(id)) gruposPorPacote.set(id, []);
          gruposPorPacote.get(id).push(devolucao.id);
        }));
        for (const p of preview) {
          const r = p.row;
          const dados = { id_pacote: p.id, rota: r.ROTA || '', motivo_sistematico: p.motivoSistematico, motorista: p.motorista, cidade: p.cidade, status_csv: p.statusCsv, data_rota: dataRota, transportadora, operador_importacao: operador.uid, operador_importacao_nome: operador.nome };
          const resultado = await DB.importarPacote(p.id, dados, p.statusCsv, { devolucoesAbertas: gruposPorPacote.get(p.id) || [], motivoReal: p.motivoAlterado, motivo_real: p.motivoReal, reversao: p.reversaoAlterada, tentativa_reversao: p.reversao === 'sim' ? true : p.reversao === 'nao' ? false : null });
          if (resultado === 'criado') criados++;
          else if (resultado === 'ignorado') ignorados++;
          else { atualizados++; if (resultado === 'atualizado_reservado') reservados++; }
        }
        await DB.addHistorico({ tipo: 'importacao_sistematica', operador: operador.uid, operador_nome: operador.nome, detalhes: { total: preview.length, criados, atualizados, ignorados, reservados, data_rota: dataRota, transportadora } });
        toast(`Importado: ${criados} novos, ${atualizados} atualizados (${reservados} com status de reserva preservado), ${ignorados} ignorados (já registrados fisicamente).`, 'ok', 5000);
        preview = []; parsedRows = [];
        Router.navigate('importar');
      } catch (e) {
        console.error('Falha inesperada.', e && (e.code || e.name)); toast('Erro: ' + (e.message || e), 'error');
      } finally {
        processing = false; confirmBtn.disabled = preview.length === 0; previewBtn.disabled = parsedRows.length === 0;
        fileInput.disabled = false; dateInput.disabled = false; carrierInput.disabled = false;
        Array.from($('#imp-preview-body', container).children).forEach((item, index) => item.querySelectorAll('input, select').forEach(control => { control.disabled = !!preview[index]?.jaBipado; }));
        confirmBtn.textContent = 'Processar importação';
      }
    });
  }

  Router.register('importar', { render });
})();
