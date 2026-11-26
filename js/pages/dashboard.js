/* ============================================================
   pages/dashboard.js
   ============================================================ */
(function () {
  const { el, statusBadge, STATUS_ORDER, FINALIZADOS, daysBetween, fmtDate, escapeHtml, modal } = window.U;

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

    const total = pacotes.length;
    const totalAtivos = ativos.length;
    const finalizados = counts[U.STATUS.DEVOLVIDO] + counts[U.STATUS.ENTREGUE] + counts[U.STATUS.RESOLVIDO];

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
        list = allPacotes.slice();
        title = 'Total de pacotes';
        break;
      case 'ativos':
        list = allPacotes.filter(p => !FINALIZADOS.includes(p.status));
        title = 'Ativos (em aberto)';
        break;
      case 'finalizados':
        list = allPacotes.filter(p => FINALIZADOS.includes(p.status));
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

    const body = el('div');
    body.innerHTML = `
      <p class="muted small" style="margin:.2rem 0 .8rem">${sorted.length} pacote(s)</p>
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th>ID Pacote</th><th>Motorista</th><th>Transportadora</th>
            <th>Cidade</th><th>Data Rota</th><th>Status</th>
          </tr></thead>
          <tbody>${rows || '<tr><td colspan="6" class="empty">Nenhum pacote.</td></tr>'}</tbody>
        </table>
      </div>`;

    modal({ title, body, actions: [{ label: 'Fechar', class: 'btn-ghost' }], wide: true });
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
