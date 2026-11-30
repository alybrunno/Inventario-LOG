/* ============================================================
   pages/registro.js — Fluxo 2: Registro Físico (conferência)
   ============================================================ */
(function () {
  const { el, $, toast, beep, statusBadge, escapeHtml, confirmDialog, normalizeId } = window.U;
  const S = window.U.STATUS;

  let sessao = []; // pacotes conferidos nesta sessão: {id, motivo_real, motorista}

  async function render(container) {
    sessao = [];
    container.innerHTML = `
      <h2 class="page-title">Registro Físico (Conferência)</h2>
      <div class="row">
        <div class="card">
          <h3>Bipar pacote</h3>
          <div id="scanner-mount"></div>
        </div>
        <div class="card" id="form-card">
          <h3>Dados do pacote</h3>
          <div id="form-area"><p class="empty">Bipe um pacote para começar.</p></div>
        </div>
      </div>
      <div class="card">
        <h3>Conferidos nesta sessão <span class="pill-count" id="sess-count">0</span></h3>
        <div id="sess-list"><p class="empty">Nenhum pacote conferido ainda.</p></div>
        <div class="btn-row">
          <button class="btn btn-ok" id="gerar-comprovante" disabled>Gerar Comprovante (Térmico/PNG)</button>
        </div>
      </div>
    `;

    Scanner.mount($('#scanner-mount', container), id => onScan(id, container));
    $('#gerar-comprovante', container).addEventListener('click', () => gerarComprovante(container));
    renderSessao(container);
  }

  async function onScan(id, container) {
    id = normalizeId(id);
    if (!id) return;
    let pacote = await DB.getPacote(id);
    const formArea = $('#form-area', container);

    if (!pacote) {
      // RN: pacote inexistente → alerta e permite criar manualmente
      beep(false);
      const ok = await confirmDialog(`Pacote ${id} não existe no inventário (não veio em CSV). Deseja criar o registro físico manualmente?`, { title: 'Pacote não encontrado' });
      if (!ok) return;
      pacote = { id, id_pacote: id, status: null, motivo_sistematico: '', motorista: '', _novo: true };
    }
    if (!pacote._novo) [pacote] = await U.enriquecerPacotes([pacote]);
    if (Number(pacote.tentativa_numero) >= 3) beep(false);
    showForm(container, pacote);
  }

  function showForm(container, pacote) {
    const formArea = $('#form-area', container);
    formArea.innerHTML = '';
    const info = el('div', { class: 'card', style: 'box-shadow:none;border:1px solid var(--c-border);margin-bottom:.8rem' });
    info.innerHTML = `<div><b>Pacote:</b> <span class="mono">${escapeHtml(pacote.id)}</span></div>
      <div><b>Status atual:</b> ${pacote.status ? statusBadge(pacote.status) : '<i>novo</i>'}</div>
      <div><b>Rota:</b> ${escapeHtml(pacote.rota || '—')} &nbsp; <b>Cidade:</b> ${escapeHtml(pacote.cidade || '—')}</div>
      <div><b>Tentativas:</b> ${escapeHtml(pacote.tentativa_numero ?? 'Não informado')}</div>
      ${Number(pacote.tentativa_numero) >= 3 ? '<div class="aviso-devolucao" role="alert">ATENÇÃO: 3 tentativas esgotadas — separar para DEVOLUÇÃO<br><span class="badge badge-devolucao">Enviar para devolução</span></div>' : ''}${U.pacoteDetalhes(pacote)}`;
    formArea.appendChild(info);

    const form = el('form');
    form.innerHTML = `
      ${!pacote.status ? `<label>Status anterior <select id="f-status-anterior" required><option value="">Selecione</option>${U.STATUS_ORDER.filter(status => status !== S.NO_PISO).map(status => `<option value="${escapeHtml(status)}">${escapeHtml(status)}</option>`).join('')}</select></label>` : ''}
      <label>Motivo sistemático (editável)
        <input type="text" id="f-motsis" value="${escapeHtml(pacote.motivo_sistematico || '')}" />
      </label>
      <label>Motivo real (conferência)
        <input type="text" id="f-motreal" value="${escapeHtml(pacote.motivo_real || '')}" placeholder="Ex: cliente ausente" />
      </label>
      <label>Motorista
        <input type="text" id="f-motorista" value="${escapeHtml(pacote.motorista || '')}" />
      </label>
      <label>Cidade
        <input type="text" id="f-cidade" value="${escapeHtml(pacote.cidade || '')}" />
      </label>
      <label>Tentou entregar? (tentativa de reversão)
        <select id="f-reversao">
          <option value="">Selecione</option>
          <option value="sim">Sim</option>
          <option value="nao">Não</option>
        </select>
      </label>
      <button type="submit" class="btn btn-primary btn-block">Confirmar → Pacote No Piso</button>
    `;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      await confirmar(container, pacote, form);
    });
    formArea.appendChild(form);
  }

  async function confirmar(container, pacote, form) {
    const motsis = $('#f-motsis', form).value.trim();
    const motreal = $('#f-motreal', form).value.trim();
    const motorista = $('#f-motorista', form).value.trim();
    const cidade = $('#f-cidade', form).value.trim();
    const reversaoVal = $('#f-reversao', form).value;
    const operador = Auth.current();

    const extra = {
      id_pacote: pacote.id,
      motivo_sistematico: motsis,
      motivo_real: motreal,
      motorista,
      cidade,
      tentativa_reversao: reversaoVal === 'sim' ? true : (reversaoVal === 'nao' ? false : null),
      bipado_fisicamente: true,
      status: S.NO_PISO
    };
    const seletorStatus = $('#f-status-anterior', form);
    const statusAnterior = seletorStatus ? seletorStatus.value : null;
    if (seletorStatus && !statusAnterior) { toast('Informe o status anterior.', 'warn'); return; }
    let resultado;
    try { resultado = await DB.registrarFisico(pacote.id, extra, operador, statusAnterior); }
    catch (e) { toast('Erro ao registrar: ' + (e.message || e), 'error'); return; }

    sessao.push({ ...pacote, ...extra, cidade: resultado.cidade, tentativa_numero: resultado.tentativa_numero, ...(resultado.precisa_devolucao ? { precisa_devolucao: true } : {}), id: pacote.id, _registroFisico: operador ? { nome: operador.nome, uid: operador.uid } : null });
    if (resultado.precisa_devolucao) {
      beep(false);
      toast('ATENÇÃO: 3 tentativas esgotadas — separar para DEVOLUÇÃO', 'error', 7000);
      $('#form-area', container).innerHTML = '<div class="aviso-devolucao" role="alert">ATENÇÃO: 3 tentativas esgotadas — separar para DEVOLUÇÃO<br><span class="badge badge-devolucao">Enviar para devolução</span></div><p class="empty">Bipe o próximo pacote.</p>';
    } else {
      beep(true);
      toast(`Pacote ${pacote.id} → No Piso.`, 'ok');
      $('#form-area', container).innerHTML = '<p class="empty">Bipe o próximo pacote.</p>';
    }
    renderSessao(container);
  }

  function renderSessao(container) {
    const list = $('#sess-list', container);
    $('#sess-count', container).textContent = sessao.length;
    $('#gerar-comprovante', container).disabled = sessao.length === 0;
    if (!sessao.length) { list.innerHTML = '<p class="empty">Nenhum pacote conferido ainda.</p>'; return; }
    list.innerHTML = '';
    sessao.forEach(s => {
      const item = el('div', { class: 'list-item' });
      item.innerHTML = `<span class="mono">${escapeHtml(s.id)}</span>
        <span class="grow muted small">${escapeHtml(s.motorista || '—')} · ${escapeHtml(s.motivo_real || '—')} · Cidade: ${escapeHtml(s.cidade || '—')}</span>
        ${statusBadge(S.NO_PISO)} ${U.pacoteDetalhes(s)}`;
      list.appendChild(item);
    });
  }

  async function gerarComprovante(container) {
    if (!sessao.length) return;
    const operador = Auth.current();
    // agrupa por motorista; se vários, usa "Vários"
    const motoristas = [...new Set(sessao.map(s => s.motorista).filter(Boolean))];
    const motorista = motoristas.length === 1 ? motoristas[0] : (motoristas.length ? 'Vários' : '—');
    const node = Receipts.comprovanteInsucesso({
      pacotes: sessao.map(s => ({ id: s.id, motivo_real: s.motivo_real })),
      motorista,
      operador: operador ? operador.nome : '—',
      dataHora: new Date()
    });
    await DB.addComprovante({
      tipo: 'insucesso',
      pacotes: sessao.map(s => s.id),
      motorista,
      operador: operador ? operador.uid : null
    });
    U.modal({ title: 'Comprovante de Insucesso', body: node, actions: [{ label: 'Fechar', class: 'btn-ghost' }] });
  }

  Router.register('registro', { render });
})();
