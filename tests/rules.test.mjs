// Testes das regras do Firestore (emulador). Executa o db.js e o roteirizador-db.js REAIS
// do app contra as regras, com contas "operador", "supervisor", "desativado" etc.
// Uso: npm run test:rules   (usa tests/run-rules.mjs, que sobe o emulador)
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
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
  offsup: { uid: 'offsup', nome: 'Supervisor Desativado', email: 'offsup@teste.local', perfil: 'supervisor', ativo: false },
  desconhecido: { uid: 'desconhecido', nome: 'Perfil Desconhecido', email: 'desconhecido@teste.local', perfil: 'desconhecido', ativo: true },
  leitor: { uid: 'leitor', nome: 'Leitor Teste', email: 'leitor@teste.local', perfil: 'leitor', ativo: true }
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
    await db.doc('controle_indice/estado').set({ revisao: 0 });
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
  test('perfil desconhecido não acessa dados nem altera o próprio perfil', async () => {
    for (const uid of ['desconhecido']) {
      const db = env.authenticatedContext(uid).firestore();
      await permitido(db.doc('usuarios/' + uid).get());
      for (const colecao of ['pacotes', 'devolucoes', 'historico', 'comprovantes', 'roteirizacoes', 'roteirizacoes_resumos']) {
        await negado(db.collection(colecao).get(), uid + ' list ' + colecao);
        await negado(db.doc(colecao + '/N1').set({ a: 1 }), uid + ' create ' + colecao);
      }
      await negado(db.doc('usuarios/' + uid).update({ perfil: 'operador' }), uid + ' escalada');
    }
  });
  test('Leitor ativo lê inventário, listas e histórico, mas não altera dados', async () => {
    const db = env.authenticatedContext('leitor').firestore();
    for (const [colecao, id] of [['pacotes', 'SEED1'], ['devolucoes', 'DEV_SEED'], ['historico', 'EV1']]) {
      await permitido(db.collection(colecao).get(), 'leitor list ' + colecao);
      await permitido(db.doc(colecao + '/' + id).get(), 'leitor get ' + colecao);
      await negado(db.doc(colecao + '/N1').set({ a: 1 }), 'leitor create ' + colecao);
      await negado(db.doc(colecao + '/' + id).set({ a: 1 }, { merge: true }), 'leitor update ' + colecao);
      await negado(db.doc(colecao + '/' + id).delete(), 'leitor delete ' + colecao);
    }
    for (const colecao of ['comprovantes', 'roteirizacoes', 'roteirizacoes_resumos']) {
      await negado(db.collection(colecao).get(), 'leitor list ' + colecao);
      await negado(db.doc(colecao + '/N1').set({ a: 1 }), 'leitor create ' + colecao);
    }
    await negado(db.doc('usuarios/leitor').update({ perfil: 'operador' }), 'leitor escalada');
  });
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

async function semear(prefixo, quantidade, status = 'Pacote No Piso') {
  const ids = Array.from({ length: quantidade }, (_, i) => prefixo + String(i).padStart(4, '0'));
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (let i = 0; i < ids.length; i += 400) {
      const lote = db.batch();
      ids.slice(i, i + 400).forEach(id => lote.set(db.doc('pacotes/' + id), { status, motorista: 'M', cidade: 'Teste' }));
      await lote.commit();
    }
  });
  return ids;
}
const lerSemRegras = async caminho => {
  let dados;
  await env.withSecurityRulesDisabled(async ctx => { const s = await ctx.firestore().doc(caminho).get(); dados = s.exists ? s.data() : null; });
  return dados;
};
const codigoErro = async promessa => { try { await promessa; } catch (e) { return e; } assert.fail('deveria falhar'); };

