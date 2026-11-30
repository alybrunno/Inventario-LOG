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
    historico: () => db.collection('historico'),
    comprovantes: () => db.collection('comprovantes')
  };
  const now = () => firebase.firestore.FieldValue.serverTimestamp();

  // ---------- PACOTES ----------
  async function getPacote(id) {
    id = normalizeId(id);
    const snap = await col.pacotes().doc(id).get();
    return snap.exists ? { id: snap.id, ...snap.data() } : null;
  }

  async function getPacotes(ids) {
    // Firestore 'in' limita a 10; faz em blocos
    ids = ids.map(normalizeId).filter(Boolean);
    const out = [];
    for (let i = 0; i < ids.length; i += 10) {
      const chunk = ids.slice(i, i + 10);
      const snap = await col.pacotes().where(firebase.firestore.FieldPath.documentId(), 'in', chunk).get();
      snap.forEach(d => out.push({ id: d.id, ...d.data() }));
    }
    return out;
  }

  async function listPacotes() {
    const snap = await col.pacotes().get();
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }

  // Cria/atualiza pacote com merge
  async function upsertPacote(id, data) {
    id = normalizeId(id);
    await col.pacotes().doc(id).set({ ...data, atualizado_em: now() }, { merge: true });
  }

  async function importarPacote(id, dados, statusCsv, alteracoes) {
    const ref = col.pacotes().doc(normalizeId(id));
    return db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      const existente = snap.exists ? snap.data() : null;
      if (existente && existente.bipado_fisicamente === true) return 'ignorado';
      const dadosImportacao = { ...dados, atualizado_em: now(), importado_em: now() };
      if (existente) {
        if (existente.motorista) delete dadosImportacao.motorista;
        ['rota', 'motivo_sistematico', 'motorista', 'endereco', 'cidade'].forEach(campo => {
          if (!dadosImportacao[campo]) delete dadosImportacao[campo];
        });
      }
      if (alteracoes.motivoReal) dadosImportacao.motivo_real = alteracoes.motivo_real;
      if (alteracoes.reversao) dadosImportacao.tentativa_reversao = alteracoes.tentativa_reversao;
      if (!existente) {
        dadosImportacao.status = statusCsv === 'PENDENTE' ? STATUS.EM_ROTA : STATUS.COM_DRIVER;
        dadosImportacao.bipado_fisicamente = false;
        dadosImportacao.criado_em = now();
      } else {
        if (statusCsv === 'PENDENTE') dadosImportacao.status = STATUS.EM_ROTA;
        else if (statusCsv === 'INSUCESSO') dadosImportacao.status = STATUS.COM_DRIVER;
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
      return !existente ? 'criado' : 'atualizado';
    });
  }

  async function deletePacote(id) {
    await col.pacotes().doc(normalizeId(id)).delete();
  }

  // Apaga em lote por lista de ids (chunks de 450 — limite de batch do Firestore é 500).
  async function deletePacotesByIds(ids) {
    ids = (ids || []).map(normalizeId).filter(Boolean);
    let apagados = 0;
    for (let i = 0; i < ids.length; i += 225) {
      const chunk = ids.slice(i, i + 225);
      const batch = db.batch();
      const operador = window.Auth && Auth.current() ? Auth.current() : null;
      chunk.forEach(id => {
        batch.delete(col.pacotes().doc(id));
        batch.set(col.historico().doc(), { tipo: 'exclusao', id_pacote: id, status_anterior: null, status_novo: null, operador: operador ? operador.uid : null, operador_nome: operador ? operador.nome : null, data_hora: now(), detalhes: { alvo: 'pacote' } });
      });
      await batch.commit();
      apagados += chunk.length;
    }
    return apagados;
  }

  // Apaga todos os documentos de uma coleção (em lotes).
  async function clearCollection(name) {
    const ref = col[name] ? col[name]() : db.collection(name);
    let apagados = 0;
    // Busca em páginas para não carregar tudo de uma vez.
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const snap = await ref.limit(450).get();
      if (snap.empty) break;
      const batch = db.batch();
      snap.docs.forEach(d => batch.delete(d.ref));
      await batch.commit();
      apagados += snap.size;
      if (snap.size < 450) break;
    }
    return apagados;
  }

  // Atualiza status + registra histórico (transição auditada — RN-13)
  async function setStatus(pacote, novoStatus, { operador, tipo = 'atualizacao_lote', detalhes = {}, extra = {} }) {
    const ref = col.pacotes().doc(normalizeId(pacote.id));
    const operadorNome = window.Auth && Auth.current() ? Auth.current().nome : null;
    const eventoRef = col.historico().doc();
    await db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new Error('Pacote não encontrado: ' + pacote.id);
      transaction.set(ref, { status: novoStatus, ...extra, atualizado_em: now() }, { merge: true });
      transaction.set(eventoRef, {
        tipo, id_pacote: pacote.id, status_anterior: snap.data().status || null,
        status_novo: novoStatus, operador: operador || null, operador_nome: operadorNome,
        data_hora: now(), detalhes
      });
    });
  }

  async function registrarFisico(id, extra, operador, statusInformado) {
    const ref = col.pacotes().doc(normalizeId(id));
    const eventoRef = col.historico().doc();
    return db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      const statusExistente = snap.exists && snap.data().status;
      const statusAnterior = statusExistente || statusInformado;
      if (!statusExistente && (!statusInformado || !Object.values(STATUS).includes(statusInformado) || statusInformado === STATUS.NO_PISO)) throw new Error('Informe um status anterior válido antes de registrar.');
      const dados = { ...extra, atualizado_em: now() };
      const cidadeInformada = typeof dados.cidade === 'string' ? dados.cidade.trim() : '';
      const cidadeRegistrada = cidadeInformada || (snap.exists && snap.data().cidade) || null;
      if (cidadeInformada) dados.cidade = cidadeInformada;
      else delete dados.cidade;
      if (!snap.exists) dados.criado_em = now();
      else delete dados.criado_em;
      transaction.set(ref, dados, { merge: true });
      transaction.set(eventoRef, {
        tipo: 'registro_fisico', id_pacote: normalizeId(id),
        status_anterior: statusAnterior,
        status_novo: dados.status || null, operador: operador ? operador.uid : null,
        operador_nome: operador ? operador.nome : null, data_hora: now(),
        detalhes: { motivo_sistematico: dados.motivo_sistematico, motivo_real: dados.motivo_real, motorista: dados.motorista, cidade: cidadeRegistrada, tentativa_reversao: dados.tentativa_reversao }
      });
      return cidadeRegistrada;
    });
  }

  async function registrarSegundaTentativa(id, dados, operador) {
    const motorista = String(dados.motorista || '').trim();
    const dataRota = String(dados.data_rota || '').trim();
    const transportadora = dados.transportadora;
    if (!motorista || !/^\d{4}-\d{2}-\d{2}$/.test(dataRota) || !['LOG SERVIÇOS', 'MELI EXTRA'].includes(transportadora)) throw new Error('Informe motorista, data da rota e transportadora válidos.');
    const rota = String(dados.rota || '').trim();
    const observacao = String(dados.observacao || '').trim();
    const ref = col.pacotes().doc(normalizeId(id));
    const eventoRef = col.historico().doc();
    return db.runTransaction(async transaction => {
      const snap = await transaction.get(ref);
      if (!snap.exists || snap.data().status !== STATUS.NO_PISO) throw new Error('Somente pacotes No Piso podem sair para 2ª tentativa.');
      const alteracoes = { status: STATUS.MOTORISTA_2TENT, motorista, data_rota: dataRota, transportadora, tentativa_numero: 2, segunda_tentativa_em: now(), segunda_tentativa_operador: operador ? operador.uid : null, segunda_tentativa_operador_nome: operador ? operador.nome : null, bipado_fisicamente: true, atualizado_em: now() };
      if (rota) alteracoes.rota = rota;
      transaction.set(ref, alteracoes, { merge: true });
      transaction.set(eventoRef, { tipo: 'segunda_tentativa', id_pacote: normalizeId(id), status_anterior: snap.data().status, status_novo: STATUS.MOTORISTA_2TENT, operador: operador ? operador.uid : null, operador_nome: operador ? operador.nome : null, data_hora: now(), detalhes: { motorista, data_rota: dataRota, transportadora, rota: rota || null, observacao: observacao || null } });
      return { id: normalizeId(id), ...snap.data(), ...alteracoes };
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
    const eventos = [];
    const unicos = [...new Set(ids.map(normalizeId).filter(Boolean))];
    for (let i = 0; i < unicos.length; i += 10) {
      const snap = await col.historico().where('id_pacote', 'in', unicos.slice(i, i + 10)).get();
      snap.forEach(doc => { const ev = doc.data(); if (ev.tipo === 'registro_fisico') eventos.push(ev); });
    }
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
    if (tipo) q = col.historico().where('tipo', '==', tipo).orderBy('data_hora', 'desc').limit(limite);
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
  async function createDevolucao(data) {
    const id = data.id || uid('DEV-');
    await col.devolucoes().doc(id).set({
      id,
      status: 'aberta',
      criada_em: now(),
      conferida_em: null,
      operador_criacao: data.operador_criacao || null,
      operador_conferencia: null,
      pacotes: data.pacotes || [],
      pacotes_conferidos: [],
      pacotes_faltantes: []
    });
    return id;
  }

  async function getDevolucao(id) {
    const snap = await col.devolucoes().doc(id).get();
    return snap.exists ? { id: snap.id, ...snap.data() } : null;
  }

  async function listDevolucoes(status) {
    let snap;
    if (status) snap = await col.devolucoes().where('status', '==', status).get();
    else snap = await col.devolucoes().get();
    const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    rows.sort((a, b) => {
      const ta = a.criada_em && a.criada_em.toDate ? a.criada_em.toDate().getTime() : 0;
      const tb = b.criada_em && b.criada_em.toDate ? b.criada_em.toDate().getTime() : 0;
      return tb - ta;
    });
    return rows;
  }

  async function updateDevolucao(id, data) {
    await col.devolucoes().doc(id).set(data, { merge: true });
  }

  async function deleteDevolucao(id) {
    await col.devolucoes().doc(id).delete();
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

  async function ensureUsuario(user) {
    // Se o doc do usuário não existe, cria como operador por padrão.
    const ref = col.usuarios().doc(user.uid);
    let snap;
    try {
      snap = await ref.get();
    } catch (e) {
      console.error('[DB.ensureUsuario] falha ao LER usuarios/' + user.uid + ' (verifique firestore.rules):', e && e.code, e);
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
        await ref.set(novo);
      } catch (e) {
        console.error('[DB.ensureUsuario] falha ao CRIAR usuarios/' + user.uid + ' (verifique firestore.rules):', e && e.code, e);
        throw e;
      }
      return novo;
    }
    return { uid: snap.id, ...snap.data() };
  }

  // ---------- COMPROVANTES ----------
  async function addComprovante(data) {
    const id = uid('CMP-');
    await col.comprovantes().doc(id).set({ id, emitido_em: now(), ...data });
    return id;
  }

  window.DB = {
    STATUS, col,
    getPacote, getPacotes, listPacotes, upsertPacote, importarPacote, deletePacote, deletePacotesByIds, clearCollection, setStatus, registrarFisico, registrarSegundaTentativa,
    addHistorico, operadoresRegistroFisico, historicoPacote, listHistorico, deleteHistorico, deleteHistoricoByIds,
    createDevolucao, getDevolucao, listDevolucoes, updateDevolucao, deleteDevolucao,
    getUsuario, listUsuarios, updateUsuario, ensureUsuario, addComprovante
  };
})();
