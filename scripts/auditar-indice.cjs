const fs = require('fs');
const path = require('path');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');

function normalizarId(valor) {
  return String(valor || '').trim();
}

function analisar(devolucoes, pacotes, indices) {
  const esperados = new Map();
  let idsNaoNormalizados = 0;
  let idsInvalidos = 0;
  let listasInvalidas = 0;
  let duplicatas = 0;
  let gruposAbertos = 0;
  for (const grupo of devolucoes) {
    if (grupo.tipo === 'ambulancia' || grupo.status !== 'aberta') continue;
    gruposAbertos++;
    if (!Array.isArray(grupo.pacotes)) {
      listasInvalidas++;
      continue;
    }
    const vistos = new Set();
    for (const original of grupo.pacotes) {
      const id = normalizarId(original);
      if (typeof original !== 'string' || !id || id.includes('/') || id === '.' || id === '..' || /^__.*__$/.test(id) || Buffer.byteLength(id, 'utf8') > 1500) {
        idsInvalidos++;
        continue;
      }
      if (id !== original) idsNaoNormalizados++;
      if (vistos.has(id)) duplicatas++;
      vistos.add(id);
      if (!esperados.has(id)) esperados.set(id, new Set());
      esperados.get(id).add(grupo.id);
    }
  }
  const disponiveis = new Set(pacotes.map(pacote => pacote.id));
  const existentes = new Map(indices.map(indice => [indice.id, indice]));
  let conflitos = 0;
  let pacotesAusentes = 0;
  let indicesAusentes = 0;
  let indicesDivergentes = 0;
  let indicesExtras = 0;
  for (const [id, grupos] of esperados) {
    if (grupos.size > 1) conflitos++;
    if (!disponiveis.has(id)) pacotesAusentes++;
    const indice = existentes.get(id);
    if (!indice) {
      indicesAusentes++;
      continue;
    }
    const associados = Array.isArray(indice.grupos) ? indice.grupos : null;
    if (!associados || associados.length !== grupos.size || new Set(associados).size !== grupos.size || associados.some(grupo => !grupos.has(grupo))) indicesDivergentes++;
  }
  for (const [id, indice] of existentes) {
    if (!esperados.has(id) && (!Array.isArray(indice.grupos) || indice.grupos.length !== 0)) indicesExtras++;
  }
  return { gruposAbertos, pacotesReferenciados: esperados.size, conflitos, idsNaoNormalizados, idsInvalidos, listasInvalidas, duplicatas, pacotesAusentes, indicesAusentes, indicesDivergentes, indicesExtras };
}

async function lerDados(db) {
  const colecoes = await Promise.all(['devolucoes', 'pacotes', 'indice'].map(nome => db.collection(nome).get()));
  return colecoes.map(snapshot => snapshot.docs.map(documento => ({ ...documento.data(), id: documento.id })));
}

async function auditar(db) {
  return analisar(...await lerDados(db));
}

async function inicializarEmulador(db, { aposLeitura, aposControle, aposLote, permitirReal } = {}) {
  if (!permitirReal && (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || !db.app || db.app.options.projectId !== 'demo-inventariolog')) {
    throw new Error('Inicialização permitida apenas no emulador local do projeto demo-inventariolog.');
  }
  const controle = db.collection('controle_indice').doc('estado');
  const inicial = await controle.get();
  const revisao = inicial.exists ? inicial.data().revisao : null;
  if (!Number.isSafeInteger(revisao) || revisao < 0) throw new Error('Inicialização interrompida: revisão de controle ausente ou inválida.');
  const [devolucoes, pacotes, indices] = await lerDados(db);
  if (aposLeitura) await aposLeitura();
  const diagnostico = analisar(devolucoes, pacotes, indices);
  if (diagnostico.idsInvalidos || diagnostico.listasInvalidas || diagnostico.pacotesAusentes) throw new Error('Índice não inicializado: há IDs inválidos, listas inválidas ou pacotes ausentes.');
  const associacoes = new Map();
  for (const pacote of pacotes) associacoes.set(pacote.id, new Set());
  for (const indice of indices) if (!associacoes.has(indice.id)) associacoes.set(indice.id, new Set());
  for (const grupo of devolucoes) {
    if (grupo.tipo === 'ambulancia' || grupo.status !== 'aberta') continue;
    for (const valor of grupo.pacotes || []) associacoes.get(normalizarId(valor)).add(grupo.id);
  }
  const entradas = [...associacoes.entries()];
  for (let inicio = 0; inicio < entradas.length; inicio += 400) {
    await db.runTransaction(async transacao => {
      const estado = await transacao.get(controle);
      if (!estado.exists || estado.data().revisao !== revisao) throw new Error('Inicialização interrompida: dados alterados durante a leitura ou reconciliação.');
      if (aposControle) await aposControle();
      for (const [id, grupos] of entradas.slice(inicio, inicio + 400)) {
        transacao.set(db.collection('indice').doc(id), { grupos: [...grupos].sort(), grupo_alterado: '' }, { merge: true });
      }
    });
    if (aposLote) await aposLote();
  }
  const diagnosticoFinal = await auditar(db);
  await db.runTransaction(async transacao => {
    const estado = await transacao.get(controle);
    if (!estado.exists || estado.data().revisao !== revisao) throw new Error('Inicialização interrompida: dados alterados durante a verificação final.');
  });
  if (diagnosticoFinal.idsInvalidos || diagnosticoFinal.listasInvalidas || diagnosticoFinal.pacotesAusentes || diagnosticoFinal.indicesAusentes || diagnosticoFinal.indicesDivergentes || diagnosticoFinal.indicesExtras) {
    throw new Error('Inicialização interrompida: a verificação final detectou dados inválidos ou índice divergente.');
  }
  return { documentosAtualizados: entradas.length, revisaoObservada: revisao, ...diagnosticoFinal };
}

