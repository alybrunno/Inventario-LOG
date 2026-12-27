// Testes das regras do Firestore (emulador). Executa o db.js e o roteirizador-db.js REAIS
// do app contra as regras, com contas "operador", "supervisor", "desativado" etc.
// Uso: npm run test:rules   (usa tests/run-rules.mjs, que sobe o emulador)
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJETO = process.env.GCLOUD_PROJECT || 'demo-inventariolog';
const [HOST, PORTA] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');

let env;

const USUARIOS = {
  sup: { uid: 'sup', nome: 'Supervisor Teste', email: 'sup@teste.local', perfil: 'supervisor', ativo: true },
  op: { uid: 'op', nome: 'Operador Teste', email: 'op@teste.local', perfil: 'operador', ativo: true },
  off: { uid: 'off', nome: 'Desativado', email: 'off@teste.local', perfil: 'operador', ativo: false },
  offsup: { uid: 'offsup', nome: 'Supervisor Desativado', email: 'offsup@teste.local', perfil: 'supervisor', ativo: false }
};

function carregarApp(uid, email) {
  const usuario = USUARIOS[uid] || { uid, nome: uid, email: uid + '@teste.local', perfil: 'operador', ativo: true };
  const db = env.authenticatedContext(uid, { email: email || usuario.email }).firestore();
  const noop = () => {};
  // Roda no mesmo realm do Node (runInThisContext): os objetos criados pelo app precisam ser
  // Object comuns para o SDK do Firestore. Cada chamada recarrega os scripts com o db do usuário.
  for (const nome of ['DB', 'U', 'RoteirizadorDB', 'RoteirizadorCore']) delete globalThis[nome];
  globalThis.window = globalThis;
  globalThis.document = { addEventListener: noop, removeEventListener: noop, getElementById: () => null, createElement: () => ({ style: {}, setAttribute: noop, appendChild: noop, addEventListener: noop }), createTextNode: t => t };
  globalThis.fb = { db, firebase };
  globalThis.Auth = { current: () => usuario, isSupervisor: () => usuario.perfil === 'supervisor', canDelete: () => usuario.perfil === 'supervisor' };
  for (const arquivo of ['utils.js', 'db.js', 'roteirizador-core.js', 'roteirizador-db.js']) {
    vm.runInThisContext(fs.readFileSync(path.join(raiz, 'js', arquivo), 'utf8'), { filename: arquivo });
  }
  return { DB: globalThis.DB, U: globalThis.U, RDB: globalThis.RoteirizadorDB, db, usuario };
}

const permitido = async (promessa, rotulo) => {
  try { return await promessa; }
  catch (e) { assert.fail((rotulo || 'operação') + ' deveria ser PERMITIDA, mas falhou: ' + (e && (e.code || e.message))); }
};
const negado = async (promessa, rotulo) => {
  try { await promessa; }
  catch (e) {
    const msg = String(e && (e.code || e.message));
    if (/permission-denied|PERMISSION_DENIED|insufficient permissions/i.test(msg)) return;
    assert.fail((rotulo || 'operação') + ' falhou, mas não por permissão: ' + msg);
  }
  assert.fail((rotulo || 'operação') + ' deveria ser NEGADA, mas foi permitida.');
};

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJETO,
    firestore: { host: HOST, port: Number(PORTA), rules: fs.readFileSync(process.env.RULES_FILE || path.join(raiz, 'firestore.rules'), 'utf8') }
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (const u of Object.values(USUARIOS)) await db.doc('usuarios/' + u.uid).set(u);
    await db.doc('pacotes/SEED1').set({ status: 'Pacote No Piso', motorista: 'M', cidade: 'Teste', bipado_fisicamente: true, tentativa_numero: 1 });
    await db.doc('pacotes/SEED2').set({ status: 'Em Rota', motorista: 'M', cidade: 'Teste' });
    await db.doc('pacotes/SEED_DEL').set({ status: 'Em Rota' });
    await db.doc('historico/EV1').set({ tipo: 'importacao_sistematica', id_pacote: 'SEED1', data_hora: new Date() });
    await db.doc('comprovantes/CMP_SEED').set({ id: 'CMP_SEED', tipo: 'devolucao' });
    await db.doc('devolucoes/DEV_SEED').set({ status: 'conferida', pacotes: [] });
    await db.doc('devolucoes/AMB_SEED').set({ tipo: 'ambulancia', exclusao_restrita: true, status: 'expedida', itens: [] });
  });
});

