/* ============================================================
   pages/dashboard.js
   ============================================================ */
(function () {
  const { el, statusBadge, STATUS_ORDER, FINALIZADOS, daysBetween, fmtDate, escapeHtml, modal } = window.U;

  // Pacotes pendentes que precisam de atenção (card "Total de pacotes").
  const PENDENTES_TOTAL = [U.STATUS.EM_ROTA, U.STATUS.COM_DRIVER, U.STATUS.NO_PISO];

  let allPacotes = [];

  async function render(container) {
    const pacotes = await DB.listPacotes();
    allPacotes = pacotes;

    // contagem por status
    const counts = {};
    STATUS_ORDER.forEach(s => counts[s] = 0);
    pacotes.forEach(p => { counts[p.status] = (counts[p.status] || 0) + 1; });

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

    // Total = apenas pacotes PENDENTES que precisam de atenção:
    // Em Rota + Pacote Com Driver + Pacote No Piso.
    // NÃO inclui: Entregue, Resolvido, Devolvido, Aguardando Devolução nem 2ª Tentativa.
    const pendentes = pacotes.filter(p => PENDENTES_TOTAL.includes(p.status));
    const total = pendentes.length;
    const totalAtivos = ativos.length;
    const finalizados = counts[U.STATUS.ENTREGUE] + counts[U.STATUS.RESOLVIDO];

    container.innerHTML = `
      <h2 class="page-title">Dashboard</h2>

      <div class="stat-grid" style="margin-bottom:1rem">
        <div class="stat clickable" data-filter="total"><div class="num">${total}</div><div class="lbl">Total de pacotes</div></div>
        <div class="stat warn clickable" data-filter="ativos"><div class="num">${totalAtivos}</div><div class="lbl">Ativos (em aberto)</div></div>
        <div class="stat ok clickable" data-filter="finalizados"><div class="num">${finalizados}</div><div class="lbl">Finalizados</div></div>
        <div class="stat danger clickable" data-filter="atraso" data-faixa="d15"><div class="num">${faixas.d15}</div><div class="lbl">Atraso 15+ dias</div></div>
      </div>

      <div class="card">
        <h3>Pacotes por status</h3>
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
    `;

    const dashStatus = container.querySelector('#dash-status');
    const grid = el('div', { class: 'stat-grid' });
    STATUS_ORDER.forEach(s => {
      const card = el('div', { class: 'stat clickable', 'data-filter': 'status', 'data-valor': s });
      card.innerHTML = `<div class="num">${counts[s] || 0}</div><div class="lbl">${statusBadge(s)}</div>`;
      grid.appendChild(card);
    });
    dashStatus.appendChild(grid);

    // ---- delegação de clique em todos os elementos filtráveis ----
    container.addEventListener('click', (e) => {
      const node = e.target.closest('[data-filter]');
      if (!node || !container.contains(node)) return;
      handleFilterClick(node);
    });
  }

  function handleFilterClick(node) {
    const filter = node.getAttribute('data-filter');
    const valor = node.getAttribute('data-valor');
    const faixa = node.getAttribute('data-faixa');
    let list = [];
    let title = '';

    switch (filter) {
      case 'total':
        list = allPacotes.filter(p => PENDENTES_TOTAL.includes(p.status));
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
      case 'status':
        list = allPacotes.filter(p => p.status === valor);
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
      case 'atraso':
        list = filterAtraso(faixa);
        title = atrasoLabel(faixa);
        break;
      default:
        return;
    }
    openListModal(title, list);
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

  function openListModal(title, list) {
    const sorted = list.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const rows = sorted.map(p => `
      <tr>
        <td class="mono">${escapeHtml(p.id || '—')}</td>
        <td>${escapeHtml(p.motorista || '—')}</td>
        <td>${escapeHtml(p.transportadora || '—')}</td>
        <td>${escapeHtml(p.cidade || '—')}</td>
        <td>${fmtDate(p.data_rota)}</td>
        <td>${statusBadge(p.status)}</td>
      </tr>`).join('');

    const headers = ['ID Pacote', 'Motorista', 'Transportadora', 'Cidade', 'Data Rota', 'Status'];

    const body = el('div');
    body.innerHTML = `
      <p class="muted small" style="margin:.2rem 0 .8rem">${sorted.length} pacote(s)</p>
      <div class="table-wrap">
        <table class="export-table">
          <thead><tr>
            <th>ID Pacote</th><th>Motorista</th><th>Transportadora</th>
            <th>Cidade</th><th>Data Rota</th><th>Status</th>
          </tr></thead>
          <tbody>${rows || '<tr><td colspan="6" class="empty">Nenhum pacote.</td></tr>'}</tbody>
        </table>
      </div>`;

    const table = body.querySelector('.export-table');
    const fileBase = sanitizeFilename(title) + '_' + Date.now();

    modal({
      title,
      body,
      wide: true,
      actions: [
        { label: '📄 CSV', class: 'btn-ghost', keepOpen: true, onClick: () => { exportCsv(headers, sorted, fileBase); return false; } },
        { label: '📑 PDF', class: 'btn-ghost', keepOpen: true, onClick: () => { exportPdf(title, headers, sorted, fileBase); return false; } },
        { label: '🖼 Imagem', class: 'btn-ghost', keepOpen: true, onClick: () => { exportImage(table, fileBase); return false; } },
        { label: 'Fechar', class: 'btn-ghost' }
      ]
    });
  }

  // ---------------- Exportação ----------------
  function sanitizeFilename(s) {
    return String(s || 'lista')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'lista';
  }

  function rowValues(p) {
    return [
      p.id || '',
      p.motorista || '',
      p.transportadora || '',
      p.cidade || '',
      fmtDate(p.data_rota),
      p.status || ''
    ];
  }

  function exportCsv(headers, list, fileBase) {
    const esc = (v) => {
      const s = String(v == null ? '' : v);
      return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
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
    const doc = new jsPDFns.jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' });
    const M = 40; let y = M;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(0);
    doc.text(String(title), M, y + 4); y += 16;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(90);
    doc.text(list.length + ' pacote(s)', M, y + 6); y += 20;
    doc.setTextColor(0);

    const pageH = doc.internal.pageSize.getHeight();
    const colW = [120, 110, 110, 110, 70, 130];
    const colX = [M];
    for (let i = 1; i < colW.length; i++) colX[i] = colX[i - 1] + colW[i - 1];
    const tableW = colW.reduce((a, b) => a + b, 0);

    const drawHeader = () => {
      doc.setFillColor(238, 242, 248); doc.rect(M, y - 11, tableW, 18, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
      headers.forEach((h, i) => doc.text(h, colX[i] + 3, y + 1));
      doc.setFont('helvetica', 'normal'); y += 18;
    };
    drawHeader();

    doc.setFontSize(8);
    list.forEach(p => {
      if (y > pageH - M) { doc.addPage(); y = M; drawHeader(); doc.setFontSize(8); }
      const cells = rowValues(p);
      let maxLines = 1;
      const wrapped = cells.map((c, i) => {
        const lines = doc.splitTextToSize(String(c), colW[i] - 6);
        maxLines = Math.max(maxLines, lines.length);
        return lines;
      });
      wrapped.forEach((lines, i) => doc.text(lines, colX[i] + 3, y));
      const rowH = maxLines * 10 + 4;
      doc.setDrawColor(210); doc.line(M, y + rowH - 9, M + tableW, y + rowH - 9);
      y += rowH;
    });

    doc.save(fileBase + '.pdf');
    U.toast('PDF exportado.', 'ok');
  }

  function exportImage(table, fileBase) {
    if (typeof window.html2canvas !== 'function') {
      U.toast('html2canvas não carregou (sem internet?).', 'error');
      return;
    }
    html2canvas(table, { backgroundColor: '#ffffff', scale: 2 }).then(canvas => {
      canvas.toBlob(blob => {
        if (!blob) { U.toast('Falha ao gerar imagem.', 'error'); return; }
        downloadBlob(blob, fileBase + '.png');
        U.toast('Imagem exportada.', 'ok');
      });
    }).catch(() => U.toast('Falha ao gerar imagem.', 'error'));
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
  function rankHtml(obj, filter) {
    const arr = Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (!arr.length) return '<p class="muted small">Sem dados.</p>';
    return arr.map(([k, v]) => `<div class="kv clickable" data-filter="${filter}" data-valor="${escapeHtml(k)}"><span>${escapeHtml(k)}</span><b>${v}</b></div>`).join('');
  }

  Router.register('dashboard', { render });
})();
