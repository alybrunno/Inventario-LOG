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
  const email = 'focal@teste.local';
  const response = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Teste#12345', returnSecureToken: true }) });
  const uid = (await response.json()).localId;
  const seed = async fn => { let value; await env.withSecurityRulesDisabled(async ctx => { value = await fn(ctx.firestore()); }); return value; };
  await seed(async db => {
    await db.doc('usuarios/' + uid).set({ uid, nome: 'Teste', email, perfil: 'supervisor', ativo: true });
    await db.doc('controle_indice/estado').set({ revisao: 0 });
    for (const id of ['FISICO', 'ENTREGA', 'CORRIDA1', 'CORRIDA2']) await db.doc('pacotes/' + id).set({ id_pacote: id, status: 'Pacote No Piso', pacote_faltante: true, pacote_faltante_ambulancia_id: 'AMB-ANTIGA', data_rota: '2026-01-01' });
    await db.doc('devolucoes/AMB-ANTIGA').set({ tipo: 'ambulancia', status: 'expedida', pacotes_faltantes: ['FISICO', 'ENTREGA', 'CORRIDA1', 'CORRIDA2'] });
    await db.doc('historico/ANTIGO').set({ tipo: 'ambulancia', id_pacote: 'FISICO', detalhes: { acao: 'faltante', ambulancia_id: 'AMB-ANTIGA' } });
    await db.doc('comprovantes/ANTIGO').set({ marcador: 'preservado' });
  });
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(root, name);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
  for (const lib of ['app', 'auth', 'firestore']) await context.route(new RegExp('https://www\\.gstatic\\.com/firebasejs/[^/]+/firebase-' + lib + '-compat\\.js'), route => route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'node_modules/firebase/firebase-' + lib + '-compat.js'), 'utf8') }));
  await context.route(/\/js\/firebase-config\.js/, async route => { const response = await route.fetch(); const body = (await response.text()).replace(/inventario-log-epe01/g, project) + "\n;window.fb.auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});window.fb.db.useEmulator('127.0.0.1',8080);"; await route.fulfill({ response, body }); });
  const page = await context.newPage();
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    await page.goto(url); await page.fill('#login-email', email); await page.fill('#login-password', 'Teste#12345'); await page.click('#login-btn'); await page.waitForFunction(() => window.Auth && Auth.current());
    const other = await context.newPage(); await other.goto(url); await other.waitForFunction(() => window.Auth && Auth.current());
    async function dashboard(expected) {
      await page.goto(url + '#dashboard');
      await page.reload();
      await page.waitForFunction(() => document.querySelector('#dash-view') && !document.querySelector('.dash-refresh'));
      assert.equal(Number(await page.locator('[data-filter="faltantes"] .num').innerText()), expected.length);
      await page.locator('[data-filter="faltantes"]').click();
      await page.locator('.modal-list').waitFor();
      const ids = await page.locator('.modal-list tr[data-pacote]').evaluateAll(rows => rows.map(row => row.dataset.pacote).sort());
      assert.deepEqual(ids, [...expected].sort());
      await page.locator('.modal-list-close').click();
      console.log('OK dashboard recarregado: ' + expected.length + ' [' + ids.join(',') + ']');
    }
    async function ambulance(p, id, group) {
      return p.evaluate(async ({ id, group }) => { await DB.criarAmbulancia({ id: group, nome: group, motorista: 'Teste', data_saida: '2026-12-28', pacotes: [id] }, Auth.current()); await DB.congelarAmbulancia(group, [], Auth.current(), true); await DB.finalizarAmbulancia(group); }, { id, group });
    }
    await dashboard(['FISICO', 'ENTREGA', 'CORRIDA1', 'CORRIDA2']);
    await page.evaluate(async () => { await DB.registrarFisico('FISICO', { transportadora: U.TRANSPORTADORAS[0], status: U.STATUS.NO_PISO, motivo_sistematico: '', motivo_real: '', motorista: '', cidade: '', tentativa_reversao: null }, Auth.current(), null, { id: 'COMP-FISICO' }); });
    await dashboard(['ENTREGA', 'CORRIDA1', 'CORRIDA2']);
    await page.evaluate(async () => { await DB.setStatus({ id: 'ENTREGA' }, U.STATUS.ENTREGUE, { operador: Auth.current().uid }); });
    await dashboard(['CORRIDA1', 'CORRIDA2']);
    await ambulance(other, 'FISICO', 'AMB-NOVA');
    await dashboard(['FISICO', 'CORRIDA1', 'CORRIDA2']);
    await seed(async db => { assert.deepEqual((await db.doc('devolucoes/AMB-ANTIGA').get()).data().pacotes_faltantes, ['FISICO', 'ENTREGA', 'CORRIDA1', 'CORRIDA2']); assert((await db.doc('comprovantes/ANTIGO').get()).exists); assert((await db.doc('comprovantes/COMP-FISICO').get()).exists); assert((await db.doc('historico/ANTIGO').get()).exists); assert((await db.doc('historico/amb_AMB-NOVA_FISICO').get()).exists); });
    console.log('OK nova falta por fluxo real; conferência, comprovantes e histórico preservados');
    async function pauseRecovery(id, fisico = false) {
      await page.evaluate(({ id, fisico }) => {
        const db = fb.db; const original = db.runTransaction.bind(db); let paused = false; window.testAttempt = 0;
        db.runTransaction = (callback, ...args) => original(async transaction => { window.testAttempt++; const get = transaction.get.bind(transaction); transaction.get = async ref => { const snap = await get(ref); if (!paused && ref.path === 'pacotes/' + id) { paused = true; window.testPaused = true; await new Promise(resolve => { window.testResume = resolve; }); } return snap; }; return callback(transaction); }, ...args);
        const recovery = fisico ? DB.registrarFisico(id, { transportadora: U.TRANSPORTADORAS[0], status: U.STATUS.NO_PISO, motivo_sistematico: '', motivo_real: '', motorista: '', cidade: '', tentativa_reversao: null }, Auth.current(), null, { id: 'COMP-RACE' }) : DB.setStatus({ id }, U.STATUS.ENTREGUE, { operador: Auth.current().uid });
        window.testPromise = recovery.then(() => ({ ok: true }), e => ({ ok: false, message: e.message }));
      }, { id, fisico });
      await page.waitForFunction(() => window.testPaused === true);
    }
    await pauseRecovery('CORRIDA1');
    await ambulance(other, 'CORRIDA1', 'AMB-CORRIDA1');
    const r1 = await page.evaluate(async () => { window.testResume(); return { result: await window.testPromise, attempts: window.testAttempt }; });
    const state1 = await other.evaluate(() => DB.getPacote('CORRIDA1'));
    console.log('ordem falta antes da recuperação: ' + JSON.stringify({ r1, missing: state1.pacote_faltante, group: state1.pacote_faltante_ambulancia_id }));
    assert(r1.attempts >= 2, 'conflito deve repetir transação'); assert(state1.pacote_faltante, 'falta nova não pode ser apagada por recuperação iniciada antes');
    await page.reload(); await page.waitForFunction(() => window.Auth && Auth.current());
    await pauseRecovery('CORRIDA2');
    await other.evaluate(async () => { await DB.criarAmbulancia({ id: 'AMB-CORRIDA2', nome: 'AMB-CORRIDA2', motorista: 'Teste', data_saida: '2026-12-28', pacotes: ['CORRIDA2'] }, Auth.current()); await DB.congelarAmbulancia('AMB-CORRIDA2', [], Auth.current(), true); });
    const r2 = await page.evaluate(async () => { window.testResume(); return { result: await window.testPromise, attempts: window.testAttempt }; });
    assert(r2.attempts >= 2 && !r2.result.ok, 'reserva deve impedir recuperação após conflito');
    await other.evaluate(() => DB.finalizarAmbulancia('AMB-CORRIDA2'));
    assert((await other.evaluate(() => DB.getPacote('CORRIDA2'))).pacote_faltante);
    console.log('OK ordem recuperação antes da finalização: conflito revalidou reserva; falta preservada');
    await other.evaluate(() => DB.registrarFisico('FISICO', { transportadora: U.TRANSPORTADORAS[0], status: U.STATUS.NO_PISO, motivo_sistematico: '', motivo_real: '', motorista: '', cidade: '', tentativa_reversao: null }, Auth.current(), null, { id: 'COMP-ANTES' }));
    assert.equal((await other.evaluate(() => DB.getPacote('FISICO'))).pacote_faltante, false);
    await ambulance(other, 'FISICO', 'AMB-APOS-RECUPERACAO');
    assert.equal((await other.evaluate(() => DB.getPacote('FISICO'))).pacote_faltante_ambulancia_id, 'AMB-APOS-RECUPERACAO');
    console.log('OK recuperação confirmada antes da nova falta: ocorrência posterior reaparece');
    await page.reload(); await page.waitForFunction(() => window.Auth && Auth.current());
    await pauseRecovery('FISICO', true);
    await ambulance(other, 'FISICO', 'AMB-CORRIDA-FISICO');
    const r3 = await page.evaluate(async () => { window.testResume(); return { result: await window.testPromise, attempts: window.testAttempt }; });
    const state3 = await other.evaluate(() => DB.getPacote('FISICO'));
    assert(r3.attempts >= 2 && !r3.result.ok && state3.pacote_faltante && state3.pacote_faltante_ambulancia_id === 'AMB-CORRIDA-FISICO');
    console.log('OK conflito de registro físico: nova ocorrência preservada após retry');
    await dashboard(['FISICO', 'CORRIDA1', 'CORRIDA2']);
    console.log('TODOS COMPLEMENTOS OK');
  } finally { await context.close(); await browser.close(); await new Promise(resolve => server.close(resolve)); await env.cleanup(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
