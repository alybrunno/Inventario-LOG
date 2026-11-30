(function () {
  const { $, el, escapeHtml, toast, beep, statusBadge, normalizeId } = window.U;
  const S = U.STATUS;
  const hoje = () => {
    const data = new Date();
    return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}-${String(data.getDate()).padStart(2, '0')}`;
  };

  async function render(container) {
    const sessao = [];
    let sequencia = 0;
    container.innerHTML = `<h2 class="page-title">2ª Tentativa</h2>
      <div class="row"><div class="card"><h3>Bipar pacote</h3><div id="segunda-scanner"></div></div>
      <div class="card"><h3>Saída para 2ª tentativa</h3><div id="segunda-form"><p class="empty">Bipe um pacote No Piso para começar.</p></div></div></div>
      <div class="card"><h3>Enviados nesta sessão <span class="pill-count" id="segunda-count">0</span></h3><div id="segunda-list"><p class="empty">Nenhum pacote enviado ainda.</p></div></div>`;

    Scanner.mount($('#segunda-scanner', container), async id => {
      id = normalizeId(id);
      if (!id) return;
      const atual = ++sequencia;
      const area = $('#segunda-form', container);
      area.innerHTML = '<p class="empty">Consultando pacote...</p>';
      try {
        const pacote = await DB.getPacote(id);
        if (atual !== sequencia) return;
        if (!pacote || pacote.status !== S.NO_PISO) {
          area.innerHTML = '<p>Somente pacotes com status Pacote No Piso podem sair para 2ª tentativa.</p>';
          beep(false);
          return;
        }
        area.innerHTML = `<p><b>Pacote:</b> ${escapeHtml(id)} ${statusBadge(pacote.status)}</p><form id="segunda-dados">
          <label>Motorista <input id="segunda-motorista" required /></label>
          <label>Data da rota <input id="segunda-data" type="date" required value="${hoje()}" /></label>
          <label>Transportadora <select id="segunda-transp" required><option value="">Selecione</option><option value="LOG SERVIÇOS">LOG SERVIÇOS</option><option value="MELI EXTRA">MELI EXTRA</option></select></label>
          <label>Rota (opcional) <input id="segunda-rota" /></label>
          <label>Observação (opcional) <textarea id="segunda-observacao"></textarea></label>
          <button class="btn btn-primary btn-block" type="submit">Confirmar saída para 2ª tentativa</button></form>`;
        const form = $('#segunda-dados', area);
        $('#segunda-transp', form).value = ['LOG SERVIÇOS', 'MELI EXTRA'].includes(pacote.transportadora) ? pacote.transportadora : '';
        form.addEventListener('submit', async event => {
          event.preventDefault();
          const botao = form.querySelector('button');
          if (botao.disabled) return;
          botao.disabled = true;
          try {
            const salvo = await DB.registrarSegundaTentativa(id, { motorista: $('#segunda-motorista', form).value, data_rota: $('#segunda-data', form).value, transportadora: $('#segunda-transp', form).value, rota: $('#segunda-rota', form).value, observacao: $('#segunda-observacao', form).value }, Auth.current());
            sessao.push({ ...salvo, segunda_tentativa_em: new Date() });
            $('#segunda-count', container).textContent = sessao.length;
            const lista = $('#segunda-list', container);
            lista.innerHTML = '';
            sessao.forEach(item => {
              const linha = el('div', { class: 'list-item' });
              linha.innerHTML = `${U.pacoteDetalhes(item)} <span class="grow">${escapeHtml(item.motorista)}</span> ${statusBadge(item.status)}`;
              lista.appendChild(linha);
            });
            if (atual === sequencia) area.innerHTML = '<p class="empty">Bipe o próximo pacote.</p>';
            beep(true); toast(`Pacote ${id} enviado para 2ª tentativa.`, 'ok');
          } catch (e) { beep(false); toast('Erro ao registrar saída: ' + (e.message || e), 'error'); }
          finally { botao.disabled = false; }
        });
      } catch (e) {
        if (atual === sequencia) area.innerHTML = `<p>Erro ao consultar pacote: ${escapeHtml(e.message || e)}</p>`;
      }
    });
  }

  Router.register('segunda-tentativa', { render });
})();
