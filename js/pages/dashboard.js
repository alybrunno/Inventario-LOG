/* ============================================================
   pages/dashboard.js
   ============================================================ */
(function () {
  const { el, statusBadge, STATUS_ORDER, FINALIZADOS, daysBetween, escapeHtml } = window.U;

  async function render(container) {
    const pacotes = await DB.listPacotes();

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

    container.innerHTML = `
      <h2 class="page-title">Dashboard</h2>

      <div class="stat-grid" style="margin-bottom:1rem">
        <div class="stat"><div class="num">${total}</div><div class="lbl">Total de pacotes</div></div>
        <div class="stat warn"><div class="num">${totalAtivos}</div><div class="lbl">Ativos (em aberto)</div></div>
        <div class="stat ok"><div class="num">${counts[U.STATUS.DEVOLVIDO] + counts[U.STATUS.ENTREGUE] + counts[U.STATUS.RESOLVIDO]}</div><div class="lbl">Finalizados</div></div>
        <div class="stat danger"><div class="num">${faixas.d15}</div><div class="lbl">Atraso 15+ dias</div></div>
      </div>

      <div class="card">
        <h3>Pacotes por status</h3>
        <div id="dash-status"></div>
      </div>

      <div class="row">
        <div class="card">
          <h3>Pacotes atrasados</h3>
          <div class="kv"><span>⏱ 1 dia</span><b>${faixas.d1}</b></div>
          <div class="kv"><span>⏱ 3 dias</span><b>${faixas.d3}</b></div>
          <div class="kv"><span>⏱ 5+ dias</span><b>${faixas.d5}</b></div>
          <div class="kv"><span>⏱ 15+ dias</span><b style="color:#d00000">${faixas.d15}</b></div>
          <p class="muted small" style="margin-top:.6rem">Contado de DATA_ROTA até hoje, apenas pacotes não finalizados.</p>
        </div>
        <div class="card">
          <h3>Ofensores</h3>
          <div class="kv"><span>🚚 Motorista ofensor</span><b>${escapeHtml(topMotorista ? topMotorista.k : '—')}${topMotorista ? ' ('+topMotorista.v+')' : ''}</b></div>
          <div class="kv"><span>📍 Cidade ofensora</span><b>${escapeHtml(topCidade ? topCidade.k : '—')}${topCidade ? ' ('+topCidade.v+')' : ''}</b></div>
          <h4 style="margin-top:1rem">Top 5 motoristas</h4>
          ${rankHtml(porMotorista)}
          <h4 style="margin-top:1rem">Top 5 cidades</h4>
          ${rankHtml(porCidade)}
        </div>
      </div>
    `;

    const dashStatus = container.querySelector('#dash-status');
    const grid = el('div', { class: 'stat-grid' });
    STATUS_ORDER.forEach(s => {
      const card = el('div', { class: 'stat' });
      card.innerHTML = `<div class="num">${counts[s] || 0}</div><div class="lbl">${statusBadge(s)}</div>`;
      grid.appendChild(card);
    });
    dashStatus.appendChild(grid);
  }

  function topEntry(obj) {
    let best = null;
    for (const [k, v] of Object.entries(obj)) if (!best || v > best.v) best = { k, v };
    return best;
  }
  function rankHtml(obj) {
    const arr = Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (!arr.length) return '<p class="muted small">Sem dados.</p>';
    return arr.map(([k, v]) => `<div class="kv"><span>${escapeHtml(k)}</span><b>${v}</b></div>`).join('');
  }

  Router.register('dashboard', { render });
})();
