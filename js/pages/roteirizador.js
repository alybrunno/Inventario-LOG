(function () {
  const { $, el, escapeHtml, toast, confirmDialog, fmtDateTime } = U;
  let encerrar = null;

  async function render(container) {
    const motoristas = await DB.listMotoristas();
    if (encerrar) { encerrar(); encerrar = null; }
    container.innerHTML = `<h2 class="page-title">Roteirizador</h2><div class="card"><p>Os rascunhos são compartilhados e não reservam nem alteram pacotes. Endereços ficam apenas no roteirizador. A limpeza geral não apaga estes rascunhos.</p><label>Arquivo CSV <input id="roteiro-arquivo" type="file" accept=".csv,text/csv"></label><label>Meta por rota <input id="roteiro-meta" type="number" min="1" value="5"></label><button id="roteiro-gerar" class="btn btn-primary">Gerar planejamento</button><div id="roteiro-pendencias" aria-live="polite"></div></div><div class="card"><h3>Planejamentos compartilhados</h3><div id="roteiro-lista">Carregando...</div><button id="roteiro-mais" class="btn btn-ghost" hidden>Mais planejamentos</button></div><div id="roteiro-aberto"></div>`;
    const lista = $('#roteiro-lista', container), mais = $('#roteiro-mais', container);
    let ultimo = null, geracaoLista = 0, carregandoLista = false;
    async function listar(reiniciar) {
      if (carregandoLista && !reiniciar) return;
      const geracao = reiniciar ? ++geracaoLista : geracaoLista;
      const cursor = reiniciar ? null : ultimo;
      carregandoLista = true; mais.disabled = true;
      try {
        const pagina = await RoteirizadorDB.listar(cursor);
        if (geracao !== geracaoLista) return;
        if (reiniciar) lista.innerHTML = '';
        pagina.itens.forEach(item => {
          const linha = el('div', { class: 'list-item roteiro-planejamento-item' });
          linha.innerHTML = `<span class="grow roteiro-planejamento-resumo"><strong>${escapeHtml(item.estado || 'rascunho')}</strong> · ${escapeHtml(fmtDateTime(item.atualizada_em))}<br>${escapeHtml(item.criado_por_nome || 'Operador não informado')} · ${item.total_pacotes} pacote(s) · ${item.total_rotas} rota(s)</span>`;
          const botao = el('button', { class: 'btn btn-ghost', text: 'Abrir' });
          botao.addEventListener('click', () => abrir(container, item.id, motoristas));
          linha.appendChild(botao);
          if (Auth.canDelete()) {
            const apagar = el('button', { class: 'btn btn-danger btn-sm', text: 'Apagar' });
            apagar.addEventListener('click', async () => {
              if (!Auth.requireDelete()) return;
              if (!await confirmDialog('Apagar este planejamento e seu resumo? Ambulâncias já criadas, pacotes e status NÃO serão alterados.', { title: 'Apagar planejamento', danger: true })) return;
              apagar.disabled = true;
              try {
                await RoteirizadorDB.apagar(item.id);
                const aberto = $('#roteiro-aberto', container);
                if (aberto.dataset.planejamentoId === item.id) {
                  if (encerrar) encerrar();
                  aberto.innerHTML = ''; delete aberto.dataset.planejamentoId;
                }
                toast('Planejamento apagado. Ambulâncias e pacotes foram preservados.', 'ok');
                await listar(true);
              } catch (erro) { toast(mensagem(erro), 'error', 8000); apagar.disabled = false; }
            });
            linha.appendChild(apagar);
          }
          lista.appendChild(linha);
        });
        if (reiniciar && !pagina.itens.length) lista.textContent = 'Nenhum planejamento compartilhado.';
        ultimo = pagina.ultimo; mais.hidden = !pagina.mais;
      } catch (erro) {
        if (geracao === geracaoLista) lista.textContent = mensagem(erro);
      } finally {
        if (geracao === geracaoLista) { carregandoLista = false; mais.disabled = false; }
      }
    }
    mais.addEventListener('click', () => listar(false));
    $('#roteiro-gerar', container).addEventListener('click', async evento => {
      const botao = evento.currentTarget, pendencias = $('#roteiro-pendencias', container);
      const arquivo = $('#roteiro-arquivo', container).files[0];
      if (!arquivo) { toast('Selecione o arquivo CSV.', 'warn'); return; }
      botao.disabled = true;
      try {
        const texto = await arquivo.text();
        if (new TextEncoder().encode(texto).length > RoteirizadorCore.LIMITE_BYTES) throw new Error('CSV excede o limite seguro de 700.000 bytes.');
        const leitura = RoteirizadorCore.validarCSV(texto);
        const cadastro = await RoteirizadorCore.verificarCadastro(leitura.validos, DB);
        const elegiveis = cadastro.validos;
        leitura.invalidos.push(...cadastro.invalidos);
        pendencias.innerHTML = leitura.invalidos.length ? `<h4>Linhas não incluídas</h4><ul>${leitura.invalidos.map(item => `<li>${escapeHtml(item.id || 'ID ausente')}${item.linha ? ` (linha ${item.linha})` : ''}: ${escapeHtml(item.erros.join(', '))}</li>`).join('')}</ul>` : '<p>Nenhuma pendência.</p>';
        if (!elegiveis.length) throw new Error('Nenhum pacote válido e cadastrado para gerar rotas.');
        const meta = Number($('#roteiro-meta', container).value);
        const resultado = RoteirizadorCore.agrupar(elegiveis, meta);
        const rotas = resultado.rotas.map(rota => {
          const excedente = Math.max(0, rota.pacotes.length - meta);
          return { id: U.uid('ROT-'), cidade: rota.cidade, meta, estado: 'rascunho', ...(excedente ? { sobra: { excedente, decisao: null } } : {}) };
        });
        resultado.rotas.forEach((rota, indice) => rota.pacotes.forEach(id => { elegiveis.find(pacote => pacote.id === id).rota = rotas[indice].id; }));
        const operador = Auth.current();
        const dados = { criado_por: operador ? operador.uid : '', criado_por_nome: operador ? operador.nome : '', pacotes: elegiveis, rotas, avisos: resultado.avisos, pendencias: leitura.invalidos };
        const id = await RoteirizadorDB.criar(dados);
        toast('Planejamento compartilhado criado.', 'ok'); await listar(true); abrir(container, id, motoristas);
      } catch (erro) { toast(mensagem(erro), 'error', 8000); }
      finally { botao.disabled = false; }
    });
    await listar(true);
  }

  function mensagem(erro) {
    if (erro && erro.code === 'permission-denied') return 'Acesso ao planejamento indisponível. As permissões do serviço precisam ser verificadas.';
    return erro && erro.message || 'Não foi possível comunicar com o serviço.';
  }

  function abrir(container, id, motoristas) {
    if (encerrar) encerrar();
    const area = $('#roteiro-aberto', container);
    area.dataset.planejamentoId = id;
    let atual = null, sujo = false, remoto = null, mapa = null, camada = null;
    area.innerHTML = '<div class="card"><h3>Planejamento</h3><p id="roteiro-estado" aria-live="polite">Carregando...</p><button id="roteiro-atualizar" class="btn btn-ghost" hidden>Descartar formulário e atualizar</button><div id="roteiro-conteudo"></div></div>';
    const estado = $('#roteiro-estado', area), conteudo = $('#roteiro-conteudo', area), atualizar = $('#roteiro-atualizar', area);
    atualizar.addEventListener('click', () => { if (remoto) atual = remoto; remoto = null; sujo = false; atualizar.hidden = true; estado.textContent = 'Formulário descartado.'; desenhar(); });
    function marcarSujo(formulario) {
      sujo = true;
      atualizar.hidden = false;
      conteudo.querySelectorAll('form').forEach(outro => {
        if (outro !== formulario) outro.querySelectorAll('input, button, select').forEach(controle => { controle.disabled = true; });
      });
    }
    function aplicarSalvo(salvo) {
      atual = remoto && remoto.revisao > salvo.revisao ? remoto : salvo;
      remoto = null; sujo = false; atualizar.hidden = true; desenhar();
    }
    function bloquearControles() {
      const controles = [atualizar, ...conteudo.querySelectorAll('input, button, select')];
      const estados = controles.map(controle => controle.disabled);
      controles.forEach(controle => { controle.disabled = true; });
      return () => controles.forEach((controle, indice) => { controle.disabled = estados[indice]; });
    }
    async function decidirSobra(rotaId, acao) {
      if (sujo) { estado.textContent = 'Conclua ou descarte o formulário antes de decidir a sobra.'; return; }
      sujo = true;
      const restaurarControles = bloquearControles();
      estado.textContent = 'Salvando decisão da sobra...';
      try {
        const salvo = await RoteirizadorDB.alterar(id, atual.revisao, copia => RoteirizadorCore.resolverSobra(copia, rotaId, acao, acao === 'nova_rota' ? U.uid('ROT-') : null));
        aplicarSalvo(salvo); estado.textContent = 'Decisão da sobra salva e compartilhada.';
      } catch (erro) { sujo = false; estado.textContent = mensagem(erro); if (remoto) atualizar.hidden = false; }
      finally { restaurarControles(); }
    }
    function desenhar() {
      if (!atual) return;
      if (mapa) { mapa.remove(); mapa = null; }
      const dados = atual.dados;
      const sequencias = new Map(), nomesRotas = new Map();
      dados.rotas.forEach(rota => {
        const chave = RoteirizadorCore.cidadeChave(rota.cidade);
        const numero = (sequencias.get(chave) || 0) + 1;
        sequencias.set(chave, numero);
        const nome = typeof rota.nome === 'string' ? rota.nome.trim() : '';
        const padrao = RoteirizadorCore.cidadeChave(nome);
        const generico = !nome || padrao === 'rascunho' || padrao === RoteirizadorCore.cidadeChave(`${rota.cidade} — rascunho`);
        nomesRotas.set(rota.id, !generico ? nome : `${rota.cidade} — ${rota.estado === 'rascunho' ? `Rascunho ${numero}` : rota.estado}`);
      });
      const pendencias = Array.isArray(dados.pendencias) ? dados.pendencias : [];
      conteudo.innerHTML = `<p>${(dados.avisos || []).map(escapeHtml).join(' ')}</p>${pendencias.length ? `<details><summary>Pendências do arquivo (${pendencias.length})</summary><ul>${pendencias.map(item => `<li>${escapeHtml(item.id || 'ID ausente')}${item.linha ? ` (linha ${item.linha})` : ''}: ${escapeHtml((item.erros || []).join(', '))}</li>`).join('')}</ul></details>` : ''}<p class="muted small">O mapa usa tiles externos; o provedor pode identificar a área visualizada. Não representa itinerário viário.</p><label>Rota do mapa <select id="roteiro-mapa-rota">${dados.rotas.map(rota => `<option value="${escapeHtml(rota.id)}">${escapeHtml(nomesRotas.get(rota.id))}</option>`).join('')}</select></label><div id="roteiro-mapa" style="height:300px;max-width:100%"></div><div id="roteiro-rotas"></div><h4>Não alocados</h4><div id="roteiro-nao-alocados"></div>`;
      const listaMotoristas = el('datalist', { id: 'roteiro-motoristas' });
      listaMotoristas.innerHTML = motoristas.map(nome => `<option value="${escapeHtml(nome)}"></option>`).join('');
      conteudo.appendChild(listaMotoristas);
      if (!motoristas.length) { const aviso = el('p', { class: 'muted', text: 'Peça ao Supervisor para cadastrar motoristas.' }); conteudo.appendChild(aviso); }
      const rotasArea = $('#roteiro-rotas', conteudo), naoAlocados = $('#roteiro-nao-alocados', conteudo);
      const adicionar = el('form');
      adicionar.innerHTML = '<h4>Adicionar pacote cadastrado</h4><label>ID <input name="id" required></label><label>Cidade <input name="cidade" required></label><label>Bairro <input name="bairro"></label><label>Rua <input name="rua"></label><label>Número <input name="numero"></label><label>CEP <input name="cep"></label><label>Latitude <input name="latitude" required></label><label>Longitude <input name="longitude" required></label><button class="btn btn-primary">Adicionar aos não alocados</button>';
      adicionar.addEventListener('input', () => marcarSujo(adicionar));
      adicionar.addEventListener('submit', async evento => {
        evento.preventDefault();
        const botao = $('button', adicionar); botao.disabled = true; atualizar.disabled = true;
        try {
          const campos = ['id', 'cidade', 'bairro', 'rua', 'numero', 'cep', 'latitude', 'longitude'];
          const linha = campos.map(campo => '"' + adicionar.elements[campo].value.replace(/"/g, '""') + '"').join(',');
          const leitura = RoteirizadorCore.validarCSV('id_pacote,cidade,bairro,rua,numero,cep,latitude,longitude\n' + linha);
          if (leitura.invalidos.length) throw new Error(leitura.invalidos[0].erros.join(', '));
          const pacote = leitura.validos[0];
          const verificacao = await RoteirizadorCore.verificarCadastro([pacote], DB);
          if (verificacao.invalidos.length) throw new Error(verificacao.invalidos[0].erros[0]);
          const salvo = await RoteirizadorDB.alterar(id, atual.revisao, copia => {
            if (copia.pacotes.some(item => item.id === pacote.id)) throw new Error('Pacote já está no planejamento.');
            copia.pendencias = (copia.pendencias || []).filter(item => item.id !== pacote.id);
            copia.pacotes.push(pacote); return copia;
          });
          aplicarSalvo(salvo); estado.textContent = 'Pacote adicionado aos não alocados.';
        } catch (erro) { estado.textContent = mensagem(erro); }
        finally { botao.disabled = false; atualizar.disabled = false; }
      });
      conteudo.insertBefore(adicionar, rotasArea);
      function cartaoSobra(rota, itens) {
        const excedente = RoteirizadorCore.excedenteRota(rota, dados.pacotes);
        const historico = rota.sobra;
        if (!excedente && !historico) return null;
        const pendente = RoteirizadorCore.sobraPendente(rota, dados.pacotes);
        const cartao = el('div', { class: 'roteiro-sobra' + (pendente ? ' roteiro-sobra-pendente' : '') });
        let texto;
        if (pendente) texto = `${rota.cidade}: esta rota tem ${itens.length} pacote(s), ${excedente} acima da meta de ${rota.meta}. O que fazer com o excedente?`;
        else if (historico.decisao === 'manter') texto = `${rota.cidade}: sobra mantida na rota; ${historico.excedente} pacote(s) acima da meta de ${rota.meta}.`;
        else if (historico.decisao === 'nao_alocados') texto = `${rota.cidade}: ${historico.excedente} pacote(s) excedente(s) movidos para Não alocados.`;
        else if (historico.decisao === 'nova_rota') texto = `${rota.cidade}: ${historico.excedente} pacote(s) excedente(s) movidos para uma nova rota.`;
        else texto = `${rota.cidade}: havia ${historico.excedente} pacote(s) acima da meta; a composição foi alterada.`;
        cartao.innerHTML = `<strong>${pendente ? 'Decisão necessária: rota acima da meta' : 'Decisão sobre a sobra'}</strong><p>${escapeHtml(texto)}</p>`;
        if (pendente && rota.estado === 'rascunho') {
          const acoes = el('div', { class: 'roteiro-sobra-acoes' });
          [['manter', 'Manter na rota'], ['nao_alocados', 'Mover excedente para Não alocados'], ['nova_rota', 'Criar nova rota com o excedente']].forEach(([acao, titulo]) => {
            const botao = el('button', { class: 'btn ' + (acao === 'manter' ? 'btn-primary' : 'btn-ghost'), type: 'button', text: titulo, 'data-sobra-acao': acao });
            botao.addEventListener('click', () => decidirSobra(rota.id, acao));
            acoes.appendChild(botao);
          });
          cartao.appendChild(acoes);
        }
        return cartao;
      }
      function pacoteLinha(pacote, destino) {
        const linha = el('div', { class: 'list-item roteiro-pacote' });
        linha.innerHTML = `<span class="grow roteiro-pacote-texto">${escapeHtml(pacote.id)} · ${escapeHtml(pacote.cidade)} · ${escapeHtml(pacote.rua)} ${escapeHtml(pacote.numero)}</span>`;
        const rotaAtual = pacote.rota && dados.rotas.find(rota => rota.id === pacote.rota);
        if (rotaAtual && rotaAtual.estado !== 'rascunho') { destino.appendChild(linha); return; }
        const select = el('select', { class: 'roteiro-pacote-select', 'aria-label': 'Mover pacote ' + pacote.id });
        select.innerHTML = `<option value="">Não alocado</option>${dados.rotas.filter(rota => rota.estado === 'rascunho' && RoteirizadorCore.cidadeChave(rota.cidade) === RoteirizadorCore.cidadeChave(pacote.cidade)).map(rota => `<option value="${escapeHtml(rota.id)}">${escapeHtml(nomesRotas.get(rota.id))}</option>`).join('')}`;
        select.value = pacote.rota || '';
        select.addEventListener('change', async () => {
          const anterior = pacote.rota, destinoRota = select.value || null;
          if (sujo) { select.value = anterior || ''; estado.textContent = 'Conclua ou descarte o formulário antes de mover pacotes.'; return; }
          sujo = true;
          const origem = linha.parentElement;
          const alvo = destinoRota ? Array.from(rotasArea.querySelectorAll('[data-rota-id]')).find(item => item.dataset.rotaId === destinoRota) : naoAlocados;
          if (!alvo) { sujo = false; select.value = anterior || ''; estado.textContent = 'Rota de destino não encontrada.'; return; }
          const restaurarControles = bloquearControles();
          alvo.appendChild(linha);
          pacote.rota = destinoRota; estado.textContent = 'Alteração pendente de confirmação...'; atualizarMapa();
          try {
            if (destinoRota) {
              const verificacao = await RoteirizadorCore.verificarCadastro([pacote], DB);
              if (verificacao.invalidos.length) throw new Error(verificacao.invalidos[0].erros[0]);
            }
            const salvo = await RoteirizadorDB.alterar(id, atual.revisao, copia => {
              const item = copia.pacotes.find(valor => valor.id === pacote.id);
              if (!item || item.rota !== anterior) throw new Error('Pacote foi alterado por outro operador.');
              item.rota = destinoRota; return copia;
            });
            aplicarSalvo(salvo); estado.textContent = 'Alteração salva.';
          } catch (erro) { pacote.rota = anterior; origem.appendChild(linha); sujo = false; select.value = anterior || ''; atualizarMapa(); estado.textContent = mensagem(erro); if (remoto) atualizar.hidden = false; }
          finally { restaurarControles(); }
        });
        linha.appendChild(select); destino.appendChild(linha);
      }
      dados.rotas.forEach(rota => {
        const bloco = el('section', { class: 'card' });
        bloco.innerHTML = `<h4>${escapeHtml(nomesRotas.get(rota.id))}</h4><div class="roteiro-pacotes"></div>`;
        $('.roteiro-pacotes', bloco).dataset.rotaId = rota.id;
        const itens = dados.pacotes.filter(pacote => pacote.rota === rota.id);
        const avisoSobra = cartaoSobra(rota, itens);
        if (avisoSobra) bloco.insertBefore(avisoSobra, $('.roteiro-pacotes', bloco));
        itens.forEach(pacote => pacoteLinha(pacote, $('.roteiro-pacotes', bloco)));
        if (rota.estado === 'rascunho') {
          const form = el('form');
          form.innerHTML = `<label>Nome da Ambulância <input name="nome" required></label><label>Motorista <input name="motorista" list="roteiro-motoristas" placeholder="Busque ou selecione" autocomplete="off" required></label><label>Data de saída <input name="data" type="date" required></label><button class="btn btn-primary">Aprovar Ambulância</button>`;
          form.addEventListener('input', () => marcarSujo(form));
          form.addEventListener('submit', async evento => {
            evento.preventDefault();
            const motorista = motoristas.find(nome => DB.normalizarMotorista(nome) === DB.normalizarMotorista(form.elements.motorista.value));
            if (!motorista) { estado.textContent = 'Selecione um motorista cadastrado.'; return; }
            const excedente = RoteirizadorCore.excedenteRota(rota, dados.pacotes);
            let aceitarSobra = false;
            if (RoteirizadorCore.sobraPendente(rota, dados.pacotes)) {
              aceitarSobra = await confirmDialog(`${rota.cidade}: aprovar esta rota com ${itens.length} pacotes, ${excedente} acima da meta de ${rota.meta}? Para decidir outro destino, cancele e use o card de sobra.`, { title: 'Confirmar rota acima da meta' });
              if (!aceitarSobra) return;
            }
            const botao = $('button', form); botao.disabled = true; atualizar.disabled = true;
            try {
              const salvo = await RoteirizadorDB.congelar(id, atual.revisao, rota.id, { nome: form.elements.nome.value, motorista, data_saida: form.elements.data.value }, aceitarSobra);
              const intencaoId = salvo.dados.rotas.find(item => item.id === rota.id).intencao.id;
              aplicarSalvo(salvo);
              await RoteirizadorDB.aprovar(id, rota.id, intencaoId); estado.textContent = 'Ambulância criada.';
            } catch (erro) { estado.textContent = mensagem(erro); }
            finally { botao.disabled = false; atualizar.disabled = false; }
          });
          bloco.appendChild(form);
        } else if (rota.estado === 'aprovando') {
          const retomar = el('button', { class: 'btn btn-primary', text: 'Retomar aprovação' });
          retomar.addEventListener('click', async () => { if (sujo) { estado.textContent = 'Conclua ou descarte o formulário antes de retomar.'; return; } retomar.disabled = true; const intencaoId = rota.intencao.id; try { await RoteirizadorDB.aprovar(id, rota.id, intencaoId); } catch (erro) { estado.textContent = mensagem(erro); } finally { retomar.disabled = false; } });
          const cancelar = el('button', { class: 'btn btn-ghost', text: 'Cancelar aprovação pendente' });
          cancelar.addEventListener('click', async () => { if (sujo) { estado.textContent = 'Conclua ou descarte o formulário antes de cancelar.'; return; } cancelar.disabled = true; const intencaoId = rota.intencao.id; try { await RoteirizadorDB.cancelar(id, rota.id, intencaoId); } catch (erro) { estado.textContent = mensagem(erro); } finally { cancelar.disabled = false; } });
          bloco.appendChild(retomar); bloco.appendChild(cancelar);
        }
        rotasArea.appendChild(bloco);
      });
      dados.pacotes.filter(pacote => !pacote.rota).forEach(pacote => pacoteLinha(pacote, naoAlocados));
      function atualizarMapa() {
        if (!window.L) { $('#roteiro-mapa', conteudo).textContent = 'Mapa indisponível. Verifique a conexão.'; return; }
        if (!mapa) {
          mapa = L.map($('#roteiro-mapa', conteudo)).setView([-8.28, -35.97], 8);
          L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', maxZoom: 19 }).addTo(mapa);
          camada = L.layerGroup().addTo(mapa);
        }
        camada.clearLayers();
        const rotaId = $('#roteiro-mapa-rota', conteudo).value;
        const itens = dados.pacotes.filter(pacote => pacote.rota === rotaId);
        itens.forEach(pacote => L.marker([Number(pacote.latitude), Number(pacote.longitude)]).bindPopup(escapeHtml(pacote.id)).addTo(camada));
        if (itens.length) mapa.fitBounds(itens.map(pacote => [Number(pacote.latitude), Number(pacote.longitude)]), { maxZoom: 15 });
      }
      $('#roteiro-mapa-rota', conteudo).addEventListener('change', atualizarMapa);
      atualizarMapa();
    }
    const parar = RoteirizadorDB.observar(id, (valor, metadata) => {
      if (!area.isConnected) { if (encerrar) encerrar(); return; }
      if (sujo && atual) {
        if (valor.revisao !== atual.revisao) { remoto = valor; atualizar.hidden = false; estado.textContent = 'Outro operador alterou este planejamento. Seu formulário não foi sobrescrito; recarregue para reaplicar.'; }
        else if (metadata.fromCache) estado.textContent = 'Dados em cache; formulário ainda não salvo.';
        return;
      }
      atual = valor; remoto = null; estado.textContent = metadata.fromCache ? 'Dados em cache; conexão não confirmada.' : 'Planejamento sincronizado.'; desenhar();
    }, erro => { estado.textContent = mensagem(erro); });
    const observador = new MutationObserver(() => { if (!area.isConnected && encerrar) encerrar(); });
    observador.observe(container, { childList: true });
    encerrar = () => { parar(); observador.disconnect(); if (mapa) mapa.remove(); mapa = null; encerrar = null; };
  }

  Router.register('roteirizador', { render });
})();