describe('7. Devoluções em lotes com índice (Operador e Supervisor)', () => {
  const operador = { uid: 'op', nome: 'Operador Teste' };
  test('lista de 124 pacotes: criada, ampliada e reduzida em lotes com índice, revisão e controle coerentes', async () => {
    const { DB } = carregarApp('op');
    const TAM = DB.TAM_LOTE;
    const antes = (await lerSemRegras('controle_indice/estado')).revisao;
    const ids = await semear('L7A', 124);
    await permitido(DB.createDevolucao({ id: 'DEV-124', pacotes: ids, operador_criacao: 'op' }), 'criar lista de 124');
    const lotes = Math.ceil(124 / TAM);
    let grupo = await lerSemRegras('devolucoes/DEV-124');
    assert.equal(grupo.pacotes.length, 124);
    assert.equal(grupo.revisao, lotes);
    assert.equal((await lerSemRegras('controle_indice/estado')).revisao, antes + lotes);
    for (const id of ids) assert.deepEqual((await lerSemRegras('indice/' + id)).grupos, ['DEV-124']);
    for (const id of ids.slice(0, 3)) assert.equal((await lerSemRegras('pacotes/' + id)).reserva_ativa.id, 'DEV-124');

    const mais = await semear('L7B', 45);
    await permitido(DB.adicionarPacotesDevolucao('DEV-124', mais, 'op'), 'incluir 45 pacotes');
    grupo = await lerSemRegras('devolucoes/DEV-124');
    assert.equal(grupo.pacotes.length, 169);
    const tirar = ids.slice(0, 50);
    const removidos = await permitido(DB.removerPacotesDevolucao('DEV-124', tirar, operador), 'remover 50 pacotes');
    assert.equal(removidos.length, 50);
    grupo = await lerSemRegras('devolucoes/DEV-124');
    assert.equal(grupo.pacotes.length, 119);
    for (const id of tirar) {
      assert.deepEqual((await lerSemRegras('indice/' + id)).grupos, []);
      const p = await lerSemRegras('pacotes/' + id);
      assert.equal(p.status, 'Pacote No Piso');
      assert.equal(p.reserva_ativa, null);
    }
    await permitido(DB.removerPacoteDevolucao('DEV-124', mais[0], operador), 'remover um pacote');
    assert.equal((await lerSemRegras('devolucoes/DEV-124')).pacotes.length, 118);
  });

  test('Supervisor também cria, inclui, remove e conclui; pacote em lista aberta não entra em outra', async () => {
    const { DB } = carregarApp('sup');
    const ids = await semear('L7S', 30);
    await permitido(DB.createDevolucao({ id: 'DEV-SUP', pacotes: ids, operador_criacao: 'sup' }), 'criar');
    const conflito = await codigoErro(DB.createDevolucao({ id: 'DEV-SUP2', pacotes: [ids[0]], operador_criacao: 'sup' }));
    assert.match(String(conflito.message), /já pertence à devolução aberta DEV-SUP/);
    await permitido(DB.removerPacotesDevolucao('DEV-SUP', ids.slice(0, 5), { uid: 'sup', nome: 'Sup' }), 'remover');
    const r = await permitido(DB.conferirDevolucao('DEV-SUP', ids.slice(5, 20), { uid: 'sup', nome: 'Sup' }), 'conferir');
    assert.equal(r.faltantes.length, 10);
    const grupo = await lerSemRegras('devolucoes/DEV-SUP');
    assert.equal(grupo.status, 'conferida_com_faltantes');
    assert.equal((await lerSemRegras('pacotes/' + ids[6])).status, 'Pacote Devolvido');
    assert.equal((await lerSemRegras('pacotes/' + ids[25])).status, 'Aguardando Devolução 2ª Tentativa');
    await permitido(DB.createDevolucao({ id: 'DEV-SUP3', pacotes: [ids[0]], operador_criacao: 'sup' }), 'pacote removido pode entrar em nova lista');
  });

  test('regras recusam composição sem índice, índice sem grupo, revisão/controle ausentes e lote acima do limite', async () => {
    const { DB } = carregarApp('op');
    const ids = await semear('L7R', 4 + DB.TAM_LOTE + 1);
    const db = env.authenticatedContext('op').firestore();
    const grupo = (g, extra) => ({ id: g, status: 'aberta', criada_em: new Date(), conferida_em: null, operador_criacao: 'op', operador_conferencia: null, pacotes: [ids[0]], pacotes_conferidos: [], pacotes_faltantes: [], revisao: 1, ultimo_lote: [ids[0]], tipo_alteracao: 'adicionar', ...extra });
    // grupo sem índice
    await negado(db.doc('devolucoes/R1').set(grupo('R1')), 'grupo sem índice');
    // índice sozinho
    await negado(db.doc('indice/' + ids[0]).set({ grupos: ['R1'], grupo_alterado: 'R1' }), 'índice sozinho (grupo inexistente)');
    // índice sozinho sobre grupo existente
    await permitido(DB.createDevolucao({ id: 'R-OK', pacotes: [ids[1]], operador_criacao: 'op' }), 'lista válida');
    await negado(db.doc('indice/' + ids[2]).set({ grupos: ['R-OK'], grupo_alterado: 'R-OK' }), 'índice sozinho em grupo existente');
    await negado(db.doc('indice/' + ids[1]).set({ grupos: [], grupo_alterado: 'R-OK' }), 'apagar vínculo no índice sozinho');
    await negado(db.doc('indice/' + ids[1]).delete(), 'apagar índice (operador)');
    // grupo + índice, sem controle
    let lote = db.batch();
    lote.set(db.doc('devolucoes/R2'), grupo('R2'));
    lote.set(db.doc('indice/' + ids[0]), { grupos: ['R2'], grupo_alterado: 'R2' });
    await negado(lote.commit(), 'sem avançar o controle');
    // grupo + índice + controle, mas revisão errada
    const rev = (await lerSemRegras('controle_indice/estado')).revisao;
    lote = db.batch();
    lote.set(db.doc('devolucoes/R2'), grupo('R2', { revisao: 5 }));
    lote.set(db.doc('indice/' + ids[0]), { grupos: ['R2'], grupo_alterado: 'R2' });
    lote.update(db.doc('controle_indice/estado'), { revisao: rev + 1 });
    await negado(lote.commit(), 'revisão inicial diferente de 1');
    // controle saltando duas revisões
    lote = db.batch();
    lote.set(db.doc('devolucoes/R3'), grupo('R3', { pacotes: [ids[3]], ultimo_lote: [ids[3]] }));
    lote.set(db.doc('indice/' + ids[3]), { grupos: ['R3'], grupo_alterado: 'R3' });
    lote.update(db.doc('controle_indice/estado'), { revisao: rev + 50 });
    await negado(lote.commit(), 'controle com salto');
    // lote maior que o limite
    const grande = ids.slice(0, DB.TAM_LOTE + 1);
    lote = db.batch();
    lote.set(db.doc('devolucoes/R4'), grupo('R4', { pacotes: grande, ultimo_lote: grande }));
    grande.forEach(id => lote.set(db.doc('indice/' + id), { grupos: ['R4'], grupo_alterado: 'R4' }));
    lote.update(db.doc('controle_indice/estado'), { revisao: rev + 1 });
    await negado(lote.commit(), 'lote acima do limite');
    // edição direta de pacotes numa lista aberta
    await negado(db.doc('devolucoes/R-OK').update({ pacotes: [ids[1], ids[2]] }), 'incluir pacote sem metadados');
    await negado(db.doc('devolucoes/R-OK').update({ pacotes: [] }), 'esvaziar lista');
    await negado(db.doc('devolucoes/R-OK').update({ status: 'conferida' , pacotes: [] }), 'concluir esvaziando');
    // índice de lista aberta de outro grupo não pode ser tomado
    lote = db.batch();
    lote.set(db.doc('devolucoes/R5'), grupo('R5', { pacotes: [ids[1]], ultimo_lote: [ids[1]] }));
    lote.set(db.doc('indice/' + ids[1]), { grupos: ['R5'], grupo_alterado: 'R5' });
    lote.update(db.doc('controle_indice/estado'), { revisao: rev + 1 });
    await negado(lote.commit(), 'tomar pacote de lista aberta');
    await negado(db.doc('controle_indice/estado').update({ revisao: rev + 5 }), 'controle com salto');
    await negado(db.doc('controle_indice/estado').delete(), 'apagar controle');
  });

  test('devolução concluída nunca é reaberta nem ampliada; Ambulância não troca de composição', async () => {
    const { DB } = carregarApp('op');
    const ids = await semear('L7C', 6);
    await permitido(DB.createDevolucao({ id: 'DEV-FECH', pacotes: ids.slice(0, 3), operador_criacao: 'op' }), 'criar');
    await permitido(DB.conferirDevolucao('DEV-FECH', ids.slice(0, 3), operador), 'conferir');
    const db = env.authenticatedContext('op').firestore();
    await negado(db.doc('devolucoes/DEV-FECH').update({ status: 'aberta' }), 'reabrir');
    await negado(db.doc('devolucoes/DEV-FECH').update({ status: 'aberta', pacotes_conferidos: [] }), 'reabrir limpando conferidos');
    const erro = await codigoErro(DB.adicionarPacotesDevolucao('DEV-FECH', [ids[3]], 'op'));
    assert.equal(erro.codigo, 'DEVOLUCAO_FECHADA');
    const rev = (await lerSemRegras('controle_indice/estado')).revisao;
    const lote = db.batch();
    lote.update(db.doc('devolucoes/DEV-FECH'), { pacotes: [...ids.slice(0, 3), ids[3]], revisao: 2, ultimo_lote: [ids[3]], tipo_alteracao: 'adicionar' });
    lote.set(db.doc('indice/' + ids[3]), { grupos: ['DEV-FECH'], grupo_alterado: 'DEV-FECH' });
    lote.update(db.doc('controle_indice/estado'), { revisao: rev + 1 });
    await negado(lote.commit(), 'ampliar lista concluída');
    // Ambulância
    await permitido(DB.criarAmbulancia({ id: 'AMB-OP', nome: 'Rota', motorista: 'Fulano', data_saida: '2026-12-28', pacotes: [ids[4], ids[5]] }, operador), 'criar ambulância');
    await negado(db.doc('devolucoes/AMB-OP').update({ itens: [{ id: ids[4], status_anterior: 'Pacote No Piso' }] }), 'trocar itens');
    await negado(db.doc('devolucoes/AMB-X').set({ tipo: 'ambulancia', exclusao_restrita: true, nome: 'x', motorista: 'y', data_saida: '2026-12-28', status: 'aguardando_retirada', itens: [], extra: 1 }), 'campo extra na Ambulância');
  });
});

