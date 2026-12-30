(function () {
  const { db, firebase } = window.fb;
  const colecao = () => db.collection('roteirizacoes');
  const resumos = () => db.collection('roteirizacoes_resumos');
  const grupos = () => db.collection('devolucoes');
  const pacotes = () => db.collection('pacotes');
  const historico = () => db.collection('historico');
  const agora = () => firebase.firestore.FieldValue.serverTimestamp();

  function validar(dados) {
    if (!dados || !Array.isArray(dados.pacotes) || !Array.isArray(dados.rotas) || dados.pacotes.length > RoteirizadorCore.LIMITE_PACOTES) throw new Error('Planejamento inválido ou acima do limite de 1000 pacotes.');
    if (dados.pendencias != null && (!Array.isArray(dados.pendencias) || dados.pendencias.length > RoteirizadorCore.LIMITE_PACOTES)) throw new Error('Pendências inválidas ou acima do limite.');
    const ids = new Set();
    const rotas = new Map(dados.rotas.map(rota => [rota.id, rota]));
    if (rotas.size !== dados.rotas.length) throw new Error('Identificador de rota duplicado.');
    dados.pacotes.forEach(pacote => {
      if (!pacote.id || ids.has(pacote.id)) throw new Error('ID vazio ou duplicado no planejamento.');
      ids.add(pacote.id);
      if (pacote.rota && !rotas.has(pacote.rota)) throw new Error('Pacote associado a rota inexistente.');
      if (pacote.rota && RoteirizadorCore.cidadeChave(pacote.cidade) !== RoteirizadorCore.cidadeChave(rotas.get(pacote.rota).cidade)) throw new Error('Pacote e rota pertencem a cidades diferentes.');
    });
    dados.rotas.forEach(rota => {
      if (dados.pacotes.filter(pacote => pacote.rota === rota.id).length > RoteirizadorCore.CAPACIDADE) throw new Error('Rota excede 124 pacotes.');
    });
    return RoteirizadorCore.serializar(dados);
  }

  async function validarMotoristas(dados, anteriores = new Map()) {
    for (const rota of dados.rotas) {
      if (!rota.intencao || (anteriores.has(rota.id) && anteriores.get(rota.id) === rota.intencao.motorista)) continue;
      rota.intencao.motorista = await DB.motoristaCadastrado(rota.intencao.motorista);
    }
  }

  function estadoPlanejamento(dados) {
    if (dados.rotas.some(rota => rota.estado === 'aprovando')) return 'aprovando';
    if (dados.rotas.length && dados.rotas.every(rota => rota.estado === 'aprovado')) return 'aprovado';
    if (dados.rotas.some(rota => rota.estado === 'aprovado')) return 'parcial';
    return 'rascunho';
  }

  function resumo(dados, revisao) {
    return { revisao, criado_por: dados.criado_por || '', criado_por_nome: dados.criado_por_nome || '', total_pacotes: dados.pacotes.length, total_rotas: dados.rotas.length, estado: estadoPlanejamento(dados), atualizada_em: agora() };
  }

  function ler(snapshot) {
    if (!snapshot.exists) throw new Error('Planejamento não encontrado.');
    return { id: snapshot.id, revisao: snapshot.data().revisao, dados: JSON.parse(snapshot.data().payload) };
  }

  async function criar(dados) {
    const ref = colecao().doc();
    validar(dados);
    await validarMotoristas(dados);
    const payload = validar(dados);
    await db.runTransaction(async transacao => {
      const snapshot = await transacao.get(ref);
      if (snapshot.exists) throw new Error('Planejamento já existe.');
      transacao.set(ref, { revisao: 1, payload });
      transacao.set(resumos().doc(ref.id), resumo(dados, 1));
    });
    return ref.id;
  }

  async function alterar(id, revisao, modificar) {
    const ref = colecao().doc(id);
    return db.runTransaction(async transacao => {
      const atual = ler(await transacao.get(ref));
      if (atual.revisao !== revisao) throw new Error('Conflito: outro operador alterou o planejamento. Atualize e reaplique sua edição.');
      const protegidas = atual.dados.rotas.filter(rota => rota.estado !== 'rascunho').map(rota => ({ rota: JSON.stringify(rota), pacotes: JSON.stringify(atual.dados.pacotes.filter(pacote => pacote.rota === rota.id).map(pacote => pacote.id).sort()), id: rota.id }));
      const motoristasAnteriores = new Map(atual.dados.rotas.map(rota => [rota.id, rota.intencao && rota.intencao.motorista]));
      const dados = modificar(atual.dados);
      protegidas.forEach(protegida => {
        const rota = dados.rotas.find(item => item.id === protegida.id);
        const ids = dados.pacotes.filter(pacote => pacote.rota === protegida.id).map(pacote => pacote.id).sort();
        if (!rota || JSON.stringify(rota) !== protegida.rota || JSON.stringify(ids) !== protegida.pacotes) throw new Error('Rota congelada ou aprovada não pode ser editada.');
      });
      await validarMotoristas(dados, motoristasAnteriores);
      const payload = validar(dados);
      const proxima = atual.revisao + 1;
      transacao.set(ref, { revisao: proxima, payload });
      transacao.set(resumos().doc(id), resumo(dados, proxima));
      return { id, revisao: proxima, dados };
    });
  }

  function observar(id, aoAtualizar, aoErro) {
    return colecao().doc(id).onSnapshot(snapshot => {
      try { aoAtualizar(ler(snapshot), snapshot.metadata); } catch (erro) { aoErro(erro); }
    }, aoErro);
  }

  async function listar(ultimo) {
    let consulta = resumos().orderBy('atualizada_em', 'desc').limit(20);
    if (ultimo) consulta = consulta.startAfter(ultimo);
    const resultado = await consulta.get();
    return { itens: resultado.docs.map(doc => ({ id: doc.id, ...doc.data() })), ultimo: resultado.docs[resultado.docs.length - 1] || null, mais: resultado.docs.length === 20 };
  }

  async function congelar(id, revisao, rotaId, formulario, aceitarSobra = false) {
    const nome = String(formulario.nome || '').trim();
    const motorista = await DB.motoristaCadastrado(formulario.motorista);
    const data_saida = String(formulario.data_saida || '').trim();
    if (!nome || !motorista || !/^\d{4}-\d{2}-\d{2}$/.test(data_saida)) throw new Error('Informe nome, motorista e data de saída.');
    return alterar(id, revisao, dados => {
      const rota = dados.rotas.find(item => item.id === rotaId);
      if (!rota || rota.estado !== 'rascunho') throw new Error('A rota não está disponível para aprovação.');
      const ids = dados.pacotes.filter(pacote => pacote.rota === rotaId).map(pacote => pacote.id).sort();
      if (!ids.length || ids.length > 124) throw new Error('A rota deve conter entre 1 e 124 pacotes.');
      if (RoteirizadorCore.sobraPendente(rota, dados.pacotes)) {
        if (!aceitarSobra) throw new Error('Confirme explicitamente a aprovação da rota acima da meta ou decida o destino do excedente.');
        rota.sobra = { excedente: RoteirizadorCore.excedenteRota(rota, dados.pacotes), decisao: 'manter' };
      }
      rota.estado = 'aprovando';
      rota.intencao = { id: U.uid('AMB-'), nome, motorista, data_saida, pacotes: ids, revisao };
      return dados;
    });
  }

  async function cancelar(id, rotaId, intencaoId) {
    const ref = colecao().doc(id);
    return db.runTransaction(async transacao => {
      const atual = ler(await transacao.get(ref));
      const rota = atual.dados.rotas.find(item => item.id === rotaId);
      if (!rota || rota.estado !== 'aprovando' || !rota.intencao) throw new Error('Não há aprovação pendente.');
      if (!intencaoId || rota.intencao.id !== intencaoId) throw new Error('A aprovação pendente foi substituída. Atualize o planejamento.');
      const grupo = await transacao.get(grupos().doc(rota.intencao.id));
      if (grupo.exists) throw new Error('Ambulância já existe; não é possível cancelar a aprovação.');
      rota.estado = 'rascunho';
      delete rota.intencao;
      const payload = validar(atual.dados), revisao = atual.revisao + 1;
      transacao.set(ref, { revisao, payload });
      transacao.set(resumos().doc(id), resumo(atual.dados, revisao));
      return { id, revisao, dados: atual.dados };
    });
  }

  async function aprovar(id, rotaId, intencaoId) {
    const abertas = await DB.listDevolucoes('aberta');
    const ref = colecao().doc(id);
    return db.runTransaction(async transacao => {
      const atual = ler(await transacao.get(ref));
      const rota = atual.dados.rotas.find(item => item.id === rotaId);
      if (!rota || !rota.intencao || !['aprovando', 'aprovado'].includes(rota.estado)) throw new Error('Não há aprovação pendente.');
      if (!intencaoId || rota.intencao.id !== intencaoId) throw new Error('A intenção de aprovação foi substituída. Atualize o planejamento.');
      const intencao = rota.intencao;
      const ids = atual.dados.pacotes.filter(pacote => pacote.rota === rotaId).map(pacote => pacote.id).sort();
      if (JSON.stringify(ids) !== JSON.stringify(intencao.pacotes) || !ids.length || ids.length > 124) throw new Error('A composição congelada foi alterada.');
      const grupoRef = grupos().doc(intencao.id);
      const grupoSnap = await transacao.get(grupoRef);
      if (grupoSnap.exists) {
        const grupo = grupoSnap.data();
        if (grupo.tipo !== 'ambulancia' || grupo.nome !== intencao.nome || grupo.motorista !== intencao.motorista || grupo.data_saida !== intencao.data_saida || JSON.stringify((grupo.itens || []).slice(0, ids.length).map(item => item.id)) !== JSON.stringify(ids) || !grupo.roteirizacao || grupo.roteirizacao.id !== id || grupo.roteirizacao.rota !== rotaId || grupo.roteirizacao.revisao !== intencao.revisao) throw new Error('Identificador de Ambulância associado a outra intenção.');
        if (rota.estado !== 'aprovado') throw new Error('Grupo existente sem confirmação atômica; procure suporte.');
        return intencao.id;
      }
      if (rota.estado !== 'aprovando') throw new Error('Ambulância aprovada não encontrada; procure suporte.');
      const motoristaChave = DB.normalizarMotorista(intencao.motorista);
      if (!motoristaChave || motoristaChave.includes('/')) throw new Error('Selecione um motorista cadastrado.');
      const motorista = await transacao.get(DB.col.motoristas().doc(motoristaChave));
      if (!motorista.exists || motorista.data().nome !== intencao.motorista) throw new Error('Selecione um motorista cadastrado antes de aprovar a Ambulância.');
      const conflito = abertas.find(devolucao => (devolucao.pacotes || []).some(pacoteId => ids.includes(U.normalizeId(pacoteId))));
      if (conflito) throw new Error('Há pacote em devolução aberta: ' + conflito.id);
      const refs = ids.map(pacoteId => pacotes().doc(pacoteId));
      const snapshots = await Promise.all(refs.map(pacoteRef => transacao.get(pacoteRef)));
      const itens = snapshots.map((snapshot, indice) => {
        if (!snapshot.exists) throw new Error('Pacote não cadastrado: ' + ids[indice]);
        const pacote = snapshot.data();
        if (pacote.reserva_ativa) throw new Error('Pacote já reservado: ' + ids[indice]);
        if (U.FINALIZADOS.includes(pacote.status)) throw new Error('Pacote finalizado: ' + ids[indice]);
        U.tentativasRealizadas(pacote);
        return { id: ids[indice], status_anterior: pacote.status || null };
      });
      rota.estado = 'aprovado';
      const payload = validar(atual.dados), revisao = atual.revisao + 1;
      const operador = Auth.current();
      transacao.set(ref, { revisao, payload });
      transacao.set(resumos().doc(id), resumo(atual.dados, revisao));
      transacao.set(grupoRef, { tipo: 'ambulancia', exclusao_restrita: true, nome: intencao.nome, motorista: intencao.motorista, motorista_chave: motoristaChave, data_saida: intencao.data_saida, status: 'aguardando_retirada', itens, roteirizacao: { id, rota: rotaId, revisao: intencao.revisao }, criada_em: agora(), operador_criacao: operador ? operador.uid : null, operador_criacao_nome: operador ? operador.nome : null });
      itens.forEach((item, indice) => {
        transacao.set(refs[indice], { status: U.STATUS.AGUARDANDO_RETIRADA, reserva_ativa: { tipo: 'ambulancia', id: grupoRef.id, status_anterior: item.status_anterior }, atualizado_em: agora() }, { merge: true });
        transacao.set(historico().doc(), { tipo: 'ambulancia', id_pacote: item.id, status_anterior: item.status_anterior, status_novo: U.STATUS.AGUARDANDO_RETIRADA, operador: operador ? operador.uid : null, operador_nome: operador ? operador.nome : null, data_hora: agora(), detalhes: { acao: 'preparacao', ambulancia_id: grupoRef.id, nome: intencao.nome } });
      });
      return intencao.id;
    });
  }

  async function apagar(id) {
    if (!(window.Auth && Auth.isSupervisor && Auth.isSupervisor())) throw new Error('Apenas o Supervisor pode apagar planejamentos.');
    const ref = colecao().doc(id);
    await db.runTransaction(async transacao => {
      const atual = ler(await transacao.get(ref));
      if (atual.dados.rotas.some(rota => rota.estado === 'aprovando')) throw new Error('Há aprovação pendente. Retome ou cancele a aprovação antes de apagar o planejamento.');
      transacao.delete(ref);
      transacao.delete(resumos().doc(id));
    });
  }

  window.RoteirizadorDB = { criar, alterar, observar, listar, congelar, cancelar, aprovar, apagar };
})();