after(async () => { if (env) await env.cleanup(); });

describe('1. Usuário não autenticado: tudo negado', () => {
  const anon = () => env.unauthenticatedContext().firestore();
  for (const colecao of ['usuarios', 'pacotes', 'devolucoes', 'historico', 'comprovantes', 'roteirizacoes', 'roteirizacoes_resumos']) {
    test(colecao + ': ler, criar, atualizar e apagar negados', async () => {
      const db = anon();
      await negado(db.doc(colecao + '/X').get(), 'get ' + colecao);
      await negado(db.collection(colecao).get(), 'list ' + colecao);
      await negado(db.doc(colecao + '/X').set({ a: 1 }), 'create ' + colecao);
      await negado(db.doc(colecao + '/SEED1').set({ a: 1 }, { merge: true }), 'update ' + colecao);
      await negado(db.doc(colecao + '/SEED1').delete(), 'delete ' + colecao);
    });
  }
  test('coleção fora da lista é negada mesmo para supervisor', async () => {
    await negado(env.authenticatedContext('sup').firestore().doc('qualquer/X').set({ a: 1 }), 'create coleção desconhecida');
    await negado(env.authenticatedContext('sup').firestore().doc('qualquer/X').get(), 'get coleção desconhecida');
  });
});

describe('2. Escalonamento de privilégio em usuarios', () => {
  test('operador NÃO vira supervisor (update do próprio doc, set merge)', async () => {
    const db = env.authenticatedContext('op').firestore();
    await negado(db.doc('usuarios/op').update({ perfil: 'supervisor' }), 'update perfil');
    await negado(db.doc('usuarios/op').set({ perfil: 'supervisor' }, { merge: true }), 'set merge perfil');
    await negado(db.doc('usuarios/op').set({ ...USUARIOS.op, perfil: 'supervisor' }), 'set completo perfil');
    await negado(db.doc('usuarios/op').update({ ativo: false }), 'operador não altera o próprio ativo');
    await negado(db.doc('usuarios/op').update({ nome: 'X', perfil: 'supervisor' }), 'nome + perfil juntos');
  });
  test('operador NÃO altera perfil/ativo de outro usuário nem lê/lista usuários', async () => {
    const db = env.authenticatedContext('op').firestore();
    await negado(db.doc('usuarios/off').update({ ativo: true }), 'reativar outro');
    await negado(db.doc('usuarios/sup').update({ nome: 'hack' }), 'editar supervisor');
    await negado(db.doc('usuarios/sup').get(), 'ler doc de outro');
    await negado(db.collection('usuarios').get(), 'listar usuários');
    await negado(db.doc('usuarios/op').delete(), 'apagar o próprio doc');
  });
  test('create do próprio doc: só operador ativo com os campos do ensureUsuario', async () => {
    const db = env.authenticatedContext('novo-sup', { email: 'n@x.com' }).firestore();
    const base = { uid: 'novo-sup', nome: 'Novo', email: 'n@x.com', perfil: 'operador', ativo: true, nome_auto: true };
    await negado(db.doc('usuarios/novo-sup').set({ ...base, perfil: 'supervisor' }), 'create como supervisor');
    await negado(db.doc('usuarios/novo-sup').set({ ...base, ativo: false }), 'create com ativo false');
    await negado(db.doc('usuarios/novo-sup').set({ ...base, extra: 1 }), 'create com campo extra');
    await negado(db.doc('usuarios/novo-sup').set({ ...base, uid: 'outro' }), 'create com uid diferente');
    await negado(db.doc('usuarios/novo-sup').set({ ...base, email: 'outro@x.com' }), 'create com e-mail diferente do token');
    await negado(env.authenticatedContext('novo-sup').firestore().doc('usuarios/novo-sup').set(base), 'create com e-mail sem token.email');
    await permitido(env.authenticatedContext('sem-mail').firestore().doc('usuarios/sem-mail').set({ ...base, uid: 'sem-mail', email: '' }), 'create sem e-mail no token com email vazio');
    await env.withSecurityRulesDisabled(async ctx => { await ctx.firestore().doc('usuarios/sem-mail').delete(); });
    await negado(env.authenticatedContext('outra-pessoa').firestore().doc('usuarios/novo-sup').set(base), 'create doc de outro uid');
    await negado(env.unauthenticatedContext().firestore().doc('usuarios/novo-sup').set(base), 'create sem login');
    await permitido(db.doc('usuarios/novo-sup').set(base), 'create como operador ativo (ensureUsuario)');
    const lido = await permitido(db.doc('usuarios/novo-sup').get());
    assert.equal(lido.data().perfil, 'operador');
  });
  test('DB.ensureUsuario real: conta nova vira operador; conta existente é só lida', async () => {
    const { DB } = carregarApp('conta-nova', 'nova@x.com');
    const criado = await permitido(DB.ensureUsuario({ uid: 'conta-nova', email: 'nova@x.com', displayName: null }), 'ensureUsuario novo');
    assert.equal(criado.perfil, 'operador'); assert.equal(criado.ativo, true);
    const existente = await permitido(carregarApp('sup').DB.ensureUsuario({ uid: 'sup', email: 'sup@teste.local' }), 'ensureUsuario existente');
    assert.equal(existente.perfil, 'supervisor');
  });
  test('operador ativo altera só nome/nome_auto do próprio doc (app.js:394)', async () => {
    const { DB } = carregarApp('op');
    await permitido(DB.updateUsuario('op', { nome: 'Operador Teste Completo', nome_auto: false }), 'updateUsuario nome');
    await negado(DB.updateUsuario('op', { nome: 'x'.repeat(121) }), 'nome com 121 caracteres');
    await negado(DB.updateUsuario('op', { nome: 123 }), 'nome não string');
    await permitido(DB.updateUsuario('op', { nome: 'x'.repeat(120) }), 'nome com 120 caracteres');
    await permitido(DB.updateUsuario('op', { nome: 'Operador Teste Completo' }), 'restaura nome');
  });
  test('supervisor gerencia usuários: lista, ativa/desativa, muda perfil, edita nome', async () => {
    const { DB } = carregarApp('sup');
    const lista = await permitido(DB.listUsuarios(), 'listUsuarios');
    assert.ok(lista.length >= 4);
    await permitido(DB.updateUsuario('off', { ativo: true }), 'ativar usuário');
    await permitido(DB.updateUsuario('off', { ativo: false }), 'desativar usuário');
    await permitido(DB.updateUsuario('conta-nova', { nome: 'Fulano', perfil: 'supervisor', nome_auto: false }), 'mudar perfil/nome');
    await permitido(DB.updateUsuario('conta-nova', { perfil: 'operador' }), 'voltar a operador');
    await permitido(DB.getUsuario('op'), 'getUsuario');
    await permitido(env.authenticatedContext('sup').firestore().doc('usuarios/conta-nova').delete(), 'sup apaga doc de usuário');
  });
});