describe('8. Leitor: só confere listas já criadas', () => {
  const operador = { uid: 'op', nome: 'Operador Teste' };
  const leitorInfo = { uid: 'leitor', nome: 'Leitor Teste' };

  test('Leitor confere Devolução (mesmo código do app), gera comprovante e histórico fica completo', async () => {
    const op = carregarApp('op');
    const ids = await semear('L8A', 30);
    await permitido(op.DB.createDevolucao({ id: 'DEV-LEI', pacotes: ids, operador_criacao: 'op' }), 'operador cria');
    const { DB } = carregarApp('leitor');
    const resposta = await permitido(DB.conferirDevolucao('DEV-LEI', ids.slice(0, 22), leitorInfo), 'Leitor confere');
    assert.equal(resposta.faltantes.length, 8);
    const grupo = await lerSemRegras('devolucoes/DEV-LEI');
    assert.equal(grupo.status, 'conferida_com_faltantes');
    assert.equal(grupo.operador_conferencia, 'leitor');
    assert.equal(grupo.pacotes_conferidos.length, 22);
    assert.equal((await lerSemRegras('pacotes/' + ids[0])).status, 'Pacote Devolvido');
    assert.equal((await lerSemRegras('pacotes/' + ids[29])).status, 'Aguardando Devolução 2ª Tentativa');
    const eventos = await lerSemRegras('historico/' + resposta.conferencia_id + '_' + ids[3]);
    assert.equal(eventos.operador, 'leitor');
    // comprovante: só da própria lista conferida
    await permitido(DB.addComprovante({ tipo: 'devolucao', pacotes: grupo.pacotes_conferidos, operador: 'leitor', devolucao_id: 'DEV-LEI' }), 'comprovante do Leitor');
    const db = env.authenticatedContext('leitor').firestore();
    await negado(db.doc('comprovantes/CMP-FALSO1').set({ id: 'CMP-FALSO1', emitido_em: new Date(), tipo: 'devolucao', pacotes: ids.slice(0, 2), operador: 'leitor', devolucao_id: 'DEV-LEI' }), 'comprovante com data do cliente / pacotes diferentes');
    await negado(DB.addComprovante({ tipo: 'devolucao', pacotes: ids.slice(0, 22), operador: 'leitor', devolucao_id: 'DEV-INEXISTENTE' }), 'comprovante de lista inexistente');
    await negado(DB.addComprovante({ tipo: 'devolucao', pacotes: ['X'], operador: 'op', devolucao_id: 'DEV-LEI' }), 'comprovante em nome de outro');
    await negado(DB.addComprovante({ tipo: 'manual', pacotes: [], operador: 'leitor' }), 'comprovante genérico');
    await negado(db.doc('comprovantes/CMP-SEED').delete(), 'apagar comprovante');
  });

  test('Leitor NÃO cria lista, NÃO altera composição nem escreve fora da conferência (regras, sem depender da tela)', async () => {
    const op = carregarApp('op');
    const ids = await semear('L8B', 8);
    const outro = await semear('L8X', 3);
    const livre = await semear('L8F', 2);
    await permitido(op.DB.createDevolucao({ id: 'DEV-NEG', pacotes: ids, operador_criacao: 'op' }), 'operador cria');
    await permitido(op.DB.createDevolucao({ id: 'DEV-NEG2', pacotes: outro, operador_criacao: 'op' }), 'operador cria outra');
    const { DB } = carregarApp('leitor');
    const db = env.authenticatedContext('leitor').firestore();
    const rev = (await lerSemRegras('controle_indice/estado')).revisao;
    const g = { id: 'LEI-NOVA', status: 'aberta', criada_em: new Date(), conferida_em: null, operador_criacao: 'leitor', operador_conferencia: null, pacotes: [], pacotes_conferidos: [], pacotes_faltantes: [], revisao: 1, ultimo_lote: [], tipo_alteracao: 'adicionar' };
    await negado(DB.createDevolucao({ id: 'LEI-NOVA', pacotes: [livre[0]], operador_criacao: 'leitor' }), 'criar devolução pelo app');
    await negado(db.doc('devolucoes/LEI-NOVA').set(g), 'criar devolução (raw, vazia)');
    await negado(DB.adicionarPacotesDevolucao('DEV-NEG', [livre[1]], 'leitor'), 'incluir pacote');
    await negado(DB.removerPacotesDevolucao('DEV-NEG', [ids[0]], leitorInfo), 'remover pacote');
    await negado(db.doc('devolucoes/DEV-NEG').update({ pacotes: ids.slice(1) }), 'alterar pacotes direto');
    await negado(db.doc('devolucoes/DEV-NEG').update({ pacotes: ids.slice(1), revisao: 2, ultimo_lote: [ids[0]], tipo_alteracao: 'remover' }), 'alterar pacotes com metadados');
    await negado(db.doc('devolucoes/DEV-NEG').update({ status: 'conferida', pacotes_conferidos: ids, pacotes_faltantes: [], conferida_em: new Date(), operador_conferencia: 'leitor' }), 'fechar sem conferência');
    await negado(db.doc('devolucoes/DEV-NEG').update({ status: 'conferida', conferencia_id: 'NAO-EXISTE' }), 'fechar com conferência inexistente');
    await negado(db.doc('devolucoes/DEV-NEG').delete(), 'apagar lista');
    await negado(db.doc('indice/' + outro[0]).set({ grupos: ['DEV-NEG'], grupo_alterado: 'DEV-NEG' }), 'escrever índice');
    await negado(db.doc('indice/' + ids[0]).delete(), 'apagar índice');
    await negado(db.doc('controle_indice/estado').update({ revisao: rev + 1 }), 'mexer no controle');
    await negado(db.doc('pacotes/' + ids[0]).update({ status: 'Pacote Devolvido', reserva_ativa: null }), 'mudar pacote sem conferência');
    await negado(db.doc('pacotes/' + outro[1]).update({ status: 'Pacote No Piso', motorista: 'X' }), 'mudar dado do pacote');
    await negado(db.doc('pacotes/NOVO-LEI').set({ status: 'Em Rota' }), 'criar pacote');
    await negado(db.doc('pacotes/' + ids[0]).delete(), 'apagar pacote');
    await negado(db.doc('historico/EV-LEI').set({ tipo: 'devolucao', id_pacote: ids[0], operador: 'leitor', data_hora: new Date() }), 'histórico solto');
    await negado(DB.setStatus({ id: livre[0], status: 'Pacote No Piso' }, 'Pacote Devolvido', { operador: 'leitor', tipo: 'atualizacao_lote' }), 'setStatus');
    await negado(DB.criarAmbulancia({ id: 'AMB-LEI', nome: 'N', motorista: 'M', data_saida: '2026-12-28', pacotes: [livre[1]] }, leitorInfo), 'criar Ambulância');
    await negado(DB.importarPacote('LEI-IMP-NOVO', { motorista: 'x' }, 'PENDENTE', { devolucoesAbertas: [] }), 'importar');
    // conferência com dados de outra pessoa ou lista diferente
    const dadosNeg = await lerSemRegras('devolucoes/DEV-NEG');
    const lista = dadosNeg.pacotes;
    const job = { grupo: 'DEV-NEG', operador: 'leitor', status: 'processando', revisao: dadosNeg.revisao, pacotes: lista, conferidos: [], processados: [], ultimo_pacote: '' };
    await negado(db.doc('conferencias/J-FALSO1').set({ ...job, operador: 'op' }), 'conferência em nome de outro');
    await negado(db.doc('conferencias/J-FALSO2').set({ ...job, pacotes: lista.slice(1) }), 'conferência com lista diferente');
    await negado(db.doc('conferencias/J-FALSO3').set({ ...job, conferidos: ['NAO-ESTA'] }), 'conferido fora da lista');
    await negado(db.doc('conferencias/J-FALSO4').set({ ...job, processados: [lista[0]] }), 'conferência já com processados');
    // processar pacote fora da lista / de outra devolução usando uma conferência legítima
    await permitido(db.doc('conferencias/J-LEI').set(job), 'conferência legítima');
    const lote = db.batch();
    lote.update(db.doc('conferencias/J-LEI'), { processados: [outro[0]], ultimo_pacote: outro[0] });
    lote.update(db.doc('pacotes/' + outro[0]), { status: 'Pacote Devolvido', reserva_ativa: null, devolucao_id: 'DEV-NEG', ultima_conferencia: 'J-LEI', atualizado_em: new Date() });
    await negado(lote.commit(), 'processar pacote de outra lista');
    const lote2 = db.batch();
    lote2.update(db.doc('conferencias/J-LEI'), { processados: [lista[0]], ultimo_pacote: lista[0] });
    lote2.update(db.doc('pacotes/' + lista[0]), { status: 'Pacote Devolvido', reserva_ativa: null, devolucao_id: 'DEV-NEG', ultima_conferencia: 'J-LEI', atualizado_em: new Date(), motorista: 'ALTERADO' });
    await negado(lote2.commit(), 'processar pacote alterando outro campo');
    // nada foi alterado
    const grupo = await lerSemRegras('devolucoes/DEV-NEG');
    assert.equal(grupo.status, 'aberta');
    assert.equal(grupo.pacotes.length, 8);
  });

  test('Leitor confere Ambulância (congelar, processar, expedir) e não altera a composição', async () => {
    const op = carregarApp('op');
    const ids = await semear('L8C', 5, 'Em Rota');
    await permitido(op.DB.criarAmbulancia({ id: 'AMB-LEI2', nome: 'Rota Leitor', motorista: 'Beltrano', data_saida: '2026-12-29', pacotes: ids }, { uid: 'op', nome: 'Operador Teste' }), 'operador cria Ambulância');
    const { DB } = carregarApp('leitor');
    const db = env.authenticatedContext('leitor').firestore();
    await negado(db.doc('devolucoes/AMB-LEI2').update({ itens: [] }), 'esvaziar itens');
    await negado(db.doc('devolucoes/AMB-LEI2').update({ status: 'expedida' }), 'expedir sem conferir');
    await permitido(DB.congelarAmbulancia('AMB-LEI2', ids.slice(0, 4), leitorInfo, true), 'congelar com 1 faltante');
    await negado(db.doc('devolucoes/AMB-LEI2').update({ itens: [], pacotes_conferidos: [] }), 'trocar itens depois de congelar');
    await permitido(DB.finalizarAmbulancia('AMB-LEI2'), 'finalizar');
    const amb = await lerSemRegras('devolucoes/AMB-LEI2');
    assert.equal(amb.status, 'expedida');
    assert.equal(amb.processados.length, 5);
    const exp = await lerSemRegras('pacotes/' + ids[0]);
    assert.equal(exp.motorista, 'Beltrano');
    assert.equal(exp.reserva_ativa, null);
    const falt = await lerSemRegras('pacotes/' + ids[4]);
    assert.equal(falt.status, 'Em Rota');
    assert.equal(falt.pacote_faltante, true);
    assert.equal((await lerSemRegras('historico/amb_AMB-LEI2_' + ids[0])).operador, 'leitor');
    // sem reserva ou fora da Ambulância: negado
    await negado(db.doc('pacotes/SEED2').update({ pacote_faltante: true, reserva_ativa: null, atualizado_em: new Date() }), 'marcar faltante de pacote qualquer');
  });

  test('Leitor falha com segurança se a devolução já foi concluída por outra pessoa', async () => {
    const op = carregarApp('op');
    const ids = await semear('L8D', 6);
    await permitido(op.DB.createDevolucao({ id: 'DEV-LEI-C', pacotes: ids, operador_criacao: 'op' }), 'cria');
    await permitido(op.DB.conferirDevolucao('DEV-LEI-C', ids, { uid: 'op', nome: 'Op' }), 'operador conclui antes');
    const { DB } = carregarApp('leitor');
    const erro = await codigoErro(DB.conferirDevolucao('DEV-LEI-C', ids.slice(0, 2), leitorInfo));
    assert.match(String(erro.message), /já foi concluída/);
    assert.equal((await lerSemRegras('devolucoes/DEV-LEI-C')).pacotes_faltantes.length, 0);
  });
});

