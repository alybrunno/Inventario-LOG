const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');
const project = 'demo-inventariolog';
(async () => {
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const env = await initializeTestEnvironment({ projectId: project, firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8') } });
  await env.clearFirestore();
  const accounts = {};
  for (const role of ['supervisor', 'operador', 'leitor']) {
    const email = role + '@teste.local';
    const response = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Teste#12345', returnSecureToken: true }) });
    accounts[role] = { email, uid: (await response.json()).localId };
  }
  const seed = async fn => { let result; await env.withSecurityRulesDisabled(async ctx => { result = await fn(ctx.firestore()); }); return result; };
  await seed(async db => {
    await db.doc('controle_indice/estado').set({ revisao: 0 });
    for (const [role, account] of Object.entries(accounts)) await db.doc('usuarios/' + account.uid).set({ uid: account.uid, nome: role, email: account.email, perfil: role, ativo: true });
    for (const id of ['BUSCA', 'OUTRO', 'FISICO', 'ENTREGA', 'RESERVA', 'ABERTO']) await db.doc('pacotes/' + id).set({ status: 'Pacote No Piso', id_pacote: id, data_rota: '2020-01-01', pacote_faltante: ['FISICO', 'ENTREGA'].includes(id), pacote_faltante_ambulancia_id: 'AMB-ANTIGA' });
    await db.doc('pacotes/RESERVA').update({ reserva_ativa: { tipo: 'ambulancia', id: 'AMB' } });
    await db.doc('devolucoes/DEV-ABERTA').set({ status: 'aberta', pacotes: ['ABERTO'] });
    await db.doc('indice/ABERTO').set({ grupos: ['DEV-ABERTA'], grupo_alterado: 'DEV-ABERTA' });
    await db.doc('indice/BUSCA').set({ grupos: [], grupo_alterado: 'ANTIGA' });
    await db.doc('devolucoes/AMB-ANTIGA').set({ tipo: 'ambulancia', status: 'expedida', pacotes_faltantes: ['FISICO', 'ENTREGA'] });
    await db.doc('comprovantes/ANTIGO').set({ tipo: 'ambulancia', marcador: 'preservado' });
  });
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(root, name);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type }); fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
  for (const lib of ['app', 'auth', 'firestore']) await page.route(new RegExp('https://www\\.gstatic\\.com/firebasejs/[^/]+/firebase-' + lib + '-compat\\.js'), route => route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'node_modules/firebase/firebase-' + lib + '-compat.js'), 'utf8') }));
  await page.route(/\/js\/firebase-config\.js/, async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/inventario-log-epe01/g, project) + "\n;window.fb.auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});window.fb.db.useEmulator('127.0.0.1',8080);";
    await route.fulfill({ response, body });
  });
  try {
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.fill('#login-email', accounts.supervisor.email); await page.fill('#login-password', 'Teste#12345'); await page.click('#login-btn');
    await page.waitForFunction(() => window.Auth && Auth.current());
    await page.evaluate(() => { location.hash = 'gerenciamento'; });
    await page.waitForSelector('#ger-id');
    await page.fill('#ger-ini', '2026-01-01'); await page.fill('#ger-fim', '2026-12-31');
    await page.fill('#ger-id', '  BUSCA  '); await page.click('#ger-id-form button');
    await page.waitForSelector('#ger-id-resultado button');
    assert((await page.locator('#ger-id-resultado').innerText()).includes('BUSCA'));
    await page.screenshot({ path: process.env.FOCAL_SCREENSHOT });
    await page.locator('#ger-id-resultado button').click();
    assert((await page.locator('.modal').last().innerText()).includes('BUSCA'));
    await page.locator('.modal').last().getByText('Cancelar', { exact: true }).click();
    assert((await seed(db => db.doc('pacotes/BUSCA').get())).exists);
    await page.locator('#ger-id-resultado button').click();
    await page.locator('.modal').last().locator('.btn-danger').click();
    await page.waitForFunction(() => !document.querySelector('#ger-id-resultado button'));
    await seed(async db => { assert(!(await db.doc('pacotes/BUSCA').get()).exists); assert(!(await db.doc('indice/BUSCA').get()).exists); assert((await db.doc('pacotes/OUTRO').get()).exists); assert.equal((await db.collection('historico').where('id_pacote', '==', 'BUSCA').get()).size, 1); });
    await page.fill('#ger-id', 'INEXISTENTE'); await page.click('#ger-id-form button'); await page.getByText('Pacote não encontrado.').waitFor();
    for (const id of ['RESERVA', 'ABERTO']) {
      const blocked = await page.evaluate(async id => { try { await DB.deletePacotesByIds([id]); return false; } catch (_) { return true; } }, id);
      assert(blocked, id);
    }
    console.log('OK busca independente, confirmação, cancelamento, exclusão única e bloqueios');
    const result = await page.evaluate(async () => {
      const operador = Auth.current();
      await DB.registrarFisico('FISICO', { transportadora: U.TRANSPORTADORAS[0], status: U.STATUS.NO_PISO, motivo_sistematico: '', motivo_real: '', motorista: '', cidade: '', tentativa_reversao: null }, operador, null, { id: 'TESTE-FISICO' });
      await DB.setStatus({ id: 'ENTREGA' }, U.STATUS.ENTREGUE, { operador: operador.uid });
      return [(await DB.getPacote('FISICO')).pacote_faltante, (await DB.getPacote('ENTREGA')).pacote_faltante];
    });
    assert.deepEqual(result, [false, false]);
    await seed(async db => {
      const group = (await db.doc('devolucoes/AMB-ANTIGA').get()).data(); assert.deepEqual(group.pacotes_faltantes, ['FISICO', 'ENTREGA']);
      assert((await db.doc('comprovantes/ANTIGO').get()).exists);
      for (const id of ['FISICO', 'ENTREGA']) { const snap = await db.collection('historico').where('id_pacote', '==', id).get(); assert(snap.docs.some(doc => doc.data().detalhes.recuperacao_faltante)); assert.equal((await db.doc('pacotes/' + id).get()).data().pacote_faltante_ambulancia_id, 'AMB-ANTIGA'); }
    });
    console.log('OK recuperação por registro e entrega preserva ocorrência e comprovante');
    for (const role of ['operador', 'leitor']) {
      const auth = env.authenticatedContext(accounts[role].uid).firestore();
      let denied = false; try { await auth.doc('pacotes/OUTRO').delete(); } catch (_) { denied = true; } assert(denied, role);
    }
    console.log('OK exclusão negada para operador e leitor');
  } finally { await context.close(); await browser.close(); await new Promise(resolve => server.close(resolve)); await env.cleanup(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