describe('3. Usuário desativado (ativo:false) e conta sem doc', () => {
  for (const uid of ['off', 'offsup']) {
    test(uid + ': lê o próprio doc (para o app deslogar), mas nada mais', async () => {
      const db = env.authenticatedContext(uid).firestore();
      const eu = await permitido(db.doc('usuarios/' + uid).get(), 'ler próprio doc');
      assert.equal(eu.data().ativo, false);
      for (const colecao of ['pacotes', 'devolucoes', 'historico', 'comprovantes', 'roteirizacoes', 'roteirizacoes_resumos']) {
        await negado(db.collection(colecao).get(), 'list ' + colecao);
        await negado(db.doc(colecao + '/SEED1').get(), 'get ' + colecao);
        await negado(db.doc(colecao + '/N1').set({ a: 1 }), 'create ' + colecao);
        await negado(db.doc(colecao + '/SEED1').set({ a: 1 }, { merge: true }), 'update ' + colecao);
        await negado(db.doc(colecao + '/SEED1').delete(), 'delete ' + colecao);
      }
      await negado(db.collection('usuarios').get(), 'listar usuários');
      await negado(db.doc('usuarios/' + uid).update({ ativo: true }), 'reativar a si mesmo');
      await negado(db.doc('usuarios/' + uid).update({ nome: 'Novo nome' }), 'editar o próprio nome estando inativo');
      await negado(db.doc('usuarios/' + uid).update({ perfil: 'supervisor' }), 'virar supervisor');
      await negado(db.doc('usuarios/op').update({ ativo: false }), 'mexer em outro usuário');
    });
  }
  test('desativado não recria o próprio doc para se reativar', async () => {
    await negado(env.authenticatedContext('off').firestore().doc('usuarios/off').set({ ...USUARIOS.off, ativo: true }), 'set ativo true');
  });
  test('conta autenticada sem doc em usuarios: nada além de criar o próprio doc', async () => {
    const db = env.authenticatedContext('sem-doc').firestore();
    await negado(db.doc('pacotes/SEED1').get(), 'get pacotes');
    await negado(db.doc('pacotes/NOVO').set({ a: 1 }), 'create pacotes');
    await negado(db.doc('historico/NOVO').set({ a: 1 }), 'create historico');
  });
});