describe('9. Conclusão concorrente durante gravação em lotes', () => {
  test('pacotes restantes não entram na devolução concluída; nova devolução é criada com eles', async () => {
    const A = carregarApp('op');
    const TAM = A.DB.TAM_LOTE;
    const total = TAM * 3 + 5;
    const ids = await semear('L9A', total);
    const primeiro = ids.slice(0, TAM);
    await permitido(A.DB.createDevolucao({ id: 'DEV-CONC', pacotes: primeiro, operador_criacao: 'op' }), 'lote inicial');
    // simula: depois do 1º lote da inclusão, outra pessoa conclui
    const originais = A.db.runTransaction.bind(A.db);
    let chamadas = 0;
    A.db.runTransaction = async (fn, opcoes) => {
      const r = await originais(fn, opcoes);
      chamadas++;
      if (chamadas === 1) {
        const B = carregarApp('sup');
        await B.DB.conferirDevolucao('DEV-CONC', primeiro.concat(ids.slice(TAM, TAM + 1)), { uid: 'sup', nome: 'Sup' });
      }
      return r;
    };
    const erro = await codigoErro(A.DB.adicionarPacotesDevolucao('DEV-CONC', ids.slice(TAM), 'op'));
    A.db.runTransaction = originais;
    assert.equal(erro.codigo, 'DEVOLUCAO_FECHADA');
    assert.equal(erro.adicionados.length, TAM);
    assert.equal(erro.restantes.length, total - 2 * TAM);
    const grupo = await lerSemRegras('devolucoes/DEV-CONC');
    assert.ok(grupo.status.startsWith('conferida'));
    assert.equal(grupo.pacotes.length, 2 * TAM);
    const nunca = erro.restantes[0];
    assert.equal((await lerSemRegras('pacotes/' + nunca)).reserva_ativa, undefined);
    assert.equal(await lerSemRegras('indice/' + nunca), null);
    // oferta aceita: nova devolução com os restantes
    const C = carregarApp('op');
    await permitido(C.DB.createDevolucao({ pacotes: erro.restantes, operador_criacao: 'op' }), 'nova devolução com os restantes');
    const db = env.authenticatedContext('op').firestore();
    // a devolução concluída continua concluída
    assert.ok((await lerSemRegras('devolucoes/DEV-CONC')).status.startsWith('conferida'));
    await negado(db.doc('devolucoes/DEV-CONC').update({ status: 'aberta' }), 'reabrir');
  });

  test('conferência em andamento é interrompida se a composição mudar (revisão)', async () => {
    const A = carregarApp('op');
    const ids = await semear('L9B', 6);
    await permitido(A.DB.createDevolucao({ id: 'DEV-REV', pacotes: ids.slice(0, 4), operador_criacao: 'op' }), 'cria');
    const originais = A.db.runTransaction.bind(A.db);
    let n = 0;
    A.db.runTransaction = async (fn, o) => {
      const r = await originais(fn, o);
      n++;
      if (n === 1) { const B = carregarApp('sup'); await B.DB.adicionarPacotesDevolucao('DEV-REV', ids.slice(4), 'sup'); }
      return r;
    };
    const erro = await codigoErro(A.DB.conferirDevolucao('DEV-REV', ids.slice(0, 4), { uid: 'op', nome: 'Op' }));
    A.db.runTransaction = originais;
    assert.match(String(erro.message), /composição mudou|permission|insufficient/i);
    assert.equal((await lerSemRegras('devolucoes/DEV-REV')).status, 'aberta');
  });
});

