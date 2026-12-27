/* ============================================================
   pages/registro.js — Fluxo 2: Registro Físico (conferência)
   ============================================================ */
(function () {
  const { el, $, toast, beep, statusBadge, escapeHtml, confirmDialog, extrairIdRegistro } = window.U;
  const S = window.U.STATUS;
  const CIDADES = [
    'Agrestina', 'Altinho', 'Ameixas', 'Barra de Guabiraba', 'Bezerros', 'Belo Jardim',
    'Bonito', 'Cachoeira Seca', 'Cachoeirinha', 'Camocim', 'Caruaru', 'Chã Grande',
    'Cruzes', 'Cupira', 'Gravatá', 'Jurema', 'Lagoa dos Gatos', 'Panelas', 'Pelada',
    'Queimadas', 'Rafael', 'Riacho das Almas', 'Sairé', 'São Caitano', 'São Joaquim',
    'Sapucarana', 'Serra do Vento'
  ];

  let sessao = []; // pacotes conferidos nesta sessão: {id, motivo_real, motorista}
  let sessaoId;
  let salvando = false;
  let leituraAtual = 0;

  async function render(container) {
    sessao = [];
    sessaoId = DB.novoIdComprovante();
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
        <p class="muted small">Cada confirmação salva o comprovante automaticamente em Históricos → Comprovantes. Navegar inicia uma nova sessão; comprovantes anteriores permanecem disponíveis.</p>
        <div class="btn-row">
          <button class="btn btn-ok" id="gerar-comprovante" disabled>Abrir comprovantes da sessão (Térmico/PNG)</button>
          <button class="btn btn-ghost" id="nova-sessao">Iniciar nova sessão</button>
        </div>
      </div>
    `;

    Scanner.mount($('#scanner-mount', container), (id, isCurrent, signal, startSaving, aguardarDecisao) => onScan(id, container, isCurrent, signal, aguardarDecisao));
    $('#gerar-comprovante', container).addEventListener('click', () => gerarComprovante(container));
    $('#nova-sessao', container).addEventListener('click', () => {
      if (salvando) { toast('Aguarde a confirmação em andamento.', 'warn'); return; }
      leituraAtual++;
      sessao = []; sessaoId = DB.novoIdComprovante();
      $('#form-area', container).innerHTML = '<p class="empty">Bipe um pacote para começar.</p>';
      renderSessao(container);
      toast('Nova sessão iniciada. Comprovantes anteriores estão em Históricos.', 'ok');
    });
    renderSessao(container);
  }

  async function onScan(id, container, isCurrent, signal, aguardarDecisao) {
    const leitura = ++leituraAtual;
    if (salvando) { toast('Aguarde a confirmação em andamento.', 'warn'); return; }
    id = extrairIdRegistro(id);
    if (!id) { beep(false); toast('Informe um ID com pelo menos 11 dígitos numéricos.', 'warn'); return; }
    let pacote;
    try { pacote = await Scanner.medir('getPacote', DB.getPacote(id)); }
    catch (error) {
      console.error('Falha ao consultar pacote:', error && (error.code || error.name));
      if (isCurrent()) toast('Não foi possível consultar o pacote. Verifique a conexão e tente novamente.', 'error', 6000);
      return;
    }
    if (!isCurrent() || leitura !== leituraAtual) return;

    if (!pacote) {
      beep(false);
      const ok = await aguardarDecisao(() => confirmDialog(`Pacote ${id} não existe no inventário. Deseja registrar pacote não existente no inventário?`, { title: 'Pacote não encontrado', signal }));
      if (!ok || !isCurrent() || leitura !== leituraAtual) return;
      pacote = { id, id_pacote: id, status: null, motivo_sistematico: '', motorista: '', _novo: true };
    }
    if (pacote.reserva_ativa) { beep(false); $('#form-area', container).innerHTML = '<p>Pacote reservado em outro grupo. Conclua a conferência antes do registro físico.</p>'; return; }
    if (U.tentativasRealizadas(pacote) >= 3) beep(false);
    Scanner.trace('formulario');
    const info = showForm(container, pacote._novo ? pacote : { ...pacote, _registroFisico: { nome: 'Consultando…', uid: 'Consultando…' } });
    if (!pacote._novo) {
      const indisponivel = { ...pacote, _registroFisico: { nome: 'Consulta indisponível', uid: 'Consulta indisponível' } };
      const atualizarDetalhes = detalhe => {
        if (info.isConnected) $('.registro-detalhes', info).innerHTML = U.pacoteDetalhes(detalhe);
      };
      const limite = setTimeout(() => atualizarDetalhes(indisponivel), 20000);
      U.enriquecerPacotes([pacote], { notificar: false }).then(detalhe => {
        clearTimeout(limite);
        atualizarDetalhes(detalhe[0]);
      }).catch(error => {
        clearTimeout(limite);
        console.error('Falha ao consultar operadores do registro físico:', error && (error.code || error.name));
        atualizarDetalhes(indisponivel);
      });
    }
  }

  function showForm(container, pacote) {
    const formArea = $('#form-area', container);
    formArea.innerHTML = '';
    const info = el('div', { class: 'card', style: 'box-shadow:none;border:1px solid var(--c-border);margin-bottom:.8rem' });
    info.innerHTML = `<div><b>Pacote:</b> <span class="mono">${escapeHtml(pacote.id)}</span></div>
      <div><b>Status atual:</b> ${pacote.status ? statusBadge(pacote.status) : '<i>novo</i>'}</div>
      <div><b>Rota:</b> ${escapeHtml(pacote.rota || '—')} &nbsp; <b>Cidade:</b> ${escapeHtml(pacote.cidade || '—')}</div>
      <div><b>Tentativas:</b> ${escapeHtml(pacote.tentativa_numero ?? 'Não informado')}</div>
      ${U.tentativasRealizadas(pacote) >= 3 ? '<div class="aviso-devolucao" role="alert">ATENÇÃO: 3 tentativas esgotadas — separar para DEVOLUÇÃO<br><span class="badge badge-devolucao">Enviar para devolução</span></div>' : ''}<div class="registro-detalhes">${U.pacoteDetalhes(pacote)}</div>`;
    formArea.appendChild(info);

    const form = el('form');
    form.innerHTML = `
      ${!pacote.status ? `<label>Status anterior <select id="f-status-anterior" required><option value="">Selecione</option>${U.STATUS_ORDER.filter(status => status !== S.NO_PISO).map(status => `<option value="${escapeHtml(status)}">${escapeHtml(status)}</option>`).join('')}</select></label>` : ''}
      <label>Motivo sistemático (editável)
        <select id="f-motsis">${U.motivoOptions(pacote.motivo_sistematico)}</select>
      </label>
      <label>Motivo real (conferência)
        <select id="f-motreal">${U.motivoOptions(pacote.motivo_real)}</select>
      </label>
      <label>Transportadora
        <select id="f-transportadora" required><option value="">Selecione</option>${U.TRANSPORTADORAS.map(transportadora => `<option value="${escapeHtml(transportadora)}">${escapeHtml(transportadora)}</option>`).join('')}</select>
      </label>
      <label>Motorista
        <input type="text" id="f-motorista" value="${escapeHtml(pacote.motorista || '')}" />
      </label>
      <label>Cidade
        ${pacote._novo ? `<select id="f-cidade"><option value="">Selecione a cidade</option>${CIDADES.map(cidade => `<option value="${escapeHtml(cidade)}">${escapeHtml(cidade)}</option>`).join('')}</select>` : `<input type="text" id="f-cidade" value="${escapeHtml(pacote.cidade || '')}" />`}
      </label>
      ${pacote._novo ? '<label>Data da rota <input type="date" id="f-data-rota" /></label>' : ''}
      <label>Tentou entregar? (tentativa de reversão)
        <select id="f-reversao">
          <option value="">Selecione</option>
          <option value="sim">Sim</option>
          <option value="nao">Não</option>
        </select>
      </label>
      <button type="submit" class="btn btn-primary btn-block">Confirmar registro físico</button>
    `;
    const transportadora = $('#f-transportadora', form);
    transportadora.value = U.TRANSPORTADORAS.includes(pacote.transportadora) ? pacote.transportadora : '';
    transportadora.addEventListener('invalid', () => toast('Selecione a transportadora.', 'warn'));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      await confirmar(container, pacote, form);
    });
    formArea.appendChild(form);
    return info;
  }

  async function confirmar(container, pacote, form) {
    const motsis = $('#f-motsis', form).value;
    const motreal = $('#f-motreal', form).value;
    const motorista = $('#f-motorista', form).value.trim();
    const transportadora = $('#f-transportadora', form).value;
    if (!U.TRANSPORTADORAS.includes(transportadora)) { toast('Selecione a transportadora.', 'warn'); return; }
    const cidade = $('#f-cidade', form).value.trim();
    const reversaoVal = $('#f-reversao', form).value;
    const operador = Auth.current();

    const extra = {
      id_pacote: pacote.id,
      motivo_sistematico: motsis,
      motivo_real: motreal,
      motorista,
      transportadora,
      cidade,
      tentativa_reversao: reversaoVal === 'sim' ? true : (reversaoVal === 'nao' ? false : null),
      bipado_fisicamente: true,
      status: S.NO_PISO
    };
    const dataRota = $('#f-data-rota', form);
    if (dataRota && dataRota.value) extra.data_rota = dataRota.value;
    const seletorStatus = $('#f-status-anterior', form);
    const statusAnterior = seletorStatus ? seletorStatus.value : null;
    if (seletorStatus && !statusAnterior) { toast('Informe o status anterior.', 'warn'); return; }
    if (salvando || form._concluido) return;
    const pendente = form._registroPendente || { extra, operador, statusAnterior, comprovante: { id: DB.novoIdComprovante(), sessao_id: sessaoId } };
    const finishSaving = Scanner.startSaving();
    if (!finishSaving) return;
    form._registroPendente = pendente;
    form.querySelectorAll('input, select').forEach(campo => { campo.disabled = true; });
    salvando = true;
    let resultado;
    try { resultado = await DB.registrarFisico(pacote.id, pendente.extra, pendente.operador, pendente.statusAnterior, pendente.comprovante); }
    catch (e) { toast('Não foi possível confirmar registro e comprovante. Tente novamente com os mesmos dados ou consulte Históricos: ' + (e.message || e), 'error', 9000); return; }
    finally { salvando = false; finishSaving(); }
    form._concluido = true;
    if (pendente.comprovante.sessao_id !== sessaoId || form.isConnected === false) return;

    sessao.push({ ...pacote, ...pendente.extra, status: resultado.status, cidade: resultado.cidade, tentativa_numero: resultado.tentativa_numero, ...(resultado.precisa_devolucao ? { precisa_devolucao: true } : {}), id: pacote.id, _registroFisico: pendente.operador ? { nome: pendente.operador.nome, uid: pendente.operador.uid } : null });
    if (resultado.precisa_devolucao) {
      beep(false);
      toast('ATENÇÃO: 3 tentativas esgotadas — separar para DEVOLUÇÃO', 'error', 7000);
      $('#form-area', container).innerHTML = '<div class="aviso-devolucao" role="alert">ATENÇÃO: 3 tentativas esgotadas — separar para DEVOLUÇÃO<br><span class="badge badge-devolucao">Enviar para devolução</span></div><p class="empty">Bipe o próximo pacote.</p>';
    } else {
      beep(true);
      toast(`Pacote ${pacote.id} → ${resultado.status}.`, 'ok');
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
      const item = el('div', { class: 'list-item list-item-pacote' });
      item.innerHTML = `<span class="mono grow">${escapeHtml(s.id)}</span>${statusBadge(s.status)}${U.pacoteDetalhes(s)}`;
      list.appendChild(item);
    });
  }

  async function gerarComprovante(container) {
    if (!sessao.length) return;
    try {
      const grupos = Receipts.agruparComprovantes(await DB.listComprovantes()).filter(grupo => grupo.sessao_id === sessaoId);
      if (!grupos.length) { toast('Nenhum comprovante disponível para esta sessão.', 'warn'); return; }
      if (grupos.length === 1) { Receipts.abrirComprovante(grupos[0]); return; }
      const body = el('div');
      grupos.forEach(grupo => {
        const botao = el('button', { class: 'btn btn-ghost btn-block', text: `${grupo.motorista} — ${grupo.pacotes.length} pacote(s)` });
        botao.addEventListener('click', () => Receipts.abrirComprovante(grupo));
        body.appendChild(botao);
      });
      U.modal({ title: 'Comprovantes por motorista', body, actions: [{ label: 'Fechar', class: 'btn-ghost' }] });
    } catch (e) { toast('Não foi possível carregar os comprovantes: ' + (e.message || e), 'error'); }
  }

  Router.register('registro', { render });
})();