async function aplicarReal(db, { projeto, confirmo, dirRelatorio = process.cwd(), aposDryRun, projetoDoApp } = {}) {
  const idProjeto = projetoDoApp || (db.app && db.app.options && db.app.options.projectId);
  if (!projeto || confirmo !== projeto || idProjeto !== projeto) throw new Error('Confirmação inválida: --confirmo-projeto deve repetir exatamente o projeto alvo (' + idProjeto + ').');
  const [devolucoes, pacotes, indices] = await lerDados(db);
  const pre = analisar(devolucoes, pacotes, indices);
  if (aposDryRun) await aposDryRun();
  const bloqueios = ['idsInvalidos', 'listasInvalidas', 'pacotesAusentes', 'conflitos', 'duplicatas', 'idsNaoNormalizados', 'indicesDivergentes', 'indicesExtras'].filter(k => pre[k]);
  if (bloqueios.length) throw new Error('Dry-run com divergências (' + bloqueios.map(k => k + '=' + pre[k]).join(', ') + '). Nada foi gravado.');
  const controle = db.collection('controle_indice').doc('estado');
  await db.runTransaction(async t => { if (!(await t.get(controle)).exists) t.set(controle, { revisao: 0 }); });
  const resultado = await inicializarEmulador(db, { permitirReal: true });
  const relatorio = { projeto, executado_em: new Date().toISOString(), antes: pre, resultado };
  const arquivo = path.join(dirRelatorio, 'relatorio-indice-' + projeto + '-' + Date.now() + '.json');
  fs.writeFileSync(arquivo, JSON.stringify(relatorio, null, 2));
  return { ...relatorio, arquivo };
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--apply-real' || args[0] === '--dry-run-real') {
    const projeto = args[2] && args[1] === '--confirmo-projeto' ? args[2] : '';
    if (!projeto || process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Uso: --apply-real --confirmo-projeto <id-do-projeto> (sem FIRESTORE_EMULATOR_HOST; credencial via GOOGLE_APPLICATION_CREDENTIALS).');
    if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) throw new Error('Defina GOOGLE_APPLICATION_CREDENTIALS com a chave de administrador.');
    const { initializeApp, applicationDefault } = require('firebase-admin/app');
    const { getFirestore } = require('firebase-admin/firestore');
    const app = initializeApp({ credential: applicationDefault(), projectId: projeto });
    const dbReal = getFirestore(app);
    console.log(JSON.stringify(args[0] === '--dry-run-real' ? await auditar(dbReal) : await aplicarReal(dbReal, { projeto, confirmo: projeto, projetoDoApp: app.options.projectId }), null, 2));
    return;
  }
  const modo = process.argv.slice(2).join(' ');
  if (!['--dry-run', '--apply-emulador'].includes(modo) || process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') {
    throw new Error('Somente --dry-run ou --apply-emulador no emulador local 127.0.0.1:8080 são permitidos.');
  }
  const env = await initializeTestEnvironment({ projectId: 'demo-inventariolog', firestore: { host: '127.0.0.1', port: 8080 } });
  try {
    const resultado = await env.withSecurityRulesDisabled(contexto => modo === '--dry-run' ? auditar(contexto.firestore()) : inicializarEmulador(contexto.firestore()));
    console.log(JSON.stringify(resultado, null, 2));
  } finally {
    await env.cleanup();
  }
}

module.exports = { normalizarId, analisar, auditar, inicializarEmulador, aplicarReal };
if (require.main === module) main().catch(erro => { console.error(erro.message); process.exitCode = 1; });
