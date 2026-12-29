/* ============================================================
   pages/dashboard.js
   ============================================================ */
(function () {
  const { el, statusBadge, STATUS_ORDER, FINALIZADOS, daysBetween, escapeHtml, modal } = window.U;

  // Pacotes pendentes que precisam de atenção (card "Total de pacotes").
  const PENDENTES_TOTAL = [U.STATUS.EM_ROTA, U.STATUS.COM_DRIVER, U.STATUS.NO_PISO, U.STATUS.MOTORISTA_2TENT, U.STATUS.MOTORISTA_3TENT, U.STATUS.AGUARDANDO_RETIRADA, U.STATUS.PARA_3TENT, U.STATUS.AMBULANCIA_2, U.STATUS.AMBULANCIA_3, U.STATUS.AMBULANCIA_MAIS];
  const precisaDevolucao = pacote => pacote.status === U.STATUS.PARA_DEVOLUCAO || pacote.precisa_devolucao === true && pacote.status === U.STATUS.NO_PISO;

  const CACHE_MS = 10 * 60 * 1000;
  let allPacotes = [];
  let listModal = null;
  let cachePacotes = null;
  let cacheEm = 0;
  let operadoresCache = new Map();
  let abrindoLista = false;

  const skeleton = () => `<div class="dash-skel" aria-busy="true" aria-label="Carregando dashboard"><div class="dash-skel-line dash-skel-title"></div><div class="dash-skel-grid">${'<div class="dash-skel-block dash-skel-card"></div>'.repeat(6)}</div><div class="dash-skel-block dash-skel-panel"></div><div class="dash-skel-row"><div class="dash-skel-block"></div><div class="dash-skel-block"></div></div></div>`;

  // Mostra imediatamente o último resultado (se recente) e/ou um esqueleto; os números exibidos
  // sempre vêm do mesmo cálculo e são redesenhados com os dados atuais assim que a consulta termina.
  async function render(container) {
    const recente = cachePacotes && Date.now() - cacheEm < CACHE_MS;
    if (recente) desenhar(container, cachePacotes, true);
    else container.innerHTML = skeleton();
    const pacotes = await DB.listPacotes();
    cachePacotes = pacotes; cacheEm = Date.now();
    const ainda = container.firstElementChild;
    if (!container.isConnected || !ainda || !(ainda.id === 'dash-view' || ainda.classList.contains('dash-skel'))) return;
    operadoresCache = new Map();
    desenhar(container, pacotes, false);
  }

  function desenhar(container, pacotes, atualizando) {
    allPacotes = pacotes;

    // contagem por status
    const counts = {};
    STATUS_ORDER.forEach(s => counts[s] = 0);
    pacotes.forEach(p => { const status = U.normalizarStatus(p.status); counts[status] = (counts[status] || 0) + 1; });

    // atrasos (RN-14): só pacotes não finalizados, a partir de data_rota
    const faixas = { d1: 0, d3: 0, d5: 0, d15: 0 };
    const ativos = pacotes.filter(p => !FINALIZADOS.includes(p.status));
    ativos.forEach(p => {
      const d = daysBetween(p.data_rota);
      if (d == null) return;
      if (d >= 15) faixas.d15++;
      else if (d >= 5) faixas.d5++;
      else if (d >= 3) faixas.d3++;
      else if (d >= 1) faixas.d1++;
    });

    // ofensores (apenas pacotes insucesso/ativos)
    const porMotorista = {}, porCidade = {};
    pacotes.forEach(p => {
      if (p.motorista) porMotorista[p.motorista] = (porMotorista[p.motorista] || 0) + 1;
      if (p.cidade) porCidade[p.cidade] = (porCidade[p.cidade] || 0) + 1;
    });
    const topMotorista = topEntry(porMotorista);
    const topCidade = topEntry(porCidade);
    const motivosSistematicos = agruparMotivos(pacotes, 'motivo_sistematico');

    // Total = apenas pacotes PENDENTES que precisam de atenção:
    // Em Rota + Pacote Com Driver + Pacote No Piso + Motorista 2ª e 3ª Tentativa.
    // Não inclui status de devolução nem finalizados.
    const pendentes = pacotes.filter(p => PENDENTES_TOTAL.includes(U.normalizarStatus(p.status)));
    const total = pendentes.length;
    const totalAtivos = ativos.length;
    const finalizados = counts[U.STATUS.ENTREGUE] + counts[U.STATUS.RESOLVIDO];
    const chartStatuses = STATUS_ORDER.concat(Object.keys(counts).filter(status => !STATUS_ORDER.includes(status)));
    const chartColors = Array.from({ length: 16 }, (_, index) => `var(--chart-${index + 1})`);
    let chartOffset = 0;
    const chartSegments = chartStatuses.map((status, index) => {
      const amount = counts[status] || 0;
      const fraction = pacotes.length ? amount / pacotes.length * 100 : 0;
      const circle = `<circle cx="60" cy="60" r="46" pathLength="100" fill="none" stroke="${chartColors[index % chartColors.length]}" stroke-width="12" stroke-dasharray="${fraction} ${100 - fraction}" stroke-dashoffset="${-chartOffset}"></circle>`;
      chartOffset += fraction;
      return circle;
    }).join('');
    const dayKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const today = new Date();
    const dailyRoutes = Array.from({ length: 14 }, (_, index) => {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 13 + index);
      return { key: dayKey(date), label: date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), count: 0 };
    });
    const dailyByKey = new Map(dailyRoutes.map(day => [day.key, day]));
    pacotes.forEach(pacote => {
      let date;
      try { date = U.parseDateFlexible(pacote.data_rota); } catch (_) { return; }
      if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return;
      if (typeof pacote.data_rota === 'string') {
        const raw = pacote.data_rota.trim();
        const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
        const brazilian = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
        const sourceKey = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : brazilian ? `${brazilian[3]}-${brazilian[2]}-${brazilian[1]}` : null;
        if (sourceKey && sourceKey !== dayKey(date)) return;
      }
      const day = dailyByKey.get(dayKey(date));
      if (day) day.count++;
    });
    const dailyTotal = dailyRoutes.reduce((sum, day) => sum + day.count, 0);
    const dailyMax = Math.max(1, ...dailyRoutes.map(day => day.count));
    const dailyPoints = dailyRoutes.map((day, index) => ({ ...day, x: 30 + index * 410 / 13, y: 122 - day.count / dailyMax * 94 }));

    container.innerHTML = `
      <div id="dash-view">
      <div class="dashboard-heading"><div><span class="dashboard-eyebrow">VISÃO GERAL · OPERAÇÃO</span><h2 class="page-title">Dashboard</h2></div><p>Um panorama dos pacotes e pontos de atenção.${atualizando ? ' <span class="dash-refresh" role="status">Atualizando…</span>' : ''}</p></div>

      <div class="stat-grid" style="margin-bottom:1rem">
        <div class="stat clickable" data-filter="total"><div class="num">${total}</div><div class="lbl">Total de pacotes</div></div>
        <div class="stat warn clickable" data-filter="ativos"><div class="num">${totalAtivos}</div><div class="lbl">Ativos (em aberto)</div></div>
        <div class="stat ok clickable" data-filter="finalizados"><div class="num">${finalizados}</div><div class="lbl">Finalizados</div></div>
        <div class="stat danger clickable" data-filter="atraso" data-faixa="d15"><div class="num">${faixas.d15}</div><div class="lbl">Atraso 15+ dias</div></div>
        <div class="stat danger clickable" data-filter="precisa-devolucao"><div class="num">${pacotes.filter(precisaDevolucao).length}</div><div class="lbl">Precisam ir para devolução</div></div>
        <div class="stat warn clickable" data-filter="faltantes"><div class="num">${pacotes.filter(p => p.pacote_faltante === true).length}</div><div class="lbl">Pacotes faltantes</div></div>
        <div class="stat clickable" data-filter="transportadora" data-valor="LOG SERVIÇOS"><div class="num">${ativos.filter(p => p.transportadora === 'LOG SERVIÇOS').length}</div><div class="lbl">LOG SERVIÇOS</div><small>Pacotes ativos no inventário</small></div>
        <div class="stat clickable" data-filter="transportadora" data-valor="MELI EXTRA"><div class="num">${ativos.filter(p => p.transportadora === 'MELI EXTRA').length}</div><div class="lbl">MELI EXTRA</div><small>Pacotes ativos no inventário</small></div>
      </div>

      <div class="card dashboard-status-card">
        <div class="dashboard-section-heading"><div><span class="dashboard-eyebrow">DISTRIBUIÇÃO</span><h3>Pacotes por status</h3></div><span class="muted small">Contagem por situação</span></div>
        <div class="dashboard-distribution">
          <div class="dashboard-donut-wrap" role="img" aria-label="Distribuição dos ${pacotes.length} pacotes por status. As contagens completas estão disponíveis na legenda abaixo.">
            <svg class="dashboard-donut" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="46" fill="none" stroke="var(--donut-track)" stroke-width="12"></circle><g transform="rotate(-90 60 60)">${chartSegments}</g></svg>
            <div class="dashboard-donut-center" aria-hidden="true"><strong>${pacotes.length}</strong><span>pacotes</span></div>
          </div>
          <div class="dashboard-trend">
            <span class="dashboard-eyebrow">DATA DE ROTA · ÚLTIMOS 14 DIAS</span>
            <h4>Pacotes por dia</h4>
            <p>Pacotes agrupados pela data de rota, incluindo hoje.</p>
            ${dailyTotal ? `<svg class="dashboard-trend-chart" viewBox="0 0 460 160" role="img" aria-label="Pacotes por data de rota nos últimos 14 dias.">
              <path class="trend-grid" d="M30 28H440 M30 75H440 M30 122H440"></path>
              <text class="trend-axis" x="24" y="32" text-anchor="end">${dailyMax}</text><text class="trend-axis" x="24" y="126" text-anchor="end">0</text>
              <polyline class="trend-line" points="${dailyPoints.map(day => `${day.x},${day.y}`).join(' ')}"></polyline>
              ${dailyPoints.map(day => `<circle class="trend-point" cx="${day.x}" cy="${day.y}" r="3.5"><title>${day.label}: ${day.count} pacote(s)</title></circle>`).join('')}
              ${dailyPoints.filter((day, index) => [0, 3, 6, 9, 13].includes(index)).map(day => `<text class="trend-axis" x="${day.x}" y="147" text-anchor="middle">${day.label}</text>`).join('')}
            </svg><div class="trend-accessible">${dailyRoutes.map(day => `${day.label}: ${day.count} pacote(s)`).join('; ')}</div>` : '<p class="trend-empty">Nenhuma data de rota nos últimos 14 dias.</p>'}
          </div>
        </div>
        <div id="dash-status"></div>
      </div>

      <div class="row">
        <div class="card">
          <h3>Pacotes atrasados</h3>
          <div class="kv clickable" data-filter="atraso" data-faixa="d1"><span>⏱ 1 dia</span><b>${faixas.d1}</b></div>
          <div class="kv clickable" data-filter="atraso" data-faixa="d3"><span>⏱ 3 dias</span><b>${faixas.d3}</b></div>
          <div class="kv clickable" data-filter="atraso" data-faixa="d5"><span>⏱ 5+ dias</span><b>${faixas.d5}</b></div>
          <div class="kv clickable" data-filter="atraso" data-faixa="d15"><span>⏱ 15+ dias</span><b style="color:#d00000">${faixas.d15}</b></div>
          <p class="muted small" style="margin-top:.6rem">Contado de DATA_ROTA até hoje, apenas pacotes não finalizados.</p>
          <h4 style="margin-top:1rem">Top 5 motivos sistemáticos</h4>
          ${rankHtml(motivosSistematicos.contagens, 'motivo_sistematico', motivosSistematicos.rotulos)}
        </div>
        <div class="card">
          <h3>Ofensores</h3>
          <div class="kv${topMotorista ? ' clickable' : ''}" ${topMotorista ? `data-filter="motorista" data-valor="${escapeHtml(topMotorista.k)}"` : ''}><span>🚚 Motorista ofensor</span><b>${escapeHtml(topMotorista ? topMotorista.k : '—')}${topMotorista ? ' ('+topMotorista.v+')' : ''}</b></div>
          <div class="kv${topCidade ? ' clickable' : ''}" ${topCidade ? `data-filter="cidade" data-valor="${escapeHtml(topCidade.k)}"` : ''}><span>📍 Cidade ofensora</span><b>${escapeHtml(topCidade ? topCidade.k : '—')}${topCidade ? ' ('+topCidade.v+')' : ''}</b></div>
          <h4 style="margin-top:1rem">Top 5 motoristas</h4>
          ${rankHtml(porMotorista, 'motorista')}
          <h4 style="margin-top:1rem">Top 5 cidades</h4>
          ${rankHtml(porCidade, 'cidade')}
        </div>
      </div>
      </div>
    `;

    const dashStatus = container.querySelector('#dash-status');
    const grid = el('div', { class: 'dashboard-legend' });
    chartStatuses.forEach((status, index) => {
      const missing = status === 'undefined' || status === 'null';
      const card = missing ? el('div', { class: 'dashboard-legend-item' }) : el('button', { type: 'button', class: 'dashboard-legend-item clickable', 'data-filter': 'status', 'data-valor': status });
      card.innerHTML = `<span class="dashboard-legend-dot" style="background:${chartColors[index % chartColors.length]}" aria-hidden="true"></span><span class="dashboard-legend-label">${escapeHtml(status === 'undefined' || status === 'null' ? 'Status não informado' : status)}</span><b class="num">${counts[status] || 0}</b>`;
      grid.appendChild(card);
    });
    dashStatus.appendChild(grid);

    // ---- delegação de clique em todos os elementos filtráveis ----
    const view = container.querySelector('#dash-view');
    view.querySelectorAll('[data-filter]:not(button)').forEach(node => { node.setAttribute('role', 'button'); node.tabIndex = 0; });
    view.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-filter]:not(button)')) { e.preventDefault(); e.target.click(); }
    });
    view.addEventListener('click', (e) => {
      const node = e.target.closest('[data-filter]');
      if (!node || !view.contains(node)) return;
      handleFilterClick(node);
    });
  }

  async function handleFilterClick(node) {
    const filter = node.getAttribute('data-filter');
    const valor = node.getAttribute('data-valor');
    const faixa = node.getAttribute('data-faixa');
    let list = [];
    let title = '';

    switch (filter) {
      case 'total':
        list = allPacotes.filter(p => PENDENTES_TOTAL.includes(U.normalizarStatus(p.status)));
        title = 'Total de pacotes';
        break;
      case 'ativos':
        list = allPacotes.filter(p => !FINALIZADOS.includes(p.status));
        title = 'Ativos (em aberto)';
        break;
      case 'finalizados':
        list = allPacotes.filter(p => p.status === U.STATUS.ENTREGUE || p.status === U.STATUS.RESOLVIDO);
        title = 'Finalizados';
        break;
      case 'precisa-devolucao':
        list = allPacotes.filter(precisaDevolucao);
        title = 'Precisam ir para devolução';
        break;
      case 'faltantes':
        list = allPacotes.filter(p => p.pacote_faltante === true);
        title = 'Pacotes faltantes';
        break;
      case 'status':
        list = allPacotes.filter(p => U.normalizarStatus(p.status) === U.normalizarStatus(valor));
        title = valor;
        break;
      case 'motorista':
        list = allPacotes.filter(p => p.motorista === valor);
        title = 'Motorista: ' + valor;
        break;
      case 'cidade':
        list = allPacotes.filter(p => p.cidade === valor);
        title = 'Cidade: ' + valor;
        break;
      case 'transportadora':
        list = allPacotes.filter(p => !FINALIZADOS.includes(p.status) && p.transportadora === valor);
        title = valor;
        break;
      case 'motivo_sistematico':
        list = allPacotes.filter(p => normalizarMotivo(p[filter]) === valor);
        title = 'Motivo sistemático: ' + (node.querySelector('span')?.textContent || valor);
        break;
      case 'atraso':
        list = filterAtraso(faixa);
        title = atrasoLabel(faixa);
        break;
      default:
        return;
    }
    if (abrindoLista) return;
    abrindoLista = true;
    node.setAttribute('aria-busy', 'true');
    try { await openListModal(title, list); }
    finally { abrindoLista = false; node.removeAttribute('aria-busy'); }
  }

  async function enriquecerLista(list) {
    const faltam = list.filter(p => !operadoresCache.has(p.id));
    if (faltam.length) {
      const enriquecidos = await U.enriquecerPacotes(faltam);
      enriquecidos.forEach(p => { if (!p._registroFisico || p._registroFisico.nome !== 'Consulta indisponível') operadoresCache.set(p.id, p._registroFisico); });
      return list.map(p => operadoresCache.has(p.id) ? { ...p, _registroFisico: operadoresCache.get(p.id) } : (enriquecidos.find(e => e.id === p.id) || p));
    }
    return list.map(p => ({ ...p, _registroFisico: operadoresCache.get(p.id) }));
  }

  function filterAtraso(faixa) {
    const ativos = allPacotes.filter(p => !FINALIZADOS.includes(p.status));
    return ativos.filter(p => {
      const d = daysBetween(p.data_rota);
      if (d == null) return false;
      if (faixa === 'd15') return d >= 15;
      if (faixa === 'd5') return d >= 5 && d < 15;
      if (faixa === 'd3') return d >= 3 && d < 5;
      if (faixa === 'd1') return d >= 1 && d < 3;
      return false;
    });
  }

  function atrasoLabel(faixa) {
    return {
      d1: 'Atraso de 1 dia', d3: 'Atraso de 3 dias',
      d5: 'Atraso de 5+ dias', d15: 'Atraso de 15+ dias'
    }[faixa] || 'Atrasados';
  }

  async function openListModal(title, list) {
    const sorted = (await enriquecerLista(list)).sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const headers = U.pacoteCampos({}).map(([label]) => label);
    const rows = sorted.map(p => `<tr class="pacote-row" data-pacote="${escapeHtml(p.id)}">${U.pacoteCampos(p).map(([, valor], index) => `<td style="white-space:normal;overflow-wrap:anywhere;min-width:140px">${index === 0 ? U.pacoteLink(p.id) + (precisaDevolucao(p) ? ' <span class="badge badge-devolucao">Enviar para devolução</span>' : '') : escapeHtml(valor)}</td>`).join('')}</tr>`).join('');

    const body = el('div');
    body.innerHTML = `
      <p class="muted small" style="margin:.2rem 0 .8rem">${sorted.length} pacote(s)</p>
      <div class="table-scroll-top" aria-hidden="true"><div></div></div>
      <div class="table-wrap table-wrap-scroll" tabindex="0" role="region" aria-label="Tabela de pacotes. Role em qualquer direção ou arraste para os lados.">
        <table class="export-table">
          <thead><tr>${headers.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
          <tbody>${rows || `<tr><td colspan="${headers.length}" class="empty">Nenhum pacote.</td></tr>`}</tbody>
        </table>
      </div>`;

    body.addEventListener('click', event => {
      if (event.target.closest('a, button, input, select, textarea, label, details, summary')) return;
      const row = event.target.closest('tr[data-pacote]');
      if (row && body.contains(row)) location.hash = '#pacote?id=' + encodeURIComponent(row.getAttribute('data-pacote'));
    });

    const fileBase = sanitizeFilename(title) + '_' + Date.now();
    habilitarRolagemTabela(body);

    if (listModal) listModal.close();
    listModal = modal({
      title,
      body,
      wide: true,
      listLayout: true,
      actions: !Auth.isOperador() && !Auth.isSupervisor() ? [] : [
        { label: '📄 CSV', class: 'btn-ghost', keepOpen: true, onClick: () => { if (Auth.isOperador() || Auth.isSupervisor()) exportCsv(headers, sorted, fileBase); return false; } },
        { label: '📑 PDF', class: 'btn-ghost', keepOpen: true, onClick: () => { if (Auth.isOperador() || Auth.isSupervisor()) exportPdf(title, headers, sorted, fileBase); return false; } },
        { label: '🖼 Imagem', class: 'btn-ghost', keepOpen: true, onClick: () => { if (Auth.isOperador() || Auth.isSupervisor()) exportImage(title, sorted, fileBase); return false; } }
      ]
    });
  }

  // Rolagem própria nos dois eixos (cabeçalho fixo), barra superior sincronizada e arraste com o mouse.
  function habilitarRolagemTabela(body) {
    const wrap = body.querySelector('.table-wrap-scroll');
    const topo = body.querySelector('.table-scroll-top');
    const trilho = topo.firstElementChild;
    const medir = () => { trilho.style.width = wrap.scrollWidth + 'px'; topo.hidden = wrap.scrollWidth <= wrap.clientWidth + 1; };
    const sincronizar = (origem, destino) => () => { if (destino.scrollLeft !== origem.scrollLeft) destino.scrollLeft = origem.scrollLeft; };
    wrap.addEventListener('scroll', sincronizar(wrap, topo), { passive: true });
    topo.addEventListener('scroll', sincronizar(topo, wrap), { passive: true });
    if (typeof ResizeObserver === 'function') new ResizeObserver(medir).observe(wrap);
    requestAnimationFrame(medir); setTimeout(medir, 250);
    let arrasto = null, moveu = false;
    wrap.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'mouse' || event.button !== 0 || event.target.closest('a, button, input, select, textarea, summary')) return;
      arrasto = { x: event.clientX, y: event.clientY, left: wrap.scrollLeft, top: wrap.scrollTop }; moveu = false;
    });
    wrap.addEventListener('pointermove', event => {
      if (!arrasto) return;
      const dx = event.clientX - arrasto.x, dy = event.clientY - arrasto.y;
      if (!moveu && Math.abs(dx) + Math.abs(dy) < 5) return;
      if (!moveu) { moveu = true; wrap.classList.add('arrastando'); try { wrap.setPointerCapture(event.pointerId); } catch (_) {} }
      wrap.scrollLeft = arrasto.left - dx; wrap.scrollTop = arrasto.top - dy;
    });
    const soltar = () => { arrasto = null; wrap.classList.remove('arrastando'); };
    wrap.addEventListener('pointerup', soltar); wrap.addEventListener('pointercancel', soltar);
    wrap.addEventListener('click', event => { if (moveu) { event.stopPropagation(); event.preventDefault(); moveu = false; } }, true);
  }

  // ---------------- Exportação ----------------
  function sanitizeFilename(s) {
    return String(s || 'lista')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'lista';
  }

  function rowValues(p) {
    return U.pacoteCampos(p).map(([, valor]) => valor);
  }

  function exportCsv(headers, list, fileBase) {
    const esc = U.csvCell;
    const lines = [headers.map(esc).join(';')];
    list.forEach(p => lines.push(rowValues(p).map(esc).join(';')));
    const content = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, fileBase + '.csv');
    U.toast('CSV exportado.', 'ok');
  }

  function exportPdf(title, headers, list, fileBase) {
    const jsPDFns = window.jspdf;
    if (!jsPDFns || !jsPDFns.jsPDF) { U.toast('jsPDF não carregou (sem internet?).', 'error'); return; }
    const doc = new jsPDFns.jsPDF({ unit: 'pt', format: 'a4' });
    const margin = 40, lineHeight = 14;
    const width = doc.internal.pageSize.getWidth() - margin * 2;
    const height = doc.internal.pageSize.getHeight();
    let y = margin;
    doc.setFontSize(10);
    const write = text => {
      const lines = doc.splitTextToSize(String(text), width);
      lines.forEach(line => {
        if (y > height - margin) { doc.addPage(); y = margin; }
        doc.text(line, margin, y); y += lineHeight;
      });
    };
    write(title + ' — ' + list.length + ' pacote(s)');
    list.forEach(p => {
      y += lineHeight;
      U.pacoteCampos(p).forEach(([label, value]) => write(label + ': ' + value));
    });
    doc.save(fileBase + '.pdf');
    U.toast('PDF exportado.', 'ok');
  }

  function exportImage(title, list, fileBase) {
    const canvas = document.createElement('canvas');
    const width = 1400, margin = 40, lineHeight = 27, maxHeight = 14000;
    const ctx = canvas.getContext('2d');
    ctx.font = '20px Arial';
    const lines = [];
    const wrap = text => {
      let line = '';
      for (const ch of String(text)) {
        if (ch === '\n' || ctx.measureText(line + ch).width > width - margin * 2) {
          lines.push(line); line = ch === '\n' ? '' : ch;
        } else line += ch;
      }
      lines.push(line);
    };
    wrap(title + ' — ' + list.length + ' pacote(s)');
    list.forEach(p => { lines.push(''); U.pacoteCampos(p).forEach(([label, value]) => wrap(label + ': ' + value)); });
    const perPage = Math.floor((maxHeight - margin * 2) / lineHeight);
    const pages = Math.max(1, Math.ceil(lines.length / perPage));
    for (let i = 0; i < pages; i++) {
      const page = lines.slice(i * perPage, (i + 1) * perPage);
      canvas.width = width; canvas.height = margin * 2 + page.length * lineHeight;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#000'; ctx.font = '20px Arial';
      page.forEach((line, index) => ctx.fillText(line, margin, margin + index * lineHeight));
      const name = fileBase + (pages > 1 ? '_' + (i + 1) : '') + '.png';
      const link = el('a', { href: canvas.toDataURL('image/png'), download: name });
      document.body.appendChild(link); link.click(); link.remove();
    }
    U.toast('Imagem exportada' + (pages > 1 ? ' em ' + pages + ' partes.' : '.'), 'ok');
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: filename });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function topEntry(obj) {
    let best = null;
    for (const [k, v] of Object.entries(obj)) if (!best || v > best.v) best = { k, v };
    return best;
  }
  function normalizarMotivo(valor) {
    return typeof valor === 'string' ? valor.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR') : '';
  }

  function agruparMotivos(pacotes, campo) {
    const contagens = Object.create(null), rotulos = Object.create(null);
    pacotes.forEach(pacote => {
      const chave = normalizarMotivo(pacote[campo]);
      if (!chave) return;
      contagens[chave] = (contagens[chave] || 0) + 1;
      if (!rotulos[chave]) rotulos[chave] = pacote[campo].trim().replace(/\s+/g, ' ');
    });
    return { contagens, rotulos };
  }

  function rankHtml(obj, filter, rotulos = null) {
    const arr = Object.entries(obj).sort((a, b) => b[1] - a[1] || (rotulos ? a[0].localeCompare(b[0], 'pt-BR') || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) : 0)).slice(0, 5);
    if (!arr.length) return `<p class="muted small">${rotulos ? 'Nenhum motivo informado' : 'Sem dados.'}</p>`;
    return arr.map(([k, v]) => `<div class="kv clickable" data-filter="${filter}" data-valor="${escapeHtml(k)}"><span${rotulos ? ' style="min-width:0;overflow-wrap:anywhere"' : ''}>${escapeHtml(rotulos ? rotulos[k] : k)}</span><b>${v}</b></div>`).join('');
  }

  Router.register('dashboard', { render });
})();
