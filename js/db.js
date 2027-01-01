/* ============================================================
   db.js — camada de dados (Firestore)
   Coleções: pacotes, devolucoes, usuarios, historico, comprovantes
   ============================================================ */
(function () {
  const { db, firebase } = window.fb;
  const { STATUS, uid, normalizeId } = window.U;

  const col = {
    pacotes: () => db.collection('pacotes'),
    devolucoes: () => db.collection('devolucoes'),
    usuarios: () => db.collection('usuarios'),
    motoristas: () => db.collection('motoristas'),
    historico: () => db.collection('historico'),
    comprovantes: () => db.collection('comprovantes'),
    indice: () => db.collection('indice'),
    conferencias: () => db.collection('conferencias'),
    controle: () => db.collection('controle_indice').doc('estado'),
    contadores: () => db.collection('contadores_devolucao')
  };
  const now = () => firebase.firestore.FieldValue.serverTimestamp();
  // Limite de itens por gravação de composição: as regras do Firestore limitam os acessos a documentos por gravação.
  const TAM_LOTE = 20;

  function dividirEmLotes(lista, tamanho = TAM_LOTE) {
    const lotes = [];
    for (let i = 0; i < lista.length; i += tamanho) lotes.push(lista.slice(i, i + tamanho));
    return lotes;
  }

  // Erro com dados da gravação parcial: ids já gravados e ids que ficaram de fora.
  function erroParcial(mensagem, codigo, extra) {
    return Object.assign(new Error(mensagem), { codigo, ...extra });
  }

  function ambulanciaExclusaoRestrita(dados) {
    return dados && dados.tipo === 'ambulancia' && dados.exclusao_restrita === true;
  }

  function verificarExclusaoAmbulancia(dados) {
    if (ambulanciaExclusaoRestrita(dados) && !(window.Auth && Auth.isSupervisor && Auth.isSupervisor())) throw new Error('Apenas o Supervisor pode apagar esta Ambulância.');
  }

  function verificarReserva(pacote, tipo, id) {
    const reserva = pacote && pacote.reserva_ativa;
    if (reserva && (!tipo || reserva.tipo !== tipo || reserva.id !== id)) throw new Error('Pacote reservado em ' + (reserva.tipo === 'ambulancia' ? 'outra Ambulância' : 'uma devolução aberta') + '.');
  }

  // Leitura com timeout curto; se travar, reinicia a rede do Firestore e tenta UMA vez de novo.
  const LEITURA_TIMEOUT_MS = 6000;
  async function lerComRetry(etapa, fn) {
    const tentar = () => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(Object.assign(new Error('timeout de leitura'), { code: 'leitura-timeout' })), LEITURA_TIMEOUT_MS);
      fn().then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
    });
    try { return await tentar(); }
    catch (e) {
      if (!e || e.code !== 'leitura-timeout') throw e;
      if (window.Scanner && Scanner.trace) Scanner.trace('retry', etapa);
      try { await db.disableNetwork(); } catch (_) {}
      try { await db.enableNetwork(); } catch (_) {}
      return tentar();
    }
  }

  async function lerPorIds(colecao, ids) {
    const unicos = [...new Set(ids)];
    const blocos = [];
    for (let i = 0; i < unicos.length; i += 10) blocos.push(unicos.slice(i, i + 10));
    const porBloco = await emParalelo(blocos, async chunk => {
      const snap = await lerComRetry('lerPorIds', () => colecao().where(firebase.firestore.FieldPath.documentId(), 'in', chunk).get());
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    });
    return porBloco.flat();
  }

  // Devoluções abertas que contêm cada pacote, consultadas pelo índice (Map id -> [idsDeDevolucao]).
  async function gruposAbertosPorPacote(ids) {
    const normalizados = [...new Set((ids || []).map(normalizeId).filter(Boolean))];
    const resultado = new Map();
    if (!normalizados.length) return resultado;
    const entradas = await lerPorIds(col.indice, normalizados);
    const grupoIds = [...new Set(entradas.flatMap(entrada => entrada.grupos || []))];
    const grupos = new Map((await lerPorIds(col.devolucoes, grupoIds)).map(grupo => [grupo.id, grupo]));
    entradas.forEach(entrada => {
      const abertos = (entrada.grupos || []).filter(grupoId => {
        const grupo = grupos.get(grupoId);
        return grupo && grupo.status === 'aberta' && grupo.tipo !== 'ambulancia' && (grupo.pacotes || []).some(item => normalizeId(item) === entrada.id);
      });
      if (abertos.length) resultado.set(entrada.id, abertos);
    });
    return resultado;
  }

  async function verificarDevolucaoLegada(ids, permitida) {
    const grupos = await gruposAbertosPorPacote(ids);
    for (const abertos of grupos.values()) {
      const conflito = abertos.find(grupoId => grupoId !== permitida);
      if (conflito) throw new Error('Pacote pertence à devolução aberta ' + conflito + '.');
    }
  }

  // ---------- PACOTES ----------
  async function getPacote(id) {
    id = normalizeId(id);
    const snap = await lerComRetry('getPacote', () => col.pacotes().doc(id).get());
    return snap.exists ? { id: snap.id, ...snap.data() } : null;
  }

  // Executa as consultas por blocos com no máximo 6 em paralelo, preservando a ordem dos resultados.
  async function emParalelo(itens, tarefa, limite = 6) {
    const resultados = new Array(itens.length);
    let proximo = 0;
    const trabalhadores = Array.from({ length: Math.min(limite, itens.length) }, async () => {
      while (proximo < itens.length) { const indice = proximo++; resultados[indice] = await tarefa(itens[indice]); }
    });
    await Promise.all(trabalhadores);
    return resultados;
  }

  async function getPacotes(ids) {
    // Firestore 'in' limita a 10; faz em blocos
    ids = ids.map(normalizeId).filter(Boolean);
    const blocos = [];
    for (let i = 0; i < ids.length; i += 10) blocos.push(ids.slice(i, i + 10));
    const porBloco = await emParalelo(blocos, async chunk => {
      const snap = await col.pacotes().where(firebase.firestore.FieldPath.documentId(), 'in', chunk).get();
      const lista = [];
      snap.forEach(d => lista.push({ id: d.id, ...d.data() }));
      return lista;
    });
    return porBloco.flat();
  }

  async function listPacotes() {
    const snap = await col.pacotes().get();
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }

  // Cria/atualiza pacote com merge
  async function upsertPacote(id, data) {
    id = normalizeId(id);
    await verificarDevolucaoLegada([id]);
    const ref = col.pacotes().doc(id);
    await db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      if (snap.exists) verificarReserva(snap.data());
      transaction.set(ref, { ...data, atualizado_em: now() }, { merge: true });
    });
  }

  async function importarPacote(id, dados, statusCsv, alteracoes) {
    const ref = col.pacotes().doc(normalizeId(id));
    return db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      const existente = snap.exists ? snap.data() : null;
      if (existente && existente.bipado_fisicamente === true) {
        const atual = String(existente.motivo_sistematico || '').trim();
        const motivo = String(dados.motivo_sistematico || '').trim();
        if ((atual && atual.toUpperCase() !== 'PENDENTE') || !motivo || motivo.toUpperCase() === 'PENDENTE') return 'ignorado';
        transaction.update(ref, { motivo_sistematico: motivo });
        transaction.set(col.historico().doc(), { tipo: 'motivo_preenchido_importacao', id_pacote: normalizeId(id), status_anterior: existente.status || null, status_novo: existente.status || null, operador: dados.operador_importacao || null, operador_nome: dados.operador_importacao_nome || null, data_hora: now(), detalhes: { motivo_sistematico: motivo } });
        return 'motivo_preenchido';
      }
      const grupos = await Promise.all((alteracoes.devolucoesAbertas || []).map(grupoId => transaction.get(col.devolucoes().doc(grupoId))));
      const reservaLegada = grupos.some(grupo => grupo.exists && grupo.data().status === 'aberta' && grupo.data().tipo !== 'ambulancia' && (grupo.data().pacotes || []).some(pacoteId => normalizeId(pacoteId) === normalizeId(id)));
      const reservado = !!(existente && (existente.reserva_ativa || reservaLegada));
      const dadosImportacao = { ...dados, atualizado_em: now(), importado_em: now() };
      delete dadosImportacao.endereco;
      if (existente) {
        if (reservado) { delete dadosImportacao.status; delete dadosImportacao.reserva_ativa; }
        if (existente.motorista) delete dadosImportacao.motorista;
        ['rota', 'motivo_sistematico', 'motorista', 'cidade'].forEach(campo => {
          if (!dadosImportacao[campo]) delete dadosImportacao[campo];
        });
      }
      if (!existente) {
        dadosImportacao.status = statusCsv === 'PENDENTE' ? STATUS.EM_ROTA : STATUS.COM_DRIVER;
        dadosImportacao.bipado_fisicamente = false;
        dadosImportacao.criado_em = now();
      } else {
        if (!reservado && statusCsv === 'PENDENTE') dadosImportacao.status = STATUS.EM_ROTA;
        else if (!reservado && statusCsv === 'INSUCESSO') dadosImportacao.status = STATUS.COM_DRIVER;
      }
      const eventoRef = col.historico().doc();
      const detalhes = { dados_importados: Object.fromEntries(Object.entries(dadosImportacao).filter(([chave]) => !['atualizado_em', 'importado_em', 'criado_em'].includes(chave))) };
      transaction.set(ref, dadosImportacao, { merge: true });
      transaction.set(eventoRef, {
        tipo: 'importacao_sistematica', id_pacote: normalizeId(id),
        status_anterior: existente ? existente.status || null : null,
        status_novo: dadosImportacao.status || (existente && existente.status) || null,
        operador: dados.operador_importacao || null, operador_nome: dados.operador_importacao_nome || null,
        data_hora: now(), detalhes
      });
      return !existente ? 'criado' : reservado ? 'atualizado_reservado' : 'atualizado';
    });
  }

  async function deletePacote(id) {
    await verificarDevolucaoLegada([id]);
    const ref = col.pacotes().doc(normalizeId(id));
    await db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      if (snap.exists) verificarReserva(snap.data());
      transaction.delete(ref);
      transaction.delete(col.indice().doc(normalizeId(id)));
    });
  }

  async function deletePacotesByIds(ids) {
    ids = (ids || []).map(normalizeId).filter(Boolean);
    await verificarDevolucaoLegada(ids);
    let apagados = 0;
    for (let i = 0; i < ids.length; i += 160) {
      const chunk = ids.slice(i, i + 160);
      const operador = window.Auth && Auth.current() ? Auth.current() : null;
      const refs = chunk.map(id => col.pacotes().doc(id));
      const eventos = chunk.map(() => col.historico().doc());
      await db.runTransaction(async transaction => {
        const snaps = await Promise.all(refs.map(ref => transaction.get(ref)));
        snaps.forEach(snap => { if (snap.exists) verificarReserva(snap.data()); });
        chunk.forEach((id, indice) => {
          transaction.delete(refs[indice]);
          transaction.delete(col.indice().doc(id));
          transaction.set(eventos[indice], { tipo: 'exclusao', id_pacote: id, status_anterior: null, status_novo: null, operador: operador ? operador.uid : null, operador_nome: operador ? operador.nome : null, data_hora: now(), detalhes: { alvo: 'pacote' } });
        });
      });
      apagados += chunk.length;
    }
    return apagados;
  }

  // Apaga documentos em lotes; Ambulâncias marcadas são mantidas para não-supervisores.
  async function clearCollection(name, detalhado = false) {
    const ref = col[name] ? col[name]() : db.collection(name);
    let apagados = 0, mantidos = 0, ultimo = null;
    while (true) {
      let consulta = ref.orderBy(firebase.firestore.FieldPath.documentId());
      if (ultimo) consulta = consulta.startAfter(ultimo);
      const snap = await consulta.limit(450).get();
      if (snap.empty) break;
      const excluiveis = snap.docs.filter(d => {
        const dados = d.data();
        if (name === 'devolucoes' && ambulanciaExclusaoRestrita(dados) && !(window.Auth && Auth.isSupervisor && Auth.isSupervisor())) {
          mantidos++;
          return false;
        }
        return true;
      });
      if (excluiveis.length) {
        const batch = db.batch();
        excluiveis.forEach(d => batch.delete(d.ref));
        await batch.commit();
        apagados += excluiveis.length;
      }
      ultimo = snap.docs[snap.docs.length - 1];
      if (snap.size < 450) break;
    }
    return detalhado ? { apagados, mantidos } : apagados;
  }

  function protegerOcorrenciaFaltante() {
    let inicial;
    return dados => {
      const tempo = dados && dados.pacote_faltante_em;
      const atual = dados && dados.pacote_faltante === true
        ? JSON.stringify([dados.pacote_faltante_ambulancia_id || null, tempo ? [tempo.seconds, tempo.nanoseconds] : null])
        : null;
      if (inicial === undefined) inicial = atual;
      else if (atual !== null && atual !== inicial) throw new Error('Uma nova ocorrência de falta foi registrada; atualize o pacote e tente novamente.');
    };
  }

  // Atualiza status + registra histórico (transição auditada — RN-13)
  async function setStatus(pacote, novoStatus, { operador, tipo = 'atualizacao_lote', detalhes = {}, extra = {} }) {
    await verificarDevolucaoLegada([pacote.id], tipo === 'devolucao' ? detalhes.devolucao_id : null);
    const ref = col.pacotes().doc(normalizeId(pacote.id));
    const operadorNome = window.Auth && Auth.current() ? Auth.current().nome : null;
    const eventoRef = col.historico().doc();
    const protegerFaltante = protegerOcorrenciaFaltante();
    await db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new Error('Pacote não encontrado: ' + pacote.id);
      if (novoStatus === STATUS.ENTREGUE) protegerFaltante(snap.data());
      if (tipo === 'devolucao') {
        const grupo = await transaction.get(col.devolucoes().doc(detalhes.devolucao_id));
        if (!grupo.exists || grupo.data().tipo === 'ambulancia' || grupo.data().status !== 'aberta' || !(grupo.data().pacotes || []).map(normalizeId).includes(normalizeId(pacote.id))) throw new Error('Devolução ou composição alterada; atualize a conferência.');
      }
      verificarReserva(snap.data(), tipo === 'devolucao' ? 'devolucao' : null, detalhes.devolucao_id);
      if (tipo === 'devolucao' && snap.data().devolucao_id && snap.data().devolucao_id !== detalhes.devolucao_id) throw new Error('Pacote associado a outra devolução.');
      if (tipo === 'devolucao' && snap.data().devolucao_id === detalhes.devolucao_id && !snap.data().reserva_ativa && snap.data().status !== STATUS.AGUARDANDO_DEV) {
        if (snap.data().status === novoStatus) return;
        throw new Error('Pacote já conferido com outro resultado; atualize a conferência.');
      }
      if (tipo === 'devolucao' && snap.data().reserva_ativa && novoStatus !== STATUS.AGUARDANDO_DEV && snap.data().status !== STATUS.AGUARDANDO_DEV) throw new Error('Status do pacote reservado foi alterado; conferência interrompida.');
      if (tipo === 'devolucao' && snap.data().reserva_ativa && novoStatus !== STATUS.AGUARDANDO_DEV) extra.reserva_ativa = null;
      const faltanteAnterior = novoStatus === STATUS.ENTREGUE && snap.data().pacote_faltante === true ? snap.data() : null;
      const recuperacao = faltanteAnterior ? { recuperacao_faltante: true, faltante_ambulancia_id: faltanteAnterior.pacote_faltante_ambulancia_id || null, faltante_em: faltanteAnterior.pacote_faltante_em || null } : {};
      transaction.set(ref, { status: novoStatus, ...extra, ...(faltanteAnterior ? { pacote_faltante: false } : {}), atualizado_em: now() }, { merge: true });
      transaction.set(eventoRef, {
        tipo, id_pacote: pacote.id, status_anterior: snap.data().status || null,
        status_novo: novoStatus, operador: operador || null, operador_nome: operadorNome,
        data_hora: now(), detalhes: { ...detalhes, ...recuperacao }
      });
    });
  }

  function idComprovanteLote(sessao, id) {
    const chaveSessao = encodeURIComponent(String(sessao));
    return `lote_${chaveSessao.length}_${chaveSessao}_${encodeURIComponent(normalizeId(id))}`;
  }

  async function abrirLote(sessao, operador) {
    const ref = db.collection('lotes').doc(sessao);
    return db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      if (snap.exists) {
        if (snap.data().status === 'encerrado' && snap.data().operador === operador.uid) throw Object.assign(new Error('O lote já foi encerrado.'), { code: 'lote-encerrado' });
        if (snap.data().status !== 'aberto' || snap.data().operador !== operador.uid) throw new Error('O lote está indisponível ou pertence a outro operador.');
        return;
      }
      transaction.set(ref, { status: 'aberto', operador: operador.uid });
    });
  }

  async function getEstadoLote(sessao) {
    const snap = await db.collection('lotes').doc(sessao).get({ source: 'server' });
    return snap.exists ? snap.data() : null;
  }

  async function encerrarLote(sessao, operador) {
    const ref = db.collection('lotes').doc(sessao);
    return db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      if (!snap.exists || snap.data().operador !== operador.uid) throw new Error('Lote não encontrado ou pertencente a outro operador.');
      if (snap.data().status === 'encerrado') return;
      transaction.update(ref, { status: 'encerrado' });
    });
  }

  async function registrarFisico(id, extra, operador, statusInformado, comprovante = {}) {
    const motivoInformado = comprovante.sessao_id && comprovante.leitura_id ? extra.motivo_sistematico : null;
    if (motivoInformado && motivoInformado !== 'PENDENTE' && !U.MOTIVOS.includes(motivoInformado)) throw new Error('Selecione um motivo sistemático válido.');
    const motivoManual = motivoInformado && motivoInformado !== 'PENDENTE' ? motivoInformado : null;
    if (!U.TRANSPORTADORAS.includes(extra.transportadora)) throw new Error('Selecione a transportadora.');
    extra = { ...extra, motorista: await motoristaCadastrado(extra.motorista) };
    const idDeterministico = comprovante.sessao_id ? idComprovanteLote(comprovante.sessao_id, id) : comprovante.id;
    const resultadoSalvo = dados => {
      if (dados.id_pacote !== normalizeId(id) || (comprovante.sessao_id ? dados.sessao_id !== comprovante.sessao_id : dados.operador !== (operador ? operador.uid : null))) throw new Error('Identificador de comprovante já utilizado.');
      return { cidade: dados.cidade || null, tentativa_numero: dados.tentativa_numero ?? null, precisa_devolucao: dados.precisa_devolucao === true, status: dados.status_novo || STATUS.NO_PISO, status_anterior: dados.status_anterior || null, motivo_sistematico: dados.estado_posterior?.motivo_sistematico ?? null, repetido: !!comprovante.leitura_id && dados.leitura_id !== comprovante.leitura_id, desfazivel: Object.prototype.hasOwnProperty.call(dados, 'estado_anterior') && typeof dados.evento_registro_id === 'string' };
    };
    if (comprovante.id && comprovante.id !== idDeterministico) {
      const legado = await col.comprovantes().doc(comprovante.id).get();
      if (legado.exists) return resultadoSalvo(legado.data());
    }
    try { await verificarDevolucaoLegada([id]); }
    catch (erro) {
      if (!idDeterministico) throw erro;
      const salvo = await col.comprovantes().doc(idDeterministico).get();
      if (!salvo.exists) throw erro;
      return resultadoSalvo(salvo.data());
    }
    const ref = col.pacotes().doc(normalizeId(id));
    const eventoRef = comprovante.sessao_id && comprovante.leitura_id ? col.historico().doc('registro_' + comprovante.leitura_id) : col.historico().doc();
    const comprovanteRef = idDeterministico ? col.comprovantes().doc(idDeterministico) : col.comprovantes().doc();
    const controleRef = comprovante.sessao_id && comprovante.leitura_id ? db.collection('controle_leitura').doc(normalizeId(id)) : null;
    const protegerFaltante = protegerOcorrenciaFaltante();
    return db.runTransaction(async transaction => {
      const anterior = await transaction.get(comprovanteRef);
      const desfeito = comprovante.leitura_id ? await transaction.get(col.historico().doc('desfeito_' + comprovante.leitura_id)) : null;
      if (desfeito && desfeito.exists) throw Object.assign(new Error('Esta leitura já foi desfeita; bipe novamente.'), { code: 'leitura-desfeita' });
      if (anterior.exists) {
        return resultadoSalvo(anterior.data());
      }
      const lote = comprovante.sessao_id && comprovante.leitura_id ? await transaction.get(db.collection('lotes').doc(comprovante.sessao_id)) : null;
      if (lote && lote.exists && lote.data().status === 'encerrado' && lote.data().operador === operador.uid) throw Object.assign(new Error('O lote está encerrado.'), { code: 'lote-encerrado' });
      if (lote && (!lote.exists || lote.data().status !== 'aberto' || lote.data().operador !== operador.uid)) throw new Error('O lote está indisponível ou pertence a outro operador.');
      const snap = await transaction.get(ref);
      const controle = controleRef ? await transaction.get(controleRef) : null;
      protegerFaltante(snap.exists ? snap.data() : null);
      if (snap.exists) verificarReserva(snap.data());
      const statusExistente = snap.exists && snap.data().status;
      if (U.FINALIZADOS.includes(statusExistente) && comprovante.reabrir_status !== statusExistente) throw Object.assign(new Error('Confirme a reabertura do pacote finalizado.'), { code: 'reabertura-necessaria', status: statusExistente });
      const statusAnterior = statusExistente || statusInformado;
      if (!statusExistente && (!statusInformado || !Object.values(STATUS).includes(statusInformado) || statusInformado === STATUS.NO_PISO)) throw new Error('Informe um status anterior válido antes de registrar.');
      const dados = { ...extra, atualizado_em: now() };
      delete dados.motivo_real;
      delete dados.tentativa_reversao;
      if (motivoManual) dados.motivo_sistematico = motivoManual;
      else if (!snap.exists) dados.motivo_sistematico = 'PENDENTE';
      else delete dados.motivo_sistematico;
      const faltanteAnterior = snap.exists && snap.data().pacote_faltante === true ? snap.data() : null;
      if (faltanteAnterior) dados.pacote_faltante = false;
      if (snap.exists) delete dados.data_rota;
      const cidadeInformada = typeof dados.cidade === 'string' ? dados.cidade.trim() : '';
      const cidadeRegistrada = cidadeInformada || (snap.exists && snap.data().cidade) || null;
      if (cidadeInformada) dados.cidade = cidadeInformada;
      else delete dados.cidade;
      const tentativas = snap.exists ? U.tentativasRealizadas(snap.data()) : 1;
      const precisaDevolucao = tentativas >= 3;
      if (precisaDevolucao) { dados.status = STATUS.PARA_DEVOLUCAO; dados.precisa_devolucao = true; dados.precisa_devolucao_em = now(); }
      else if (tentativas === 2) dados.status = STATUS.PARA_3TENT;
      if (!snap.exists) dados.criado_em = now();
      else delete dados.criado_em;
      const desfazivel = !!(comprovante.sessao_id && comprovante.leitura_id);
      if (desfazivel) dados.ultima_leitura_lote = comprovanteRef.id;
      const estadoAnterior = snap.exists ? snap.data() : null;
      const estadoPosterior = { ...(estadoAnterior || {}), ...dados };
      if (desfazivel) transaction.set(controleRef, { leitura_id: comprovante.leitura_id, comprovante_id: comprovanteRef.id, revisao: controle.exists ? controle.data().revisao + 1 : 1 });
      transaction.set(ref, dados, { merge: true });
      transaction.set(eventoRef, {
        tipo: 'registro_fisico', id_pacote: normalizeId(id),
        status_anterior: statusAnterior,
        status_novo: dados.status || null, operador: operador ? operador.uid : null,
        operador_nome: operador ? operador.nome : null, data_hora: now(),
        detalhes: { ...(desfazivel ? { comprovante_id: comprovanteRef.id, sessao_id: comprovante.sessao_id, leitura_id: comprovante.leitura_id } : {}), motivo_sistematico: dados.motivo_sistematico || (snap.exists && snap.data().motivo_sistematico) || 'PENDENTE', motorista: dados.motorista, cidade: cidadeRegistrada, tentativa_numero: snap.exists ? (snap.data().tentativa_numero ?? null) : null, ...(snap.exists && (snap.data().transportadora || null) !== dados.transportadora ? { transportadora_anterior: snap.data().transportadora || null, transportadora_nova: dados.transportadora } : {}), ...(precisaDevolucao ? { precisa_devolucao: true, precisa_devolucao_em: dados.precisa_devolucao_em } : {}), ...(faltanteAnterior ? { recuperacao_faltante: true, faltante_ambulancia_id: faltanteAnterior.pacote_faltante_ambulancia_id || null, faltante_em: faltanteAnterior.pacote_faltante_em || null } : {}) }
      });
      transaction.set(comprovanteRef, {
        tipo: 'insucesso_registro', sessao_id: comprovante.sessao_id || comprovanteRef.id, leitura_id: comprovante.leitura_id || null,
        id_pacote: normalizeId(id), pacotes: [normalizeId(id)], motorista: dados.motorista || '', motorista_chave: normalizarMotorista(dados.motorista),
        operador: operador ? operador.uid : null, operador_nome: operador ? operador.nome : null,
        emitido_em: now(), cidade: cidadeRegistrada, transportadora: dados.transportadora,
        tentativa_numero: snap.exists ? (snap.data().tentativa_numero ?? null) : null,
        precisa_devolucao: !!precisaDevolucao, status_novo: dados.status || null, status_anterior: statusAnterior,
        ...(desfazivel ? { estado_anterior: estadoAnterior, estado_posterior: estadoPosterior, evento_registro_id: eventoRef.id } : {})
      });
      return { cidade: cidadeRegistrada, tentativa_numero: snap.exists ? (snap.data().tentativa_numero ?? null) : null, precisa_devolucao: !!precisaDevolucao, status: dados.status || null, status_anterior: statusAnterior, motivo_sistematico: estadoPosterior.motivo_sistematico ?? null, desfazivel };
    }).catch(async erro => {
      if (erro.code !== 'permission-denied' || !comprovante.sessao_id || !comprovante.leitura_id) throw erro;
      const salvo = await comprovanteRef.get({ source: 'server' });
      const desfeito = await col.historico().doc('desfeito_' + comprovante.leitura_id).get({ source: 'server' });
      if (desfeito.exists) throw Object.assign(new Error('Esta leitura já foi desfeita; bipe novamente.'), { code: 'leitura-desfeita' });
      if (salvo.exists) return resultadoSalvo(salvo.data());
      const lote = await db.collection('lotes').doc(comprovante.sessao_id).get({ source: 'server' });
      if (lote.exists && lote.data().operador === operador.uid && lote.data().status === 'encerrado') throw Object.assign(new Error('O lote está encerrado.'), { code: 'lote-encerrado' });
      throw erro;
    });
  }

  function mesmosDados(primeiro, segundo) {
    if (primeiro === segundo) return true;
    if (!primeiro || !segundo || typeof primeiro !== 'object' || typeof segundo !== 'object') return false;
    if (typeof primeiro.isEqual === 'function') return primeiro.isEqual(segundo);
    if (primeiro instanceof Date || segundo instanceof Date) return primeiro instanceof Date && segundo instanceof Date && primeiro.getTime() === segundo.getTime();
    if (Array.isArray(primeiro) !== Array.isArray(segundo)) return false;
    const chaves = Object.keys(primeiro), outras = Object.keys(segundo);
    return chaves.length === outras.length && chaves.every(chave => Object.prototype.hasOwnProperty.call(segundo, chave) && mesmosDados(primeiro[chave], segundo[chave]));
  }

  async function desfazerLeitura(id, sessao, leitura, operador) {
    id = normalizeId(id);
    if (!id || !sessao || !leitura) throw new Error('Identificação da leitura ausente.');
    const reciboRef = col.comprovantes().doc(idComprovanteLote(sessao, id));
    const pacoteRef = col.pacotes().doc(id);
    const eventoRef = col.historico().doc('desfeito_' + leitura);
    const controleRef = db.collection('controle_leitura').doc(id);
    const indiceRef = col.indice().doc(id);
    return db.runTransaction(async transaction => {
      const recibo = await transaction.get(reciboRef);
      const pacote = await transaction.get(pacoteRef);
      const evento = await transaction.get(eventoRef);
      const controle = await transaction.get(controleRef);
      const lote = await transaction.get(db.collection('lotes').doc(sessao));
      const indice = await transaction.get(indiceRef);
      const entradas = indice.exists ? indice.data().grupos || [] : [];
      if (entradas.length > 1) throw new Error('Índice do pacote precisa ser reconciliado; não é possível desfazer.');
      const grupo = entradas.length ? await transaction.get(col.devolucoes().doc(entradas[0])) : null;
      if (!lote.exists || lote.data().status !== 'aberto' || lote.data().operador !== operador.uid) throw new Error('O lote está encerrado ou indisponível.');
      if (pacote.exists) verificarReserva(pacote.data());
      if (grupo && grupo.exists && (grupo.data().tipo === 'ambulancia' ? grupo.data().status !== 'expedida' : grupo.data().status === 'aberta')) throw new Error('Pacote associado a uma Ambulância ou devolução aberta.');
      if (evento.exists) return;
      if (!recibo.exists || recibo.data().leitura_id !== leitura || !Object.prototype.hasOwnProperty.call(recibo.data(), 'estado_anterior') || typeof recibo.data().evento_registro_id !== 'string') throw new Error('Desfazer indisponível para esta leitura.');
      const dados = recibo.data();
      if (!controle.exists || controle.data().leitura_id !== leitura || controle.data().comprovante_id !== reciboRef.id || !pacote.exists || !mesmosDados(pacote.data(), dados.estado_posterior)) throw new Error('O pacote foi alterado após a leitura. Não é possível desfazer.');
      transaction.set(controleRef, { leitura_id: null, comprovante_id: null, revisao: controle.data().revisao + 1 });
      if (dados.estado_anterior === null) {
        transaction.delete(pacoteRef);
        if (indice.exists) transaction.delete(indiceRef);
      } else transaction.set(pacoteRef, dados.estado_anterior);
      transaction.delete(reciboRef);
      transaction.set(eventoRef, { tipo: 'leitura_desfeita', id_pacote: id, status_anterior: pacote.data().status || null, status_novo: dados.estado_anterior && dados.estado_anterior.status || null, operador: operador ? operador.uid : null, operador_nome: operador ? operador.nome : null, data_hora: now(), detalhes: { sessao_id: sessao, leitura_id: leitura, comprovante_id: reciboRef.id, evento_registro_id: dados.evento_registro_id } });
    }).catch(async erro => {
      if (erro && erro.code === 'permission-denied') {
        const lote = await db.collection('lotes').doc(sessao).get({ source: 'server' });
        if (lote.exists && lote.data().status === 'encerrado') throw new Error('O lote foi encerrado. Não é possível desfazer.');
      }
      throw erro;
    });
  }

  async function registrarTentativa(id, dados, operador) {
    const motorista = await motoristaCadastrado(dados.motorista);
    const dataRota = String(dados.data_rota || '').trim();
    const transportadora = dados.transportadora;
    if (!motorista || !/^\d{4}-\d{2}-\d{2}$/.test(dataRota) || !U.TRANSPORTADORAS.includes(transportadora)) throw new Error('Informe motorista, data da rota e transportadora válidos.');
    const rota = String(dados.rota || '').trim();
    const observacao = String(dados.observacao || '').trim();
    const sessao = dados.sessao_id || null;
    const leitura = dados.leitura_id || null;
    const ref = col.pacotes().doc(normalizeId(id));
    const legadoRef = sessao ? col.historico().doc('tentativa_' + idComprovanteLote(sessao, id)) : null;
    const reversivel = !!(sessao && leitura);
    const eventoRef = reversivel ? col.historico().doc('saida_' + leitura) : legadoRef || col.historico().doc();
    const provaRef = reversivel ? db.collection('comprovantes_saida').doc(leitura) : null;
    const controleRef = reversivel ? db.collection('controle_saida').doc(sessao).collection('pacotes').doc(normalizeId(id)) : null;
    const resultadoSalvo = evento => {
      if (evento.id_pacote !== normalizeId(id) || evento.operador !== operador.uid || evento.detalhes.sessao_id !== sessao) throw new Error('Identificador de saída já utilizado.');
      return { id: normalizeId(id), status: evento.status_novo, tentativa_numero: evento.detalhes.tentativa_numero, repetido: evento.detalhes.leitura_id !== leitura, desfazivel: false };
    };
    const resultadoProva = prova => {
      if (prova.id_pacote !== normalizeId(id) || prova.sessao_id !== sessao || prova.operador !== operador.uid) throw new Error('Identificador de saída já utilizado.');
      return { id: prova.id_pacote, status: prova.estado_posterior.status, tentativa_numero: prova.estado_posterior.tentativa_numero, repetido: prova.leitura_id !== leitura, desfeito: prova.status === 'desfeita', desfazivel: prova.status === 'ativa' };
    };
    try { await verificarDevolucaoLegada([id]); }
    catch (erro) {
      if (!sessao) throw erro;
      if (provaRef) {
        const prova = await provaRef.get({ source: 'server' });
        if (prova.exists) return resultadoProva(prova.data());
        const controle = await controleRef.get({ source: 'server' });
        if (controle.exists && controle.data().status === 'ativa') {
          const ativa = await db.collection('comprovantes_saida').doc(controle.data().leitura_id).get({ source: 'server' });
          if (ativa.exists) return resultadoProva(ativa.data());
        }
      }
      const anterior = await (legadoRef || eventoRef).get({ source: 'server' });
      if (!anterior.exists) throw erro;
      return resultadoSalvo(anterior.data());
    }
    return db.runTransaction(async transaction => {
      if (reversivel) {
        const salvo = await transaction.get(provaRef);
        if (salvo.exists) return resultadoProva(salvo.data());
        const controle = await transaction.get(controleRef);
        if (controle.exists && controle.data().status === 'ativa') {
          const ativa = await transaction.get(db.collection('comprovantes_saida').doc(controle.data().leitura_id));
          if (!ativa.exists) throw new Error('Comprovante da saída indisponível.');
          return resultadoProva(ativa.data());
        }
        const legado = await transaction.get(legadoRef);
        if (legado.exists) return resultadoSalvo(legado.data());
      } else if (sessao) {
        const evento = await transaction.get(eventoRef);
        if (evento.exists) return resultadoSalvo(evento.data());
      }
      if (sessao) {
        const lote = await transaction.get(db.collection('lotes').doc(sessao));
        if (!lote.exists || lote.data().status !== 'aberto' || lote.data().operador !== operador.uid) throw Object.assign(new Error('A saída está encerrada ou indisponível.'), { code: 'saida-encerrada' });
      }
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new Error('Pacote não encontrado.');
      const atual = snap.data();
      verificarReserva(atual);
      const numeroAtual = U.tentativasRealizadas(atual);
      if (numeroAtual >= 3) throw new Error('Limite de 3 tentativas atingido — enviar para devolução');
      if (![STATUS.NO_PISO, STATUS.PARA_3TENT].includes(atual.status)) throw new Error('Somente pacotes No Piso ou Para 3ª tentativa podem sair para nova tentativa.');
      const numero = numeroAtual + 1;
      if (dados.tentativa_numero != null && Number(dados.tentativa_numero) !== numero) throw new Error('A tentativa do pacote mudou. Bipe novamente antes de confirmar.');
      const prefixo = numero === 2 ? 'segunda_tentativa' : 'terceira_tentativa';
      const dataHora = now();
      const alteracoes = { status: numero === 2 ? STATUS.MOTORISTA_2TENT : STATUS.MOTORISTA_3TENT, motorista, data_rota: dataRota, transportadora, tentativa_numero: numero, ultima_tentativa_em: dataHora, ultima_tentativa_operador: operador ? operador.uid : null, ultima_tentativa_operador_nome: operador ? operador.nome : null, [prefixo + '_em']: dataHora, [prefixo + '_operador']: operador ? operador.uid : null, [prefixo + '_operador_nome']: operador ? operador.nome : null, bipado_fisicamente: true, atualizado_em: now() };
      if (rota) alteracoes.rota = rota;
      if (reversivel) {
        alteracoes.ultima_saida_lote = leitura;
        transaction.set(provaRef, { sessao_id: sessao, leitura_id: leitura, id_pacote: normalizeId(id), operador: operador.uid, status: 'ativa', evento_id: eventoRef.id, controle_id: controleRef.id, estado_anterior: atual, estado_posterior: { ...atual, ...alteracoes } });
        transaction.set(controleRef, { sessao_id: sessao, id_pacote: normalizeId(id), leitura_id: leitura, status: 'ativa' });
      }
      transaction.set(ref, alteracoes, { merge: true });
      transaction.set(eventoRef, { tipo: 'tentativa_entrega', id_pacote: normalizeId(id), status_anterior: atual.status, status_novo: alteracoes.status, operador: operador ? operador.uid : null, operador_nome: operador ? operador.nome : null, data_hora: dataHora, detalhes: { tentativa_numero: numero, motorista, data_rota: dataRota, transportadora, rota: rota || null, observacao: observacao || null, ...(sessao ? { sessao_id: sessao, leitura_id: leitura } : {}), ...(reversivel ? { comprovante_saida_id: leitura } : {}) } });
      return { id: normalizeId(id), ...atual, ...alteracoes, desfazivel: reversivel };
    }).catch(async erro => {
      if (!reversivel || erro.code !== 'permission-denied') throw erro;
      const salvo = await provaRef.get({ source: 'server' });
      if (salvo.exists) return resultadoProva(salvo.data());
      const controle = await controleRef.get({ source: 'server' });
      if (controle.exists && controle.data().status === 'ativa') {
        const ativa = await db.collection('comprovantes_saida').doc(controle.data().leitura_id).get({ source: 'server' });
        if (ativa.exists) return resultadoProva(ativa.data());
      }
      const lote = await db.collection('lotes').doc(sessao).get({ source: 'server' });
      if (lote.exists && lote.data().status === 'encerrado' && lote.data().operador === operador.uid) throw Object.assign(new Error('A saída está encerrada ou indisponível.'), { code: 'saida-encerrada' });
      throw erro;
    });
  }

  async function desfazerTentativa(id, sessao, leitura, operador) {
    id = normalizeId(id);
    if (!id || !sessao || !leitura || !operador || !operador.uid) throw new Error('Identificação da saída ausente.');
    const provaRef = db.collection('comprovantes_saida').doc(leitura);
    const controleRef = db.collection('controle_saida').doc(sessao).collection('pacotes').doc(id);
    const pacoteRef = col.pacotes().doc(id);
    const eventoRef = col.historico().doc('saida_desfeita_' + leitura);
    return db.runTransaction(async transaction => {
      const prova = await transaction.get(provaRef);
      if (!prova.exists) throw new Error('Desfazer indisponível para saída antiga.');
      const dados = prova.data();
      if (dados.id_pacote !== id || dados.sessao_id !== sessao || dados.operador !== operador.uid || dados.controle_id !== controleRef.id) throw new Error('Comprovante não corresponde à saída.');
      if (dados.status === 'desfeita') return { desfeita: true, repetida: true };
      const lote = await transaction.get(db.collection('lotes').doc(sessao));
      const pacote = await transaction.get(pacoteRef);
      const controle = await transaction.get(controleRef);
      const indice = await transaction.get(col.indice().doc(id));
      const entradas = indice.exists ? indice.data().grupos || [] : [];
      if (entradas.length > 1) throw new Error('Índice do pacote precisa ser reconciliado.');
      const grupo = entradas.length ? await transaction.get(col.devolucoes().doc(entradas[0])) : null;
      if (!lote.exists || lote.data().status !== 'aberto' || lote.data().operador !== operador.uid) throw new Error('A saída está encerrada ou indisponível.');
      if (!pacote.exists || !mesmosDados(pacote.data(), dados.estado_posterior)) throw new Error('O pacote foi alterado após a saída. Não é possível desfazer.');
      verificarReserva(pacote.data());
      if (grupo && grupo.exists && (grupo.data().tipo === 'ambulancia' ? grupo.data().status !== 'expedida' : grupo.data().status === 'aberta')) throw new Error('Pacote associado a uma Ambulância ou devolução aberta.');
      if (!controle.exists || controle.data().status !== 'ativa' || controle.data().leitura_id !== leitura) throw new Error('A saída não está mais ativa.');
      transaction.set(pacoteRef, dados.estado_anterior);
      transaction.update(provaRef, { status: 'desfeita', desfeita_em: now() });
      transaction.update(controleRef, { status: 'desfeita' });
      transaction.set(eventoRef, { tipo: 'tentativa_desfeita', id_pacote: id, status_anterior: dados.estado_posterior.status, status_novo: dados.estado_anterior.status, operador: operador.uid, operador_nome: operador.nome || null, data_hora: now(), detalhes: { sessao_id: sessao, leitura_id: leitura, comprovante_saida_id: leitura, evento_original_id: dados.evento_id } });
      return { desfeita: true, repetida: false };
    }).catch(async erro => {
      if (erro.code !== 'permission-denied') throw erro;
      const salvo = await provaRef.get({ source: 'server' });
      if (salvo.exists && salvo.data().status === 'desfeita' && salvo.data().id_pacote === id && salvo.data().sessao_id === sessao && salvo.data().operador === operador.uid && salvo.data().leitura_id === leitura) return { desfeita: true, repetida: true };
      throw erro;
    });
  }

  // ---------- HISTÓRICO ----------
  async function addHistorico(ev) {
    const doc = {
      tipo: ev.tipo,
      id_pacote: ev.id_pacote || null,
      status_anterior: ev.status_anterior || null,
      status_novo: ev.status_novo || null,
      operador: ev.operador || null,
      operador_nome: ev.operador_nome || (window.Auth && Auth.current() ? Auth.current().nome : null),
      data_hora: now(),
      detalhes: ev.detalhes || {}
    };
    await col.historico().add(doc);
  }

  async function operadoresRegistroFisico(ids) {
    const unicos = [...new Set(ids.map(normalizeId).filter(Boolean))];
    const blocos = [];
    for (let i = 0; i < unicos.length; i += 10) blocos.push(unicos.slice(i, i + 10));
    const porBloco = await emParalelo(blocos, async bloco => {
      const snap = await col.historico().where('id_pacote', 'in', bloco).get();
      const encontrados = [];
      snap.forEach(doc => { const ev = doc.data(); if (ev.tipo === 'registro_fisico') encontrados.push(ev); });
      return encontrados;
    });
    const eventos = porBloco.flat();
    const result = Object.create(null);
    eventos.forEach(ev => {
      const data = ev.data_hora && ev.data_hora.toDate ? ev.data_hora.toDate().getTime() : 0;
      if (!result[ev.id_pacote] || data > result[ev.id_pacote].data) result[ev.id_pacote] = { nome: ev.operador_nome || '', uid: ev.operador || '', data };
    });
    return result;
  }

  async function historicoPacote(id) {
    id = normalizeId(id);
    if (!id) return [];
    const consultas = [
      ['id_pacote', '=='], ['pacotes', 'array-contains'], ['ids_pacotes', 'array-contains'],
      ['detalhes.pacotes', 'array-contains'], ['detalhes.ids', 'array-contains'], ['detalhes.ids_pacotes', 'array-contains']
    ];
    const snaps = await Promise.all(consultas.map(([campo, operador]) => col.historico().where(campo, operador, id).get()));
    const eventos = new Map();
    snaps.forEach(snap => snap.forEach(doc => eventos.set(doc.id, { id: doc.id, ...doc.data() })));
    const instante = ev => {
      if (!ev.data_hora) return 0;
      const data = typeof ev.data_hora.toDate === 'function' ? ev.data_hora.toDate() : new Date(ev.data_hora);
      return Number.isNaN(data.getTime()) ? 0 : data.getTime();
    };
    return [...eventos.values()].sort((a, b) => instante(b) - instante(a) || String(a.id).localeCompare(String(b.id)));
  }

  async function listHistorico({ tipo, desde, ate, limite = 500 } = {}) {
    let q = col.historico().orderBy('data_hora', 'desc').limit(limite);
    if (tipo) q = col.historico().where('tipo', Array.isArray(tipo) ? 'in' : '==', tipo).orderBy('data_hora', 'desc').limit(limite);
    const snap = await q.get();
    let rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    if (desde || ate) {
      const dDesde = desde ? new Date(desde + 'T00:00:00') : null;
      const dAte = ate ? new Date(ate + 'T23:59:59') : null;
      rows = rows.filter(r => {
        const dh = r.data_hora && r.data_hora.toDate ? r.data_hora.toDate() : null;
        if (!dh) return true;
        if (dDesde && dh < dDesde) return false;
        if (dAte && dh > dAte) return false;
        return true;
      });
    }
    return rows;
  }

  async function deleteHistorico(id) {
    await col.historico().doc(id).delete();
  }

  // Apaga históricos em lote por lista de ids (chunks de 450 — limite de batch é 500).
  async function deleteHistoricoByIds(ids) {
    ids = (ids || []).map(normalizeId).filter(Boolean);
    let apagados = 0;
    for (let i = 0; i < ids.length; i += 450) {
      const chunk = ids.slice(i, i + 450);
      const batch = db.batch();
      chunk.forEach(id => batch.delete(col.historico().doc(id)));
      await batch.commit();
      apagados += chunk.length;
    }
    return apagados;
  }

  // ---------- DEVOLUÇÕES ----------
  // A composição de uma devolução só é gravada em lotes de até TAM_LOTE pacotes. Cada lote é uma
  // transação que atualiza juntos: o grupo (pacotes, revisao, ultimo_lote, tipo_alteracao), o índice de cada
  // pacote do lote, os pacotes, o histórico e o contador controle_indice/estado. As regras do Firestore
  // recusam qualquer gravação de composição que não traga esse conjunto coerente.
  const nomesCache = new Map();
  function diaSaoPaulo() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  function rotuloDevolucao(seq, dia) { const [a, m, d] = dia.split('-'); return (seq > 1 ? 'DEV' + seq : 'DEV') + '-' + d + '/' + m + '/' + a; }
  function nomeDevolucao(grupo) { return grupo && grupo.nome ? grupo.nome : (grupo && grupo.id) || ''; }
  function nomeDe(id) { return nomesCache.get(id) || id; }
  async function nomesDevolucoes(ids) {
    const faltam = [...new Set(ids)].filter(id => id && !nomesCache.has(id));
    if (faltam.length) (await lerPorIds(col.devolucoes, faltam)).forEach(g => { if (g.nome) nomesCache.set(g.id, g.nome); });
    return new Map(ids.filter(Boolean).map(id => [id, nomeDe(id)]));
  }

  async function createDevolucao(data) {
    const id = data.id || uid('DEV-');
    // Criações simultâneas disputam o contador do dia: o commit perdedor é negado pelas Rules; tenta de novo com o contador atualizado.
    for (let tentativa = 1; ; tentativa++) {
      try { await adicionarPacotesDevolucao(id, data.pacotes || [], data.operador_criacao, true); break; }
      catch (erro) {
        if (erro && erro.code === 'permission-denied' && !erro.codigo && tentativa < 5) { await new Promise(r => setTimeout(r, 60 * tentativa + Math.random() * 120)); continue; }
        if (erro && erro.codigo && !erro.devolucaoId) erro.devolucaoId = id;
        throw erro;
      }
    }
    return id;
  }

  function normalizarLista(ids) {
    return [...new Set((ids || []).map(normalizeId).filter(Boolean))];
  }

  async function adicionarPacotesDevolucao(id, ids, operador, criar = false) {
    ids = normalizarLista(ids);
    if (!ids.length) throw new Error('Informe ao menos um pacote.');
    const grupos = await gruposAbertosPorPacote(ids);
    for (const [pacoteId, abertos] of grupos) {
      const conflito = abertos.find(grupoId => grupoId !== id);
      if (conflito) throw new Error('Pacote ' + pacoteId + ' já pertence à devolução aberta ' + conflito + '.');
    }
    const ref = col.devolucoes().doc(id);
    const nome = window.Auth && Auth.current() ? Auth.current().nome : null;
    const lotes = dividirEmLotes(ids);
    const gravados = [];
    for (let numero = 0; numero < lotes.length; numero++) {
      const lote = lotes[numero];
      const restantes = () => lotes.slice(numero).flat();
      try {
        const novos = await db.runTransaction(async transaction => {
          const criando = criar && numero === 0;
          const controleSnap = await transaction.get(col.controle());
          const dia = criando ? diaSaoPaulo() : null;
          const contadorRef = criando ? col.contadores().doc(dia) : null;
          const contadorSnap = criando ? await transaction.get(contadorRef) : null;
          if (!controleSnap.exists) throw new Error('Índice de devoluções não inicializado; avise o administrador.');
          const grupoSnap = await transaction.get(ref);
          if (criando && grupoSnap.exists) throw new Error('Devolução já existe.');
          if (!criando && (!grupoSnap.exists || grupoSnap.data().tipo === 'ambulancia' || grupoSnap.data().status !== 'aberta')) {
            throw erroParcial('Devolução ' + id + ' não está mais aberta.', 'DEVOLUCAO_FECHADA', { devolucaoId: id, adicionados: gravados.slice(), restantes: restantes() });
          }
          const grupo = grupoSnap.exists ? grupoSnap.data() : null;
          const anteriores = grupo ? grupo.pacotes || [] : [];
          const pendentes = lote.filter(item => !anteriores.map(normalizeId).includes(item));
          if (!pendentes.length) return [];
          const refsPacotes = pendentes.map(item => col.pacotes().doc(item));
          const refsIndice = pendentes.map(item => col.indice().doc(item));
          const [pacotes, indices] = await Promise.all([Promise.all(refsPacotes.map(r => transaction.get(r))), Promise.all(refsIndice.map(r => transaction.get(r)))]);
          const outrosGrupos = [...new Set(indices.flatMap(snap => snap.exists ? snap.data().grupos || [] : []))];
          const situacao = new Map();
          await Promise.all(outrosGrupos.map(async grupoId => { situacao.set(grupoId, await transaction.get(col.devolucoes().doc(grupoId))); }));
          pacotes.forEach((snap, indice) => {
            if (!snap.exists) throw new Error('Pacote não cadastrado: ' + pendentes[indice]);
            verificarReserva(snap.data(), 'devolucao', id);
            const entradas = indices[indice].exists ? indices[indice].data().grupos || [] : [];
            const abertas = entradas.filter(grupoId => { const g = situacao.get(grupoId); return g && g.exists && g.data().status === 'aberta' && g.data().tipo !== 'ambulancia' && (g.data().pacotes || []).map(normalizeId).includes(pendentes[indice]); });
            if (abertas.length) throw new Error('Pacote ' + pendentes[indice] + ' já pertence à devolução aberta ' + abertas[0] + '.');
            if (entradas.length > 1) throw new Error('Índice do pacote ' + pendentes[indice] + ' precisa ser reconciliado; avise o administrador.');
          });
          const todos = [...anteriores, ...pendentes];
          if (new TextEncoder().encode(JSON.stringify(todos)).length > 700000) throw new Error('Devolução excede o tamanho seguro do documento.');
          const revisao = grupo ? (grupo.revisao || 0) + 1 : 1;
          const composicao = { pacotes: todos, revisao, ultimo_lote: pendentes, tipo_alteracao: 'adicionar' };
          let nomeNovo = null;
          if (!grupo) {
            const seq = (contadorSnap.exists ? contadorSnap.data().n : 0) + 1;
            nomeNovo = rotuloDevolucao(seq, dia);
            transaction.set(contadorRef, { n: seq });
            Object.assign(composicao, { nome: nomeNovo, nome_dia: dia, nome_seq: seq });
          }
          if (nomeNovo) nomesCache.set(id, nomeNovo);
          if (grupo) transaction.set(ref, composicao, { merge: true });
          else transaction.set(ref, { id, status: 'aberta', criada_em: now(), conferida_em: null, operador_criacao: operador || null, operador_conferencia: null, pacotes_conferidos: [], pacotes_faltantes: [], ...composicao });
          pendentes.forEach((item, indice) => {
            transaction.set(refsIndice[indice], { grupos: [id], grupo_alterado: id });
            transaction.set(refsPacotes[indice], { status: STATUS.AGUARDANDO_DEV, devolucao_id: id, reserva_ativa: { tipo: 'devolucao', id, status_anterior: pacotes[indice].data().status || null }, atualizado_em: now() }, { merge: true });
            transaction.set(col.historico().doc(), { tipo: 'devolucao', id_pacote: item, status_anterior: pacotes[indice].data().status || null, status_novo: STATUS.AGUARDANDO_DEV, operador: operador || null, operador_nome: nome, data_hora: now(), detalhes: { acao: 'incluido_devolucao', devolucao_id: id } });
          });
          transaction.update(col.controle(), { revisao: (controleSnap.data().revisao || 0) + 1 });
          return pendentes;
        });
        gravados.push(...novos);
      } catch (erro) {
        if (erro && erro.codigo === 'DEVOLUCAO_FECHADA') throw erro;
        if (gravados.length || numero > 0) throw erroParcial((erro && erro.message) || 'Falha ao gravar a devolução.', 'GRAVACAO_PARCIAL', { devolucaoId: id, adicionados: gravados.slice(), restantes: restantes(), causa: erro });
        throw erro;
      }
    }
    return { devolucaoId: id, adicionados: gravados };
  }

  async function removerPacotesDevolucao(id, pacoteIds, operador) {
    const ids = normalizarLista(pacoteIds);
    const lotes = dividirEmLotes(ids);
    const removidos = [];
    for (let numero = 0; numero < lotes.length; numero++) {
      const lote = lotes[numero];
      try {
        const feitos = await db.runTransaction(async transaction => {
          const grupoRef = col.devolucoes().doc(id);
          const controleSnap = await transaction.get(col.controle());
          if (!controleSnap.exists) throw new Error('Índice de devoluções não inicializado; avise o administrador.');
          const grupoSnap = await transaction.get(grupoRef);
          if (!grupoSnap.exists || grupoSnap.data().tipo === 'ambulancia' || grupoSnap.data().status !== 'aberta') throw new Error('Devolução não está aberta.');
          const grupo = grupoSnap.data();
          const atuais = (grupo.pacotes || []).map(normalizeId);
          const alvo = lote.filter(item => atuais.includes(item));
          if (!alvo.length) return [];
          const refsPacotes = alvo.map(item => col.pacotes().doc(item));
          const refsIndice = alvo.map(item => col.indice().doc(item));
          const [pacotes, indices] = await Promise.all([Promise.all(refsPacotes.map(r => transaction.get(r))), Promise.all(refsIndice.map(r => transaction.get(r)))]);
          pacotes.forEach((snap, indice) => {
            if (!snap.exists) throw new Error('Pacote não encontrado: ' + alvo[indice]);
            const pacote = snap.data();
            verificarReserva(pacote, 'devolucao', id);
            if (!pacote.reserva_ativa || pacote.status !== STATUS.AGUARDANDO_DEV) throw new Error('Não é possível remover pacote já conferido, legado ou com status alterado (' + alvo[indice] + ').');
          });
          const restantes = (grupo.pacotes || []).filter(item => !alvo.includes(normalizeId(item)));
          transaction.set(grupoRef, { pacotes: restantes, revisao: (grupo.revisao || 0) + 1, ultimo_lote: alvo, tipo_alteracao: 'remover' }, { merge: true });
          alvo.forEach((item, indice) => {
            const entradas = indices[indice].exists ? indices[indice].data().grupos || [] : [];
            transaction.set(refsIndice[indice], { grupos: entradas.filter(grupoId => grupoId !== id), grupo_alterado: id });
            const anterior = pacotes[indice].data().reserva_ativa.status_anterior || null;
            transaction.set(refsPacotes[indice], { status: anterior, reserva_ativa: null, devolucao_id: null, atualizado_em: now() }, { merge: true });
            transaction.set(col.historico().doc(), { tipo: 'devolucao', id_pacote: item, status_anterior: pacotes[indice].data().status, status_novo: anterior, operador: operador ? operador.uid : null, operador_nome: operador ? operador.nome : null, data_hora: now(), detalhes: { acao: 'removido_devolucao', devolucao_id: id } });
          });
          transaction.update(col.controle(), { revisao: (controleSnap.data().revisao || 0) + 1 });
          return alvo;
        });
        removidos.push(...feitos);
      } catch (erro) {
        if (removidos.length || numero > 0) throw erroParcial((erro && erro.message) || 'Falha ao remover pacotes.', 'GRAVACAO_PARCIAL', { devolucaoId: id, removidos: removidos.slice(), causa: erro });
        throw erro;
      }
    }
    return removidos;
  }

  async function removerPacoteDevolucao(id, pacoteId, operador) {
    return removerPacotesDevolucao(id, [pacoteId], operador);
  }

  // Conferência de uma Devolução (Leitor, Operador e Supervisor usam o mesmo caminho): grava um documento de
  // progresso e processa um pacote por transação (pacote + histórico + progresso). Só ao final fecha a devolução.
  async function conferirDevolucao(devId, conferidos, operador, aoProgredir) {
    const dev = await getDevolucao(devId);
    if (!dev || dev.tipo === 'ambulancia') throw new Error('Devolução não encontrada.');
    if (dev.status !== 'aberta') throw new Error('Devolução já foi concluída por outra pessoa.');
    const lista = (dev.pacotes || []).slice();
    const listaNormalizada = lista.map(normalizeId);
    const escolhidos = [...new Set((conferidos || []).map(normalizeId))].filter(item => listaNormalizada.includes(item));
    const uidOperador = operador ? operador.uid : null;
    const jobRef = col.conferencias().doc();
    const jobId = jobRef.id;
    await jobRef.set({ grupo: devId, operador: uidOperador, status: 'processando', revisao: dev.revisao || 0, pacotes: lista, conferidos: escolhidos, processados: [], ultimo_pacote: '' });
    const revisaoMudou = () => new Error('A devolução ou sua composição mudou; atualize a conferência antes de finalizar.');
    let feitos = 0;
    for (const bruto of lista) {
      const item = bruto;
      const alvo = escolhidos.includes(normalizeId(item)) ? STATUS.DEVOLVIDO : STATUS.DEV_2TENT;
      const acao = alvo === STATUS.DEVOLVIDO ? 'conferido_devolvido' : 'faltante';
      const pacoteRef = col.pacotes().doc(normalizeId(item));
      const eventoRef = col.historico().doc(jobId + '_' + normalizeId(item));
      await db.runTransaction(async transaction => {
        const [jobSnap, grupoSnap, pacoteSnap] = await Promise.all([transaction.get(jobRef), transaction.get(col.devolucoes().doc(devId)), transaction.get(pacoteRef)]);
        const job = jobSnap.data();
        if (job.processados.includes(item)) return;
        const grupo = grupoSnap.exists ? grupoSnap.data() : null;
        if (!grupo || grupo.tipo === 'ambulancia') throw new Error('Devolução não encontrada.');
        if (grupo.status !== 'aberta') throw erroParcial('Devolução concluída por outra pessoa durante a conferência.', 'DEVOLUCAO_FECHADA', { devolucaoId: devId });
        if ((grupo.revisao || 0) !== job.revisao) throw revisaoMudou();
        if (!pacoteSnap.exists) throw new Error('Pacote não encontrado: ' + item);
        const pacote = pacoteSnap.data();
        verificarReserva(pacote, 'devolucao', devId);
        if (pacote.devolucao_id && pacote.devolucao_id !== devId) throw new Error('Pacote associado a outra devolução.');
        const processados = { processados: [...job.processados, item], ultimo_pacote: item };
        if (pacote.devolucao_id === devId && !pacote.reserva_ativa && pacote.status !== STATUS.AGUARDANDO_DEV) {
          if (pacote.status !== alvo) throw new Error('Pacote já conferido com outro resultado; atualize a conferência.');
          if (pacote.ultima_conferencia) { transaction.set(jobRef, processados, { merge: true }); return; }
        } else if (pacote.reserva_ativa && pacote.status !== STATUS.AGUARDANDO_DEV) throw new Error('Status do pacote reservado foi alterado; conferência interrompida.');
        transaction.set(pacoteRef, { status: alvo, reserva_ativa: null, devolucao_id: devId, ultima_conferencia: jobId, atualizado_em: now() }, { merge: true });
        transaction.set(eventoRef, { tipo: 'devolucao', id_pacote: item, status_anterior: pacote.status || null, status_novo: alvo, operador: uidOperador, operador_nome: operador ? operador.nome : null, data_hora: now(), detalhes: { devolucao_id: devId, conferencia_id: jobId, acao } });
        transaction.set(jobRef, processados, { merge: true });
      });
      feitos++;
      if (aoProgredir) aoProgredir(feitos, lista.length);
    }
    const faltantes = lista.filter(item => !escolhidos.includes(normalizeId(item)));
    await db.runTransaction(async transaction => {
      const [jobSnap, grupoSnap] = await Promise.all([transaction.get(jobRef), transaction.get(col.devolucoes().doc(devId))]);
      const grupo = grupoSnap.data();
      if (grupo.status !== 'aberta') throw erroParcial('Devolução concluída por outra pessoa durante a conferência.', 'DEVOLUCAO_FECHADA', { devolucaoId: devId });
      if ((grupo.revisao || 0) !== jobSnap.data().revisao) throw revisaoMudou();
      transaction.set(col.devolucoes().doc(devId), { status: faltantes.length ? 'conferida_com_faltantes' : 'conferida', conferida_em: now(), operador_conferencia: uidOperador, pacotes_conferidos: escolhidos, pacotes_faltantes: faltantes, conferencia_id: jobId }, { merge: true });
      transaction.set(jobRef, { status: 'concluida' }, { merge: true });
    });
    return { conferencia_id: jobId, conferidos: escolhidos, faltantes };
  }

  async function getDevolucao(id) {
    const snap = await col.devolucoes().doc(id).get();
    if (snap.exists && snap.data().nome) nomesCache.set(snap.id, snap.data().nome);
    return snap.exists ? { id: snap.id, ...snap.data() } : null;
  }

  async function listDevolucoes(status) {
    let snap;
    if (status) snap = await col.devolucoes().where('status', '==', status).get();
    else snap = await col.devolucoes().get();
    const rows = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(d => d.tipo !== 'ambulancia');
    rows.forEach(d => { if (d.nome) nomesCache.set(d.id, d.nome); });
    rows.sort((a, b) => {
      const ta = a.criada_em && a.criada_em.toDate ? a.criada_em.toDate().getTime() : 0;
      const tb = b.criada_em && b.criada_em.toDate ? b.criada_em.toDate().getTime() : 0;
      return tb - ta;
    });
    return rows;
  }

  async function listAmbulancias() {
    const snap = await col.devolucoes().where('tipo', '==', 'ambulancia').get();
    return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  }

  async function criarAmbulancia(data, operador) {
    const nome = String(data.nome || '').trim();
    const motorista = await motoristaCadastrado(data.motorista);
    const dataSaida = String(data.data_saida || '').trim();
    const ids = (data.pacotes || []).map(normalizeId);
    if (!nome || !motorista || !/^\d{4}-\d{2}-\d{2}$/.test(dataSaida) || !ids.length || ids.some(id => !id)) throw new Error('Informe nome, motorista, data de saída e ao menos um pacote.');
    if (new Set(ids).size !== ids.length) throw new Error('Há pacote duplicado na Ambulância.');
    if (ids.length > 124 || new TextEncoder().encode(JSON.stringify(data)).length > 700000) throw new Error('Ambulância excede o limite seguro de 124 pacotes por operação ou o tamanho seguro do documento.');
    await verificarDevolucaoLegada(ids, null);
    const ref = col.devolucoes().doc(data.id || uid('AMB-'));
    const referencias = ids.map(id => col.pacotes().doc(id));
    const eventos = ids.map(() => col.historico().doc());
    await db.runTransaction(async transaction => {
      const existente = await transaction.get(ref);
      if (existente.exists) {
        const grupo = existente.data();
        if (grupo.tipo !== 'ambulancia' || grupo.nome !== nome || grupo.motorista !== motorista || grupo.data_saida !== dataSaida || JSON.stringify((grupo.itens || []).map(item => item.id)) !== JSON.stringify(ids)) throw new Error('Identificador de Ambulância já utilizado.');
        return;
      }
      const snaps = await Promise.all(referencias.map(pacote => transaction.get(pacote)));
      const itens = snaps.map((snap, indice) => {
        if (!snap.exists) throw new Error('Pacote não cadastrado: ' + ids[indice]);
        const pacote = snap.data();
        verificarReserva(pacote);
        if (U.FINALIZADOS.includes(pacote.status)) throw new Error('Pacote finalizado: ' + ids[indice]);
        U.tentativasRealizadas(pacote);
        return { id: ids[indice], status_anterior: pacote.status || null };
      });
      transaction.set(ref, { tipo: 'ambulancia', exclusao_restrita: true, nome, motorista, motorista_chave: normalizarMotorista(motorista), data_saida: dataSaida, status: 'aguardando_retirada', itens, criada_em: now(), operador_criacao: operador ? operador.uid : null, operador_criacao_nome: operador ? operador.nome : null });
      itens.forEach((item, indice) => {
        transaction.set(referencias[indice], { status: STATUS.AGUARDANDO_RETIRADA, reserva_ativa: { tipo: 'ambulancia', id: ref.id, status_anterior: item.status_anterior }, atualizado_em: now() }, { merge: true });
        transaction.set(eventos[indice], { tipo: 'ambulancia', id_pacote: item.id, status_anterior: item.status_anterior, status_novo: STATUS.AGUARDANDO_RETIRADA, operador: operador ? operador.uid : null, operador_nome: operador ? operador.nome : null, data_hora: now(), detalhes: { acao: 'preparacao', ambulancia_id: ref.id, nome } });
      });
    });
    return ref.id;
  }

  async function incluirPacoteAmbulancia(id, valor, operador) {
    if (!(window.Auth && (Auth.isOperador() || Auth.isSupervisor()))) throw new Error('Apenas Operador ou Supervisor pode incluir pacotes.');
    const pacoteId = normalizeId(valor);
    if (!pacoteId || pacoteId.includes('/')) throw new Error('Informe um ID de pacote válido.');
    const ref = col.devolucoes().doc(id);
    const pacoteRef = col.pacotes().doc(pacoteId);
    const indiceRef = col.indice().doc(pacoteId);
    const eventoRef = col.historico().doc('amb_inc_' + id + '_' + pacoteId);
    try { await db.runTransaction(async transaction => {
      const [grupoSnap, pacoteSnap, indiceSnap] = await Promise.all([transaction.get(ref), transaction.get(pacoteRef), transaction.get(indiceRef)]);
      if (!grupoSnap.exists || grupoSnap.data().tipo !== 'ambulancia') throw new Error('Ambulância não encontrada.');
      const grupo = grupoSnap.data();
      if (grupo.status !== 'aguardando_retirada') throw new Error('Ambulância já foi congelada ou finalizada; não é possível incluir pacotes.');
      const itens = grupo.itens || [];
      if (itens.some(item => normalizeId(item.id) === pacoteId)) throw new Error('Pacote já incluído nesta Ambulância.');
      if (itens.length >= 124) throw new Error('Ambulância atingiu o limite de 124 pacotes.');
      if (!pacoteSnap.exists) throw new Error('Pacote não cadastrado: ' + pacoteId + '.');
      const pacote = pacoteSnap.data();
      verificarReserva(pacote);
      if (U.FINALIZADOS.includes(pacote.status)) throw new Error('Pacote já finalizado: ' + pacoteId + '.');
      const entradas = indiceSnap.exists ? indiceSnap.data().grupos || [] : [];
      if (entradas.length > 1) throw new Error('Índice do pacote precisa ser reconciliado; avise o administrador.');
      for (const grupoId of entradas) {
        const outro = await transaction.get(col.devolucoes().doc(grupoId));
        if (outro.exists && outro.data().status === 'aberta') throw new Error('Pacote pertence à devolução aberta ' + grupoId + '.');
      }
      const item = { id: pacoteId, status_anterior: pacote.status || null };
      transaction.update(ref, { itens: [...itens, item] });
      transaction.update(pacoteRef, { status: STATUS.AGUARDANDO_RETIRADA, reserva_ativa: { tipo: 'ambulancia', id, status_anterior: item.status_anterior }, atualizado_em: now() });
      transaction.set(eventoRef, { tipo: 'ambulancia', id_pacote: pacoteId, status_anterior: item.status_anterior, status_novo: STATUS.AGUARDANDO_RETIRADA, operador: operador ? operador.uid : null, operador_nome: operador ? operador.nome : null, data_hora: now(), detalhes: { acao: 'inclusao_manual', ambulancia_id: id, nome: grupo.nome } });
    }); } catch (erro) {
      if (erro && erro.code === 'permission-denied') {
        const atual = await ref.get();
        if (atual.exists && atual.data().status !== 'aguardando_retirada') throw new Error('Ambulância já foi congelada ou finalizada; não é possível incluir pacotes.');
      }
      throw erro;
    }
  }

  async function congelarAmbulancia(id, conferidos, operador, confirmouFaltantes = false, composicaoEsperada = null) {
    const ref = col.devolucoes().doc(id);
    await db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      if (!snap.exists || snap.data().tipo !== 'ambulancia') throw new Error('Ambulância não encontrada.');
      const grupo = snap.data();
      if (grupo.status === 'finalizando' || grupo.status === 'expedida') {
        if (conferidos.length !== (grupo.pacotes_conferidos || []).length || conferidos.some(item => !grupo.pacotes_conferidos.includes(item))) throw new Error('A conferência já foi confirmada com outra composição; consulte a Ambulância.');
        return;
      }
      if (grupo.status !== 'aguardando_retirada') throw new Error('Ambulância não está disponível para conferência.');
      const ids = grupo.itens.map(item => item.id);
      if (composicaoEsperada && (ids.length !== composicaoEsperada.length || ids.some((item, indice) => item !== composicaoEsperada[indice]))) throw new Error('A composição mudou; atualize a Ambulância antes de finalizar.');
      if (new Set(conferidos).size !== conferidos.length || conferidos.some(item => !ids.includes(item))) throw new Error('Conferência inválida.');
      if (conferidos.length < ids.length && !confirmouFaltantes) throw new Error('Confirme explicitamente os pacotes faltantes antes de finalizar.');
      transaction.set(ref, { status: 'finalizando', pacotes_conferidos: conferidos, pacotes_faltantes: ids.filter(item => !conferidos.includes(item)), processados: [], operador_conferencia: operador ? operador.uid : null, operador_conferencia_nome: operador ? operador.nome : null, conferencia_iniciada_em: now() }, { merge: true });
    });
  }

  async function finalizarAmbulancia(id) {
    const ref = col.devolucoes().doc(id);
    const inicial = await ref.get();
    if (!inicial.exists || inicial.data().tipo !== 'ambulancia') throw new Error('Ambulância não encontrada.');
    if (inicial.data().status === 'expedida') return;
    if (inicial.data().status !== 'finalizando') throw new Error('Confirme a conferência antes de finalizar.');
    for (const item of inicial.data().itens) {
      const pacoteRef = col.pacotes().doc(item.id);
      const eventoRef = col.historico().doc('amb_' + id + '_' + item.id);
      await db.runTransaction(async transaction => {
        const grupoSnap = await transaction.get(ref);
        const grupo = grupoSnap.data();
        if (grupo.status === 'expedida' || (grupo.processados || []).includes(item.id)) return;
        if (grupo.status !== 'finalizando') throw new Error('Conferência não está em finalização.');
        const pacoteSnap = await transaction.get(pacoteRef);
        if (!pacoteSnap.exists) throw new Error('Pacote não encontrado: ' + item.id);
        const pacote = pacoteSnap.data();
        verificarReserva(pacote, 'ambulancia', id);
        if (!pacote.reserva_ativa || U.normalizarStatus(pacote.status) !== STATUS.AGUARDANDO_RETIRADA || pacote.reserva_ativa.status_anterior !== item.status_anterior) throw new Error('Reserva ou status alterados para ' + item.id + '; conferência interrompida.');
        const conferido = grupo.pacotes_conferidos.includes(item.id);
        const instante = now();
        let dados, detalhes;
        if (conferido) {
          const realizadas = U.tentativasRealizadas({ ...pacote, status: item.status_anterior });
          const numero = realizadas >= 3 ? null : realizadas + 1;
          const status = numero === 2 ? STATUS.AMBULANCIA_2 : numero === 3 ? STATUS.AMBULANCIA_3 : STATUS.AMBULANCIA_MAIS;
          dados = { status, reserva_ativa: null, motorista: grupo.motorista, data_rota: grupo.data_saida, tentativa_numero: numero || Math.max(3, Number(pacote.tentativa_numero) || 3), ultima_tentativa_em: instante, ultima_tentativa_operador: grupo.operador_conferencia, ultima_tentativa_operador_nome: grupo.operador_conferencia_nome, pacote_faltante: false, atualizado_em: instante };
          if (numero) {
            const prefixo = numero === 2 ? 'segunda_tentativa' : 'terceira_tentativa';
            dados[prefixo + '_em'] = instante;
            dados[prefixo + '_operador'] = grupo.operador_conferencia;
            dados[prefixo + '_operador_nome'] = grupo.operador_conferencia_nome;
          }
          detalhes = { acao: 'expedicao', ambulancia_id: id, nome: grupo.nome, motorista: grupo.motorista, data_saida: grupo.data_saida, tentativa: numero || 'Mais de 3 tentativas' };
        } else {
          dados = { status: item.status_anterior, reserva_ativa: null, pacote_faltante: true, pacote_faltante_em: instante, pacote_faltante_ambulancia_id: id, atualizado_em: instante };
          detalhes = { acao: 'faltante', ambulancia_id: id, nome: grupo.nome };
        }
        transaction.set(pacoteRef, dados, { merge: true });
        transaction.set(eventoRef, { tipo: 'ambulancia', id_pacote: item.id, status_anterior: pacote.status, status_novo: dados.status, operador: grupo.operador_conferencia, operador_nome: grupo.operador_conferencia_nome, data_hora: instante, detalhes });
        transaction.set(ref, { processados: [...(grupo.processados || []), item.id] }, { merge: true });
      });
    }
    await db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      const grupo = snap.data();
      if (grupo.status === 'expedida') return;
      if (grupo.status !== 'finalizando' || grupo.itens.some(item => !(grupo.processados || []).includes(item.id))) throw new Error('Ainda há pacotes pendentes de finalização.');
      transaction.set(ref, { status: 'expedida', expedida_em: now() }, { merge: true });
    });
  }

  async function updateDevolucao(id, data) {
    const ref = col.devolucoes().doc(id);
    await db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      if (!snap.exists || snap.data().tipo === 'ambulancia') throw new Error('Devolução não encontrada.');
      if (data.status === 'conferida' || data.status === 'conferida_com_faltantes') {
        const conferidos = data.pacotes_conferidos || [], faltantes = data.pacotes_faltantes || [];
        const esperados = [...conferidos, ...faltantes].map(normalizeId);
        const atuais = (snap.data().pacotes || []).map(normalizeId);
        if (snap.data().status !== 'aberta' || new Set(esperados).size !== esperados.length || atuais.length !== esperados.length || atuais.some(id => !esperados.includes(id))) throw new Error('A devolução ou sua composição mudou; atualize a conferência antes de finalizar.');
      }
      transaction.set(ref, data, { merge: true });
    });
  }

  async function deleteDevolucao(id) {
    const ref = col.devolucoes().doc(id);
    await db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      if (snap.exists) {
        const dados = snap.data();
        verificarExclusaoAmbulancia(dados);
        const emUso = dados.status === 'aberta' || dados.status === 'aguardando_retirada' || dados.status === 'finalizando';
        if (emUso || dados.tipo === 'ambulancia' && !ambulanciaExclusaoRestrita(dados)) throw new Error('Não é possível apagar um grupo com reservas ou uma Ambulância.');
      }
      transaction.delete(ref);
    });
  }

  // ---------- USUÁRIOS ----------
  async function getUsuario(uidKey) {
    const snap = await col.usuarios().doc(uidKey).get();
    return snap.exists ? { uid: snap.id, ...snap.data() } : null;
  }

  async function listUsuarios() {
    const snap = await col.usuarios().get();
    const rows = snap.docs.map(d => ({ uid: d.id, ...d.data() }));
    rows.sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
    return rows;
  }

  async function updateUsuario(uidKey, data) {
    await col.usuarios().doc(uidKey).set(data, { merge: true });
  }

  async function comRetry(fn) {
    for (let i = 0; ; i++) {
      try { return await fn(); }
      catch (e) {
        if (!e || e.code !== 'unavailable' || i >= 2) throw e;
        await new Promise(res => setTimeout(res, 400 * (i + 1)));
      }
    }
  }

  async function ensureUsuario(user) {
    // Se o doc do usuário não existe, cria como operador por padrão.
    const ref = col.usuarios().doc(user.uid);
    let snap;
    try {
      snap = await comRetry(() => ref.get());
    } catch (e) {
      console.error('[DB.ensureUsuario] falha ao ler o perfil do usuário:', e && e.code);
      throw e;
    }
    if (!snap.exists) {
      const nomeAuto = user.email ? user.email.split('@')[0] : 'Usuário';
      const novo = {
        uid: user.uid,
        // Se não há displayName, o nome é derivado do email e marcamos
        // nome_auto=true para pedir ao usuário o nome completo no 1º login.
        nome: user.displayName || nomeAuto,
        email: user.email || '',
        perfil: 'operador',
        ativo: true,
        nome_auto: !user.displayName
      };
      try {
        await comRetry(() => ref.set(novo));
      } catch (e) {
        console.error('[DB.ensureUsuario] falha ao criar o perfil do usuário:', e && e.code);
        throw e;
      }
      return novo;
    }
    return { uid: snap.id, ...snap.data() };
  }

  // ---------- COMPROVANTES ----------
  function novoIdComprovante() { return col.comprovantes().doc().id; }

  async function getComprovante(id) {
    const snap = await lerComRetry('getComprovante', () => col.comprovantes().doc(id).get());
    return snap.exists ? { id: snap.id, ...snap.data() } : null;
  }

  async function listComprovantes() {
    const snap = await col.comprovantes().get();
    return snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
  }

  async function addComprovante(data) {
    const id = uid('CMP-');
    await col.comprovantes().doc(id).set({ id, emitido_em: now(), ...data });
    return id;
  }

  async function listMotoristas() {
    const snap = await col.motoristas().get();
    return snap.docs.map(doc => doc.data().nome).sort((primeiro, segundo) => primeiro.localeCompare(segundo, 'pt-BR'));
  }

  function normalizarMotorista(nome) {
    return String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();
  }

  async function motoristaCadastrado(nome) {
    const chave = normalizarMotorista(nome);
    if (!chave || chave.includes('/')) throw new Error('Selecione um motorista cadastrado.');
    const snap = await col.motoristas().doc(chave).get();
    if (!snap.exists) throw new Error('Selecione um motorista cadastrado.');
    return snap.data().nome;
  }

  async function incluirMotorista(nome, ignorarExistente = false) {
    nome = String(nome || '').trim().replace(/\s+/g, ' ');
    const chave = normalizarMotorista(nome);
    if (!chave || chave.length > 120 || chave.includes('/')) throw new Error('Informe um nome válido de até 120 caracteres.');
    const ref = col.motoristas().doc(chave);
    return db.runTransaction(async transaction => {
      const existente = await transaction.get(ref);
      if (existente.exists) {
        if (ignorarExistente) return false;
        throw new Error('Este motorista já consta na lista.');
      }
      transaction.set(ref, { nome, chave });
      return true;
    });
  }

  async function importarMotoristas(nomes, progresso = () => {}) {
    let criados = 0, existentes = 0;
    for (let inicio = 0; inicio < nomes.length; inicio += 20) {
      const resultados = await Promise.allSettled(nomes.slice(inicio, inicio + 20).map(nome => incluirMotorista(nome, true)));
      resultados.forEach(resultado => {
        if (resultado.status === 'fulfilled') resultado.value ? criados++ : existentes++;
      });
      progresso({ criados, existentes, processados: inicio + resultados.length, total: nomes.length });
      const erro = resultados.find(resultado => resultado.status === 'rejected');
      if (erro) throw Object.assign(new Error('Importação interrompida. Refaça a prévia para continuar; os nomes já gravados serão preservados. ' + (erro.reason && erro.reason.message || 'Falha na gravação.')), { criados, existentes });
    }
    return { criados, existentes };
  }

  window.DB = {
    STATUS, col, listMotoristas, incluirMotorista, importarMotoristas, normalizarMotorista, motoristaCadastrado, abrirLote, encerrarLote, getEstadoLote,
    getPacote, getPacotes, listPacotes, upsertPacote, importarPacote, deletePacote, deletePacotesByIds, clearCollection, setStatus, registrarFisico, desfazerLeitura, registrarTentativa, desfazerTentativa,
    addHistorico, operadoresRegistroFisico, historicoPacote, listHistorico, deleteHistorico, deleteHistoricoByIds,
    createDevolucao, nomeDevolucao, nomeDe, nomesDevolucoes, adicionarPacotesDevolucao, removerPacoteDevolucao, removerPacotesDevolucao, conferirDevolucao, gruposAbertosPorPacote, TAM_LOTE, getDevolucao, listDevolucoes, updateDevolucao, deleteDevolucao,
    listAmbulancias, criarAmbulancia, incluirPacoteAmbulancia, congelarAmbulancia, finalizarAmbulancia,
    getUsuario, listUsuarios, updateUsuario, ensureUsuario, addComprovante, getComprovante, listComprovantes, novoIdComprovante, idComprovanteLote
  };
})();