describe('4. Operador ativo: fluxos diários (código real do app)', () => {
  const op = () => carregarApp('op');
  const operador = { uid: 'op', nome: 'Operador Teste Completo' };

  test('importação de CSV: cria e atualiza pacote + histórico (importarPacote)', async () => {
    const { DB, U } = op();
    const dados = { motorista: 'Fulano', cidade: 'Cidade', rota: 'R1', operador_importacao: 'op', operador_importacao_nome: 'Operador' };
    assert.equal(await permitido(DB.importarPacote('IMP1', dados, 'PENDENTE', { devolucoesAbertas: [] }), 'importar novo'), 'criado');
    assert.equal(await permitido(DB.importarPacote('IMP1', dados, 'INSUCESSO', { devolucoesAbertas: [] }), 'importar existente'), 'atualizado');
    await permitido(DB.upsertPacote('IMP2', { status: U.STATUS.EM_ROTA }), 'upsertPacote');
  });
  test('registro físico (transportadora, comprovante, histórico) e 2ª/3ª tentativas', async () => {
    const { DB, U } = op();
    const extra = { id_pacote: 'FIS1', transportadora: 'LOG SERVIÇOS', motorista: 'Ciclano', data_rota: '2026-12-24', motivo_real: 'Ausente', motivo_sistematico: 'Ausente', cidade: 'Cidade', tentativa_reversao: null, bipado_fisicamente: true, status: U.STATUS.NO_PISO };
    const r1 = await permitido(DB.registrarFisico('FIS1', extra, operador, U.STATUS.EM_ROTA, { id: 'CMP-FIS1' }), 'registrarFisico novo');
    assert.equal(r1.precisa_devolucao, false);
    await permitido(DB.registrarFisico('FIS1', extra, operador, U.STATUS.EM_ROTA, { id: 'CMP-FIS1' }), 'registrarFisico repetido (idempotente)');
    await permitido(DB.registrarTentativa('FIS1', { motorista: 'Beltrano', data_rota: '2026-12-25', transportadora: 'MELI EXTRA', rota: 'R9' }, operador), 'registrarTentativa (2ª)');
    await permitido(DB.registrarFisico('FIS1', extra, operador, null, { id: 'CMP-FIS1b' }), 'registrarFisico 2º insucesso');
    await permitido(DB.registrarTentativa('FIS1', { motorista: 'Beltrano', data_rota: '2026-12-26', transportadora: 'MELI EXTRA' }, operador), 'registrarTentativa (3ª)');
    await permitido(DB.registrarFisico('FIS1', extra, operador, null, { id: 'CMP-FIS1c' }), 'registrarFisico 3º insucesso → devolução');
    const p = await permitido(DB.getPacote('FIS1'));
    assert.equal(p.status, U.STATUS.PARA_DEVOLUCAO);
  });
  test('atualização em lote (setStatus) e histórico manual (addHistorico)', async () => {
    const { DB, U } = op();
    await permitido(DB.setStatus({ id: 'SEED2' }, U.STATUS.ENTREGUE, { operador, tipo: 'atualizacao_lote' }), 'setStatus');
    await permitido(DB.addHistorico({ tipo: 'teste', id_pacote: 'SEED2', operador: 'op' }), 'addHistorico');
    await permitido(DB.addComprovante({ tipo: 'devolucao', pacotes: ['SEED2'], operador: 'op' }), 'addComprovante');
  });
  test('devoluções: criar, incluir, remover pacote, conferir (updateDevolucao)', async () => {
    const { DB, U } = op();
    await permitido(DB.upsertPacote('DV1', { status: U.STATUS.PARA_DEVOLUCAO }), 'seed pacote');
    await permitido(DB.upsertPacote('DV2', { status: U.STATUS.PARA_DEVOLUCAO }), 'seed pacote');
    await permitido(DB.createDevolucao({ id: 'DEV-T1', pacotes: ['DV1'], operador_criacao: 'op' }), 'createDevolucao');
    await permitido(DB.adicionarPacotesDevolucao('DEV-T1', ['DV2'], 'op'), 'adicionarPacotesDevolucao');
    await permitido(DB.removerPacoteDevolucao('DEV-T1', 'DV2', operador), 'removerPacoteDevolucao');
    await permitido(DB.updateDevolucao('DEV-T1', { status: 'conferida', pacotes_conferidos: ['DV1'], pacotes_faltantes: [], operador_conferencia: 'op', conferida_em: new Date() }), 'updateDevolucao (conferir)');
    await permitido(DB.listDevolucoes(), 'listDevolucoes');
    await permitido(DB.getDevolucao('DEV-T1'), 'getDevolucao');
  });
  test('ambulância: criar, conferir (congelar) e finalizar', async () => {
    const { DB, U } = op();
    await permitido(DB.upsertPacote('AM1', { status: U.STATUS.NO_PISO, tentativa_numero: 1 }), 'seed');
    await permitido(DB.upsertPacote('AM2', { status: U.STATUS.NO_PISO, tentativa_numero: 1 }), 'seed');
    const id = await permitido(DB.criarAmbulancia({ nome: 'Amb Teste', motorista: 'Mot', data_saida: '2026-12-27', pacotes: ['AM1', 'AM2'] }, operador), 'criarAmbulancia');
    await permitido(DB.listAmbulancias(), 'listAmbulancias');
    await permitido(DB.congelarAmbulancia(id, ['AM1'], operador, true), 'congelarAmbulancia (1 faltante)');
    await permitido(DB.finalizarAmbulancia(id), 'finalizarAmbulancia');
    assert.equal((await DB.getDevolucao(id)).status, 'expedida');
  });
  test('roteirizador: criar, alterar, congelar e aprovar (cria Ambulância), listar', async () => {
    const { DB, RDB, U } = op();
    await permitido(DB.upsertPacote('RT1', { status: U.STATUS.NO_PISO, tentativa_numero: 1, cidade: 'Cidade' }), 'seed');
    await permitido(DB.upsertPacote('RT2', { status: U.STATUS.NO_PISO, tentativa_numero: 1, cidade: 'Cidade' }), 'seed');
    const dados = { criado_por: 'op', criado_por_nome: 'Operador', pacotes: [{ id: 'RT1', rota: 'R1', cidade: 'Cidade' }, { id: 'RT2', rota: 'R1', cidade: 'Cidade' }], rotas: [{ id: 'R1', cidade: 'Cidade', estado: 'rascunho' }] };
    const id = await permitido(RDB.criar(dados), 'RoteirizadorDB.criar');
    await permitido(RDB.alterar(id, 1, d => { d.rotas[0].nome = 'Rota 1'; return d; }), 'RoteirizadorDB.alterar');
    const congelado = await permitido(RDB.congelar(id, 2, 'R1', { nome: 'Amb RT', motorista: 'Mot', data_saida: '2026-12-27' }), 'RoteirizadorDB.congelar');
    const intencao = congelado.dados.rotas[0].intencao.id;
    await permitido(RDB.aprovar(id, 'R1', intencao), 'RoteirizadorDB.aprovar');
    const lista = await permitido(RDB.listar(), 'RoteirizadorDB.listar');
    assert.ok(lista.itens.length >= 1);
    const snap = await permitido(env.authenticatedContext('op').firestore().doc('roteirizacoes/' + id).get(), 'ler roteirização');
    assert.ok(snap.exists);
  });
  test('roteirizador: cancelar aprovação pendente', async () => {
    const { RDB } = op();
    const dados = { criado_por: 'op', criado_por_nome: 'Operador', pacotes: [{ id: 'RT3', rota: 'R2', cidade: 'Cidade' }], rotas: [{ id: 'R2', cidade: 'Cidade', estado: 'rascunho' }] };
    const id = await permitido(RDB.criar(dados), 'criar');
    await permitido(RDB.congelar(id, 1, 'R2', { nome: 'Amb RT2', motorista: 'Mot', data_saida: '2026-12-27' }), 'congelar');
    const lido = await new Promise((res, rej) => RDB.observar(id, v => res(v), rej));
    await permitido(RDB.cancelar(id, 'R2', lido.dados.rotas[0].intencao.id), 'cancelar');
  });
  test('consultas de leitura de todas as telas', async () => {
    const { DB } = op();
    await permitido(DB.listPacotes(), 'listPacotes');
    await permitido(DB.getPacotes(['SEED1', 'SEED2', 'FIS1']), 'getPacotes (in)');
    await permitido(DB.listHistorico({ limite: 50 }), 'listHistorico');
    await permitido(DB.listHistorico({ tipo: 'registro_fisico' }), 'listHistorico por tipo');
    await permitido(DB.historicoPacote('FIS1'), 'historicoPacote');
    await permitido(DB.operadoresRegistroFisico(['FIS1']), 'operadoresRegistroFisico');
    await permitido(DB.listComprovantes(), 'listComprovantes');
  });
  test('operador NÃO executa ações de supervisor (apagar, limpar, gerenciar)', async () => {
    const { DB, RDB, db } = op();
    await negado(DB.deletePacote('SEED_DEL'), 'deletePacote');
    await negado(DB.deletePacotesByIds(['SEED_DEL']), 'deletePacotesByIds');
    await negado(DB.deleteDevolucao('DEV_SEED'), 'deleteDevolucao');
    await negado(DB.clearCollection('comprovantes'), 'clearCollection comprovantes');
    await negado(db.doc('devolucoes/AMB_SEED').delete(), 'apagar ambulância restrita');
    await negado(db.doc('comprovantes/CMP_SEED').delete(), 'apagar comprovante');
    await negado(db.doc('roteirizacoes/qualquer').delete(), 'apagar roteirização (direto)');
    await negado(db.doc('roteirizacoes_resumos/qualquer').delete(), 'apagar resumo (direto)');
    await assert.rejects(RDB.apagar('qualquer'), /Supervisor/);
  });
  test('regras de formato do roteirizador continuam valendo', async () => {
    const db = env.authenticatedContext('op').firestore();
    await negado(db.doc('roteirizacoes/F1').set({ revisao: 2, payload: '{}' }), 'create com revisao 2');
    await negado(db.doc('roteirizacoes/F1').set({ revisao: 1, payload: '{}', extra: 1 }), 'create com campo extra');
    await permitido(db.doc('roteirizacoes/F1').set({ revisao: 1, payload: '{}' }), 'create válido');
    await negado(db.doc('roteirizacoes/F1').set({ revisao: 1, payload: '{}' }), 'update sem incrementar revisão');
  });
});