describe('10. Limpeza e exclusão mantêm o índice', () => {
  test('Supervisor apaga pacotes (e seus índices) e limpa índice/conferências; Operador não', async () => {
    const op = carregarApp('op');
    await negado(op.DB.clearCollection('indice'), 'operador limpa índice');
    await negado(op.DB.clearCollection('conferencias'), 'operador limpa conferências');
    const ids = await semear('L10', 3);
    await permitido(op.DB.createDevolucao({ id: 'DEV-LIMPA', pacotes: [ids[0]], operador_criacao: 'op' }), 'cria');
    const sup = carregarApp('sup');
    await assert.rejects(sup.DB.deletePacotesByIds([ids[0]]), /pertence à devolução aberta/);
    await permitido(sup.DB.deletePacotesByIds([ids[1]]), 'apagar pacote avulso');
    await permitido(sup.DB.conferirDevolucao('DEV-LIMPA', [ids[0]], { uid: 'sup', nome: 'Sup' }), 'conferir');
    await permitido(sup.DB.deletePacotesByIds([ids[0]]), 'apagar pacote de lista concluída');
    assert.equal(await lerSemRegras('indice/' + ids[0]), null);
    assert.ok((await sup.DB.col.indice().get()).size > 0);
    await permitido(sup.DB.clearCollection('indice'), 'supervisor limpa índice');
    await permitido(sup.DB.clearCollection('conferencias'), 'supervisor limpa conferências');
    assert.equal((await sup.DB.col.indice().get()).size, 0);
    const estado = await lerSemRegras('controle_indice/estado');
    assert.ok(estado && typeof estado.revisao === 'number');
  });
});



