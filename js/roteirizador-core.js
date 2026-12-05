(function () {
  const LIMITE_PACOTES = 1000;
  const LIMITE_BYTES = 700000;
  const CAPACIDADE = 124;

  function cidadeChave(valor) {
    return String(valor || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
  }

  function distancia(primeiro, segundo) {
    const radianos = Math.PI / 180;
    const lat1 = Number(primeiro.latitude) * radianos;
    const lat2 = Number(segundo.latitude) * radianos;
    const deltaLat = lat2 - lat1;
    const deltaLon = (Number(segundo.longitude) - Number(primeiro.longitude)) * radianos;
    const haversine = Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
    return 12742000 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, haversine))));
  }

  function validarCSV(texto) {
    const { header, rows } = U.parseCSV(texto);
    const campos = ['ID_PACOTE', 'CIDADE', 'BAIRRO', 'RUA', 'NUMERO', 'CEP', 'LATITUDE', 'LONGITUDE'];
    const ausentes = campos.filter(campo => !header.includes(campo));
    if (ausentes.length) throw new Error('Colunas ausentes: ' + ausentes.join(', '));
    if (rows.length > LIMITE_PACOTES) throw new Error('O arquivo excede 1000 linhas.');
    const contagem = new Map();
    rows.forEach(linha => {
      const id = U.normalizeId(linha.ID_PACOTE);
      if (id) contagem.set(id, (contagem.get(id) || 0) + 1);
    });
    const validos = [], invalidos = [];
    rows.forEach((linha, indice) => {
      const id = U.normalizeId(linha.ID_PACOTE);
      const latitude = linha.LATITUDE, longitude = linha.LONGITUDE;
      const erros = [];
      if (!id || id.includes('/') || id === '.' || id === '..' || /^__.*__$/.test(id) || new TextEncoder().encode(id).length > 1500) erros.push('ID inválido');
      if (contagem.get(id) > 1) erros.push('ID duplicado');
      if (!cidadeChave(linha.CIDADE)) erros.push('cidade ausente');
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(latitude) || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(longitude) || !Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude)) || Math.abs(Number(latitude)) > 90 || Math.abs(Number(longitude)) > 180) erros.push('coordenadas inválidas');
      if (erros.length) invalidos.push({ linha: indice + 2, id, erros });
      else validos.push({ id, cidade: linha.CIDADE, bairro: linha.BAIRRO, rua: linha.RUA, numero: linha.NUMERO, cep: linha.CEP, latitude, longitude, rota: null });
    });
    return { validos, invalidos };
  }

  async function verificarCadastro(pacotes, servico) {
    const encontrados = await servico.getPacotes(pacotes.map(pacote => pacote.id));
    const porId = new Map(encontrados.map(pacote => [pacote.id, pacote]));
    const abertas = await servico.listDevolucoes('aberta');
    const validos = [], invalidos = [];
    pacotes.forEach(pacote => {
      const existente = porId.get(pacote.id);
      const emDevolucao = abertas.some(grupo => (grupo.pacotes || []).some(id => U.normalizeId(id) === pacote.id));
      const erro = !existente ? 'Pacote não cadastrado' : existente.reserva_ativa ? 'Pacote reservado' : U.FINALIZADOS.includes(existente.status) ? 'Pacote finalizado' : emDevolucao ? 'Pacote em devolução aberta' : '';
      if (erro) invalidos.push({ id: pacote.id, erros: [erro] });
      else validos.push(pacote);
    });
    return { validos, invalidos };
  }

  function centro(pacotes) {
    return { latitude: pacotes.reduce((total, pacote) => total + Number(pacote.latitude), 0) / pacotes.length, longitude: pacotes.reduce((total, pacote) => total + Number(pacote.longitude), 0) / pacotes.length };
  }

  function excedenteRota(rota, pacotes) {
    const meta = Number(rota.meta);
    if (!Number.isInteger(meta) || meta < 1) return 0;
    return Math.max(0, pacotes.filter(pacote => pacote.rota === rota.id).length - meta);
  }

  function sobraPendente(rota, pacotes) {
    const excedente = excedenteRota(rota, pacotes);
    return excedente > 0 && !(rota.sobra && rota.sobra.decisao === 'manter' && rota.sobra.excedente === excedente);
  }

  function excedentesMaisDistantes(rota, pacotes) {
    const itens = pacotes.filter(pacote => pacote.rota === rota.id);
    const excedente = excedenteRota(rota, pacotes);
    if (!excedente) return [];
    const referencia = centro(itens);
    return itens.slice().sort((primeiro, segundo) => {
      const diferenca = distancia(segundo, referencia) - distancia(primeiro, referencia);
      return diferenca || (primeiro.id < segundo.id ? -1 : primeiro.id > segundo.id ? 1 : 0);
    }).slice(0, excedente).map(pacote => pacote.id);
  }

  function resolverSobra(dados, rotaId, acao, novoId) {
    const rota = dados.rotas.find(item => item.id === rotaId);
    if (!rota || rota.estado !== 'rascunho') throw new Error('A rota não está disponível para decidir a sobra.');
    const excedente = excedenteRota(rota, dados.pacotes);
    if (!excedente) throw new Error('Esta rota não possui excedente.');
    if (!sobraPendente(rota, dados.pacotes)) throw new Error('A sobra desta rota já foi decidida.');
    if (!['manter', 'nao_alocados', 'nova_rota'].includes(acao)) throw new Error('Decisão de sobra inválida.');
    if (acao === 'manter') {
      rota.sobra = { excedente, decisao: 'manter' };
      return dados;
    }
    const ids = excedentesMaisDistantes(rota, dados.pacotes);
    let destino = null;
    if (acao === 'nova_rota') {
      if (!novoId || dados.rotas.some(item => item.id === novoId)) throw new Error('Identificador da nova rota inválido.');
      destino = novoId;
      const nova = { id: novoId, cidade: rota.cidade, meta: rota.meta, estado: 'rascunho' };
      if (excedente > Number(rota.meta)) nova.sobra = { excedente: excedente - Number(rota.meta), decisao: null };
      dados.rotas.push(nova);
    }
    dados.pacotes.forEach(pacote => { if (ids.includes(pacote.id)) pacote.rota = destino; });
    rota.sobra = { excedente, decisao: acao, destino };
    return dados;
  }

  function agrupar(pacotes, meta) {
    meta = Number(meta);
    if (!Number.isInteger(meta) || meta < 1) throw new Error('Informe uma meta inteira maior que zero.');
    const cidades = new Map();
    pacotes.forEach(pacote => {
      const chave = cidadeChave(pacote.cidade);
      if (!cidades.has(chave)) cidades.set(chave, []);
      cidades.get(chave).push(pacote);
    });
    const rotas = [], avisos = [];
    [...cidades.keys()].sort().forEach(chave => {
      const itens = cidades.get(chave).slice().sort((primeiro, segundo) => primeiro.id < segundo.id ? -1 : primeiro.id > segundo.id ? 1 : 0);
      const quantidade = Math.max(1, Math.floor(itens.length / meta), Math.ceil(itens.length / CAPACIDADE));
      const primeiro = itens.shift();
      const grupos = [[primeiro]];
      const minimas = itens.map(pacote => distancia(pacote, primeiro));
      while (grupos.length < quantidade) {
        let escolhido = 0;
        minimas.forEach((valor, indice) => { if (valor > minimas[escolhido]) escolhido = indice; });
        const semente = itens[escolhido];
        grupos.push([semente]);
        itens.splice(escolhido, 1);
        minimas.splice(escolhido, 1);
        itens.forEach((pacote, indice) => { minimas[indice] = Math.min(minimas[indice], distancia(pacote, semente)); });
      }
      while (itens.length) {
        const preenchendo = grupos.some(grupo => grupo.length < Math.min(meta, CAPACIDADE));
        const centros = grupos.map(centro);
        let melhor = null;
        itens.forEach((pacote, indice) => grupos.forEach((grupo, rota) => {
          if (grupo.length >= CAPACIDADE || preenchendo && grupo.length >= Math.min(meta, CAPACIDADE)) return;
          const valor = distancia(pacote, centros[rota]);
          if (!melhor || valor < melhor.valor || valor === melhor.valor && (pacote.id < melhor.id || pacote.id === melhor.id && rota < melhor.rota)) melhor = { indice, rota, valor, id: pacote.id };
        }));
        if (!melhor) throw new Error('Não foi possível distribuir os pacotes dentro da capacidade.');
        grupos[melhor.rota].push(itens.splice(melhor.indice, 1)[0]);
      }
      if (cidades.get(chave).length < meta) avisos.push(`${cidades.get(chave)[0].cidade}: quantidade inferior à meta.`);
      if (grupos.some(grupo => grupo.length > meta)) avisos.push(`${cidades.get(chave)[0].cidade}: sobra absorvida por proximidade; a meta não é limite rígido.`);
      if (Math.ceil(cidades.get(chave).length / CAPACIDADE) > Math.max(1, Math.floor(cidades.get(chave).length / meta))) avisos.push(`${cidades.get(chave)[0].cidade}: limite de 124 pacotes exigiu mais rotas.`);
      grupos.forEach(grupo => rotas.push({ cidade: grupo[0].cidade, pacotes: grupo.map(pacote => pacote.id) }));
    });
    return { rotas, avisos };
  }

  function serializar(dados) {
    const texto = JSON.stringify(dados);
    if (new TextEncoder().encode(texto).length > LIMITE_BYTES) throw new Error('Planejamento excede o limite seguro de 700.000 bytes.');
    return texto;
  }

  window.RoteirizadorCore = { LIMITE_PACOTES, LIMITE_BYTES, CAPACIDADE, cidadeChave, distancia, validarCSV, verificarCadastro, excedenteRota, sobraPendente, excedentesMaisDistantes, resolverSobra, agrupar, serializar };
})();
