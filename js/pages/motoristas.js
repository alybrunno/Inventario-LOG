(function () {
  const { $, escapeHtml, toast } = window.U;

  async function render(container) {
    if (!Auth.isSupervisor()) {
      container.innerHTML = '<div class="card"><h3>Acesso restrito</h3><p>Apenas o Supervisor pode gerenciar motoristas.</p></div>';
      return;
    }
    const motoristas = await DB.listMotoristas();
    let previa = null;
    let importando = false;
    container.innerHTML = `<div class="recebimento"><div class="recebimento-indice">CADASTROS · SUPERVISOR</div><h2 class="page-title">Motoristas</h2><p class="muted">Consulte e mantenha os nomes disponíveis para os lotes.</p><div class="recebimento-motoristas"><section class="card"><div class="recebimento-indice">CADASTRO DE MOTORISTAS</div><h3>Motoristas cadastrados <span class="pill-count" id="motoristas-total"></span></h3><label>Buscar motorista<input type="search" id="motoristas-busca" placeholder="Digite um nome"></label><div id="motoristas-lista" class="recebimento-lista"></div><p class="muted small" id="motoristas-contagem"></p></section><div><section class="card"><div class="recebimento-indice">NOVO MOTORISTA</div><h3>Adicionar ao cadastro</h3><p class="muted small">O nome ficará disponível para seleção no lote.</p><form id="motoristas-form"><label>Nome completo<input id="motoristas-nome" required maxlength="120" autocomplete="off"></label><button class="btn btn-primary btn-block" type="submit">Incluir motorista</button></form><p class="muted small">A comparação ignora maiúsculas, acentos e espaços. Nomes já gravados em pacotes não são alterados.</p></section><section class="card"><div class="recebimento-indice">CARGA INICIAL</div><h3>Importar lista</h3><p class="muted small">Cole os nomes ou escolha um arquivo .txt, com um nome por linha.</p><label>Arquivo .txt<input id="motoristas-arquivo" type="file" accept=".txt,text/plain"></label><label>Lista de nomes<textarea id="motoristas-texto" rows="6" placeholder="Um nome por linha"></textarea></label><div class="btn-row"><button type="button" class="btn btn-ghost" id="motoristas-prever">Ver prévia</button><button type="button" class="btn btn-primary" id="motoristas-importar" disabled>Importar lista</button></div><div id="motoristas-previa" aria-live="polite"></div><p id="motoristas-progresso" class="muted small" role="status"></p></section></div></div></div>`;
    const atualizar = () => {
      const filtro = DB.normalizarMotorista($('#motoristas-busca', container).value);
      const encontrados = motoristas.filter(nome => DB.normalizarMotorista(nome).includes(filtro));
      $('#motoristas-total', container).textContent = motoristas.length;
      $('#motoristas-contagem', container).textContent = `${encontrados.length} de ${motoristas.length} motoristas`;
      $('#motoristas-lista', container).innerHTML = encontrados.map(nome => `<div class="recebimento-motorista">${escapeHtml(nome)} <span class="muted small">Cadastrado</span></div>`).join('') || '<p class="empty">Nenhum motorista encontrado.</p>';
    };
    const invalidar = () => {
      previa = null;
      $('#motoristas-importar', container).disabled = true;
      $('#motoristas-previa', container).innerHTML = '';
      $('#motoristas-progresso', container).textContent = '';
    };
    const atualizarMotoristas = async () => {
      motoristas.splice(0, motoristas.length, ...await DB.listMotoristas());
      atualizar();
    };
    $('#motoristas-busca', container).oninput = atualizar;
    $('#motoristas-form', container).onsubmit = async evento => {
      evento.preventDefault();
      const botao = evento.currentTarget.querySelector('button');
      if (botao.disabled || importando) return;
      botao.disabled = true;
      try {
        const input = $('#motoristas-nome', container);
        await DB.incluirMotorista(input.value);
        await atualizarMotoristas();
        invalidar();
        input.value = '';
        toast('Motorista incluído.', 'ok');
      } catch (erro) { toast('Não foi possível incluir: ' + (erro.message || erro), 'error'); }
      finally { botao.disabled = false; }
    };
    $('#motoristas-texto', container).oninput = invalidar;
    $('#motoristas-arquivo', container).onchange = async evento => {
      invalidar();
      const arquivo = evento.target.files[0];
      if (!arquivo) return;
      const texto = $('#motoristas-texto', container);
      const prever = $('#motoristas-prever', container);
      texto.value = '';
      if (!arquivo.name.toLowerCase().endsWith('.txt') || arquivo.size > 1024 * 1024) {
        evento.target.value = '';
        toast('Escolha um arquivo .txt de até 1 MB.', 'warn');
        return;
      }
      texto.disabled = prever.disabled = evento.target.disabled = true;
      try { texto.value = (await arquivo.text()).replace(/^\uFEFF/, ''); }
      catch (erro) { toast('Não foi possível ler o arquivo.', 'error'); }
      finally { texto.disabled = prever.disabled = evento.target.disabled = false; }
    };
    $('#motoristas-prever', container).onclick = async () => {
      if (importando) return;
      const controles = ['#motoristas-prever', '#motoristas-texto', '#motoristas-arquivo', '#motoristas-form button', '#motoristas-nome'].map(seletor => $(seletor, container));
      controles.forEach(controle => { controle.disabled = true; });
      invalidar();
      try {
        const linhas = $('#motoristas-texto', container).value.replace(/^\uFEFF/, '').split(/\r?\n/).map(nome => nome.trim().replace(/\s+/g, ' ')).filter(Boolean);
        if (!linhas.length || linhas.length > 5000) throw new Error('Informe de 1 a 5.000 nomes, um por linha.');
        await atualizarMotoristas();
        const cadastrados = new Set(motoristas.map(DB.normalizarMotorista));
        const vistos = new Set();
        const grupos = { novos: [], existentes: [], duplicados: [], invalidos: [] };
        linhas.forEach(nome => {
          const chave = DB.normalizarMotorista(nome);
          if (!chave || nome.length > 120 || chave.length > 120 || chave.includes('/')) grupos.invalidos.push(nome);
          else if (vistos.has(chave)) grupos.duplicados.push(nome);
          else {
            vistos.add(chave);
            grupos[cadastrados.has(chave) ? 'existentes' : 'novos'].push(nome);
          }
        });
        previa = grupos;
        const titulos = { novos: 'Novos', existentes: 'Já existentes', duplicados: 'Duplicados na lista', invalidos: 'Inválidos' };
        $('#motoristas-previa', container).innerHTML = `<h4>Prévia da importação</h4>${Object.entries(grupos).map(([grupo, nomes]) => `<details ${grupo === 'invalidos' && nomes.length ? 'open' : ''}><summary>${titulos[grupo]}: <b>${nomes.length}</b></summary>${nomes.length ? `<ul>${nomes.map(nome => `<li>${escapeHtml(nome)}</li>`).join('')}</ul>` : '<p class="muted small">Nenhum.</p>'}</details>`).join('')}<p class="muted small">Duplicatas são comparadas ignorando maiúsculas, acentos e espaços.${grupos.invalidos.length ? ' Corrija nomes inválidos antes de importar (máximo de 120 caracteres, sem /).' : ''}</p>`;
        $('#motoristas-importar', container).disabled = !grupos.novos.length || !!grupos.invalidos.length;
      } catch (erro) { toast('Não foi possível preparar a prévia: ' + (erro.message || erro), 'error'); }
      finally { controles.forEach(controle => { controle.disabled = false; }); }
    };
    $('#motoristas-importar', container).onclick = async () => {
      if (importando || !previa || !previa.novos.length || previa.invalidos.length) return;
      importando = true;
      const controles = ['#motoristas-importar', '#motoristas-prever', '#motoristas-texto', '#motoristas-arquivo', '#motoristas-form button', '#motoristas-nome'].map(seletor => $(seletor, container));
      controles.forEach(controle => { controle.disabled = true; });
      const status = $('#motoristas-progresso', container);
      try {
        const resultado = await DB.importarMotoristas(previa.novos, progresso => { status.textContent = `Processados ${progresso.processados} de ${progresso.total}; ${progresso.criados} incluídos, ${progresso.existentes} já existentes.`; });
        await atualizarMotoristas();
        status.textContent = `Importação concluída: ${resultado.criados} incluídos, ${resultado.existentes} já existentes durante a gravação. Refaça a prévia para conferir a lista.`;
        previa = null;
      } catch (erro) {
        status.textContent = erro.message || 'Não foi possível importar a lista.';
        previa = null;
        try { await atualizarMotoristas(); } catch (_) {}
      } finally {
        importando = false;
        controles.forEach(controle => { controle.disabled = false; });
        $('#motoristas-importar', container).disabled = true;
      }
    };
    atualizar();
  }
  Router.register('motoristas', { render });
})();