describe('11. Nome amigável das devoluções (DEV, DEV2, DEV3 + data) com contador diário', () => {
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [a, m, d] = dia.split('-');
  const esperado = n => (n > 1 ? 'DEV' + n : 'DEV') + '-' + d + '/' + m + '/' + a;

  test('numeração sequencial, sem duplicar em criações simultâneas; ids técnicos sem "/"', async () => {
    await env.withSecurityRulesDisabled(async ctx => { await ctx.firestore().doc('contadores_devolucao/' + dia).delete(); });
    const A = carregarApp('op'); const B = carregarApp('sup');
    const ids = await semear('L11A', 6);
    const criar = (app, id, p) => permitido(app.DB.createDevolucao({ id, pacotes: [p], operador_criacao: 'op' }), 'criar ' + id);
    await criar(A, 'NOME-1', ids[0]);
    assert.equal((await lerSemRegras('devolucoes/NOME-1')).nome, esperado(1));
    assert.equal((await lerSemRegras('devolucoes/NOME-1')).nome, 'DEV-' + d + '/' + m + '/' + a);
    await Promise.all([criar(A, 'NOME-2', ids[1]), criar(B, 'NOME-3', ids[2]), criar(A, 'NOME-4', ids[3])]);
    const nomes = (await Promise.all(['NOME-1', 'NOME-2', 'NOME-3', 'NOME-4'].map(id => lerSemRegras('devolucoes/' + id)))).map(g => g.nome);
    assert.equal(new Set(nomes).size, 4, 'nomes únicos: ' + nomes.join(', '));
    assert.deepEqual([...nomes].sort(), [1, 2, 3, 4].map(esperado).sort());
    assert.equal((await lerSemRegras('contadores_devolucao/' + dia)).n, 4);
    assert.equal(A.DB.nomeDe('NOME-1'), esperado(1));
  });

  test('regras recusam nome fora do contador, repetido ou contador manipulado; Leitor não mexe no contador', async () => {
    const { db } = carregarApp('op');
    const ids = await semear('L11B', 4);
    const base = (id, nome, seq) => ({ id, status: 'aberta', criada_em: new Date(), conferida_em: null, operador_criacao: 'op', operador_conferencia: null, pacotes: [ids[0]], pacotes_conferidos: [], pacotes_faltantes: [], revisao: 1, ultimo_lote: [ids[0]], tipo_alteracao: 'adicionar', nome, nome_dia: dia, nome_seq: seq });
    const tenta = async (nome, seq, contadorN) => {
      const rev = (await lerSemRegras('controle_indice/estado')).revisao;
      const lote = db.batch();
      lote.set(db.doc('devolucoes/NEG-' + Math.random().toString(36).slice(2)), base('x', nome, seq));
      lote.set(db.doc('indice/' + ids[0]), { grupos: ['x'], grupo_alterado: 'x' });
      if (contadorN != null) lote.set(db.doc('contadores_devolucao/' + dia), { n: contadorN });
      lote.update(db.doc('controle_indice/estado'), { revisao: rev + 1 });
      return lote.commit();
    };
    const atual = (await lerSemRegras('contadores_devolucao/' + dia)).n;
    await negado(tenta(esperado(atual), atual, atual), 'número repetido');
    await negado(tenta(esperado(atual + 1), atual + 1, atual + 2), 'contador saltando');
    await negado(tenta('DEV-INVENTADO', atual + 1, atual + 1), 'nome fora do padrão');
    await negado(tenta(esperado(atual + 1), atual + 1, null), 'sem avançar o contador');
    const leitor = env.authenticatedContext('leitor').firestore();
    await negado(leitor.doc('contadores_devolucao/' + dia).update({ n: atual + 1 }), 'Leitor altera contador');
    await negado(db.doc('contadores_devolucao/' + dia).update({ n: atual + 5 }), 'Operador salta contador');
    assert.equal((await lerSemRegras('contadores_devolucao/' + dia)).n, atual);
  });
});