describe('5. historico: sem update; delete só do supervisor', () => {
  test('operador e supervisor criam e leem; ninguém altera; operador não apaga', async () => {
    for (const uid of ['op', 'sup']) {
      const db = env.authenticatedContext(uid).firestore();
      await permitido(db.collection('historico').add({ tipo: 'teste', id_pacote: 'X', data_hora: new Date() }), uid + ' cria');
      await permitido(db.doc('historico/EV1').get(), uid + ' lê');
      await negado(db.doc('historico/EV1').update({ tipo: 'adulterado' }), uid + ' update');
      await negado(db.doc('historico/EV1').set({ tipo: 'adulterado' }, { merge: true }), uid + ' set merge');
    }
    await negado(env.authenticatedContext('op').firestore().doc('historico/EV1').delete(), 'operador delete');
  });
  test('operador NEGADO: DB.deleteHistorico (lixeira), deleteHistoricoByIds (Gerenciamento) e clearCollection("historico") (Limpeza total)', async () => {
    const { DB } = carregarApp('op');
    await negado(DB.deleteHistorico('EV1'), 'deleteHistorico (operador)');
    await negado(DB.deleteHistoricoByIds(['EV1']), 'deleteHistoricoByIds (operador)');
    await negado(DB.clearCollection('historico'), 'clearCollection historico (operador)');
    await negado(carregarApp('off').DB.deleteHistorico('EV1'), 'deleteHistorico (desativado)');
    await negado(carregarApp('offsup').DB.clearCollection('historico'), 'clearCollection (supervisor desativado)');
    assert.ok((await env.authenticatedContext('sup').firestore().doc('historico/EV1').get()).exists, 'EV1 deve continuar existindo');
  });
  test('supervisor PERMITIDO: lixeira, excluir histórico selecionado e Limpeza total completa', async () => {
    await env.withSecurityRulesDisabled(async ctx => { for (const i of ['A', 'B', 'C']) await ctx.firestore().doc('historico/DEL_' + i).set({ tipo: 'x' }); });
    const { DB } = carregarApp('sup');
    await permitido(DB.deleteHistorico('DEL_A'), 'deleteHistorico (supervisor)');
    await permitido(DB.deleteHistoricoByIds(['DEL_B', 'DEL_C']), 'deleteHistoricoByIds (supervisor)');
    await permitido(DB.addHistorico({ tipo: 'exclusao', id_pacote: null, operador: 'sup', detalhes: { alvo: 'historico', id: 'DEL_A' } }), 'registro da própria exclusão');
    // sequência exata da Limpeza total (gerenciamento.js:394-399 + registro limpeza_total)
    await permitido(DB.clearCollection('pacotes'), 'limpeza: pacotes');
    await permitido(DB.clearCollection('devolucoes', true), 'limpeza: devolucoes');
    await permitido(DB.clearCollection('comprovantes'), 'limpeza: comprovantes');
    await permitido(DB.clearCollection('historico'), 'limpeza: historico');
    await permitido(DB.addHistorico({ tipo: 'limpeza_total', operador: 'sup', operador_nome: 'Sup' }), 'registro limpeza_total');
    const restante = await env.authenticatedContext('sup').firestore().collection('historico').get();
    assert.equal(restante.size, 1);
  });
  test('o código do app não atualiza historico (nenhum update/set com merge em historico)', () => {
    const arquivos = [];
    const varrer = dir => fs.readdirSync(dir, { withFileTypes: true }).forEach(e => { const p = path.join(dir, e.name); e.isDirectory() ? varrer(p) : p.endsWith('.js') && arquivos.push(p); });
    varrer(path.join(raiz, 'js'));
    const achados = [];
    for (const arq of arquivos) {
      const linhas = fs.readFileSync(arq, 'utf8').split('\n');
      linhas.forEach((linha, i) => {
        if (/historico\(\)\.doc\([^)]*\)\.(update|set)\(/.test(linha) || /historico[^\n]*\.update\(/.test(linha)) achados.push(path.relative(raiz, arq) + ':' + (i + 1));
      });
    }
    assert.deepEqual(achados, []);
  });
});

describe('6. Supervisor: operações de gerenciamento', () => {
  test('apaga pacotes (com evento de exclusão no histórico), devoluções, ambulâncias, comprovantes e roteirizações', async () => {
    const { DB, RDB, db } = carregarApp('sup');
    await permitido(DB.deletePacotesByIds(['SEED_DEL']), 'deletePacotesByIds');
    await permitido(DB.upsertPacote('DEL2', { status: 'Em Rota' }), 'seed');
    await permitido(DB.deletePacote('DEL2'), 'deletePacote');
    await permitido(DB.deleteDevolucao('DEV_SEED'), 'deleteDevolucao');
    await permitido(DB.deleteDevolucao('AMB_SEED'), 'deleteDevolucao ambulância restrita');
    await permitido(db.doc('comprovantes/CMP_SEED').delete(), 'apagar comprovante');
    const id = await permitido(RDB.criar({ criado_por: 'sup', criado_por_nome: 'Sup', pacotes: [], rotas: [] }), 'criar roteirização');
    await permitido(RDB.apagar(id), 'RoteirizadorDB.apagar');
    const lista = await permitido(RDB.listar(), 'listar');
    assert.ok(!lista.itens.some(i => i.id === id));
  });
  test('limpeza total (clearCollection) de pacotes, devoluções e comprovantes', async () => {
    const { DB } = carregarApp('sup');
    await permitido(DB.clearCollection('pacotes'), 'clearCollection pacotes');
    await permitido(DB.clearCollection('devolucoes', true), 'clearCollection devolucoes');
    await permitido(DB.clearCollection('comprovantes'), 'clearCollection comprovantes');
  });
  test('supervisor também lê tudo e escreve como operador', async () => {
    const { DB } = carregarApp('sup');
    await permitido(DB.importarPacote('SUP1', { motorista: 'M' }, 'PENDENTE', { devolucoesAbertas: [] }), 'importar');
    await permitido(DB.listHistorico({ limite: 10 }), 'listHistorico');
  });
});