test('auditoria é somente leitura e inicialização sintética preserva conflitos no emulador', async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async contexto => {
    const db = contexto.firestore();
    const documentos = {
      'devolucoes/D1': { status: 'aberta', pacotes: [' LEG ', 'LEG', 'AUSENTE', '/'] },
      'devolucoes/D2': { status: 'aberta', pacotes: ['LEG'] },
      'devolucoes/D3': { status: 'aberta', pacotes: ['SO'] },
      'devolucoes/AMB': { tipo: 'ambulancia', status: 'aberta', pacotes: ['LEG'] },
      'pacotes/LEG': { status: 'Pacote No Piso' },
      'pacotes/SO': { status: 'Pacote No Piso' },
      'indice/LEG': { grupos: ['D1'] },
      'indice/SO': { grupos: ['D3'] },
      'indice/EXTRA': { grupos: ['D9'] }
    };
    for (const [caminho, dados] of Object.entries(documentos)) await db.doc(caminho).set(dados);
    const { auditar, inicializarEmulador } = createRequire(import.meta.url)('../scripts/auditar-indice.cjs');
    const resultado = await auditar(db);
    assert.deepEqual(resultado, { gruposAbertos: 3, pacotesReferenciados: 3, conflitos: 1, idsNaoNormalizados: 1, idsInvalidos: 1, listasInvalidas: 0, duplicatas: 1, pacotesAusentes: 1, indicesAusentes: 1, indicesDivergentes: 1, indicesExtras: 1 });
    for (const [caminho, dados] of Object.entries(documentos)) assert.deepEqual((await db.doc(caminho).get()).data(), dados);
    assert.equal((await db.collection('indice').get()).size, 3);
    await assert.rejects(inicializarEmulador(db), /revisão de controle ausente ou inválida/);
    await db.doc('controle_indice/estado').set({ revisao: 0 });
    await assert.rejects(inicializarEmulador(db), /IDs inválidos, listas inválidas ou pacotes ausentes/);
    assert.deepEqual((await db.doc('indice/LEG').get()).data(), { grupos: ['D1'] });
    await db.doc('devolucoes/D1').update({ pacotes: [' LEG ', 'LEG'] });
    await assert.rejects(inicializarEmulador(db, { aposLeitura: async () => {
      await db.runTransaction(async transacao => {
        const controle = db.doc('controle_indice/estado');
        const estado = await transacao.get(controle);
        transacao.set(db.doc('devolucoes/D4'), { status: 'aberta', pacotes: ['LEG'] });
        transacao.set(db.doc('indice/LEG'), { grupos: ['D1', 'D4'] });
        transacao.update(controle, { revisao: estado.data().revisao + 1 });
      });
    } }), /dados alterados durante a leitura ou reconciliação/);
    assert.deepEqual((await db.doc('indice/LEG').get()).data(), { grupos: ['D1', 'D4'] });
    const inicializado = await inicializarEmulador(db);
    assert.equal(inicializado.conflitos, 1);
    assert.equal(inicializado.idsNaoNormalizados, 1);
    assert.equal(inicializado.indicesDivergentes, 0);
    assert.equal(inicializado.indicesExtras, 0);
    assert.deepEqual((await db.doc('indice/LEG').get()).data().grupos, ['D1', 'D2', 'D4']);
    assert.deepEqual((await db.doc('indice/EXTRA').get()).data().grupos, []);
    assert.equal((await inicializarEmulador(db)).conflitos, 1);
  });
});

test('inicialização rejeita alteração concorrente após leitura transacional da revisão', async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async contexto => {
    const db = contexto.firestore();
    await db.doc('controle_indice/estado').set({ revisao: 0 });
    await db.doc('pacotes/P').set({ status: 'Pacote No Piso' });
    const { inicializarEmulador } = createRequire(import.meta.url)('../scripts/auditar-indice.cjs');
    let alterou = false;
    await assert.rejects(inicializarEmulador(db, { aposControle: async () => {
      if (alterou) return;
      alterou = true;
      await db.runTransaction(async transacao => {
        const controle = db.doc('controle_indice/estado');
        const estado = await transacao.get(controle);
        transacao.set(db.doc('devolucoes/CONCORRENTE'), { status: 'aberta', pacotes: ['P'] });
        transacao.set(db.doc('indice/P'), { grupos: ['CONCORRENTE'] });
        transacao.update(controle, { revisao: estado.data().revisao + 1 });
      });
    } }), /dados alterados durante a leitura ou reconciliação/);
    assert.deepEqual((await db.doc('indice/P').get()).data().grupos, ['CONCORRENTE']);
    const resultado = await inicializarEmulador(db);
    assert.equal(resultado.indicesDivergentes, 0);
  });
});

test('inicialização sintética interrompe entre lotes e permite repetir sem apagar alteração', async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async contexto => {
    const db = contexto.firestore();
    const lote = db.batch();
    lote.set(db.doc('controle_indice/estado'), { revisao: 0 });
    for (let numero = 0; numero < 401; numero++) lote.set(db.doc('pacotes/P' + String(numero).padStart(3, '0')), { status: 'Pacote No Piso' });
    await lote.commit();
    const { inicializarEmulador } = createRequire(import.meta.url)('../scripts/auditar-indice.cjs');
    const inicio = Date.now();
    await assert.rejects(inicializarEmulador(db, { aposLote: async () => {
      await db.runTransaction(async transacao => {
        const controle = db.doc('controle_indice/estado');
        const estado = await transacao.get(controle);
        transacao.set(db.doc('devolucoes/CONCORRENTE'), { status: 'aberta', pacotes: ['P400'] });
        transacao.set(db.doc('indice/P400'), { grupos: ['CONCORRENTE'] });
        transacao.update(controle, { revisao: estado.data().revisao + 1 });
      });
    } }), /dados alterados durante a leitura ou reconciliação/);
    assert.deepEqual((await db.doc('indice/P400').get()).data().grupos, ['CONCORRENTE']);
    const resultado = await inicializarEmulador(db);
    assert.equal(resultado.documentosAtualizados, 401);
    assert.equal(resultado.indicesDivergentes, 0);
    assert.deepEqual((await db.doc('indice/P400').get()).data().grupos, ['CONCORRENTE']);
    console.log('Inicialização sintética: 401 índices, lotes de até 400; interrupção e repetição em ' + (Date.now() - inicio) + ' ms, com Rules desativadas.');
  });
});
