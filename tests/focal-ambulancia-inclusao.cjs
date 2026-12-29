const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');
const project = 'demo-inventariolog';
const output = 'C:/Users/muller/AppData/Local/Temp/inventariolog-ambulancia-20261228';
(async () => {
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const env = await initializeTestEnvironment({ projectId: project, firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8') } });
  await env.clearFirestore();
  const accounts = {};
  for (const role of ['operador', 'supervisor', 'leitor']) {
    const email = role + '@ambulancia.teste';
    const response = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Teste#12345', returnSecureToken: true }) });
    const account = await response.json();
    if (!account.localId) throw new Error('Falha ao criar conta sintética: ' + role);
    accounts[role] = { email, uid: account.localId };
  }
  const seed = async fn => { let value; await env.withSecurityRulesDisabled(async ctx => { value = await fn(ctx.firestore()); }); return value; };
  await seed(async db => {
    await db.doc('controle_indice/estado').set({ revisao: 0 });
    for (const [role, account] of Object.entries(accounts)) await db.doc('usuarios/' + account.uid).set({ uid: account.uid, nome: 'Pessoa Teste ' + role, email: account.email, perfil: role, ativo: true });
    for (const id of ['ROTA', 'SEM-GEO', 'SUP', 'RESERVADO', 'DEV', 'LEITOR', 'CORRIDA', 'DEPOIS']) await db.doc('pacotes/' + id).set({ id_pacote: id, status: 'Pacote No Piso', endereco: id === 'SEM-GEO' ? 'Endereço inválido' : 'Teste', latitude: id === 'SEM-GEO' ? '' : '-23.5', longitude: id === 'SEM-GEO' ? '' : '-46.6' });
    await db.doc('pacotes/RESERVADO').update({ reserva_ativa: { tipo: 'ambulancia', id: 'OUTRA', status_anterior: 'Pacote No Piso' } });
    await db.doc('devolucoes/DEV-ABERTA').set({ status: 'aberta', pacotes: ['DEV'] });
    await db.doc('indice/DEV').set({ grupos: ['DEV-ABERTA'], grupo_alterado: 'DEV-ABERTA' });
    await db.doc('indice/SUP').set({ grupos: [], grupo_alterado: 'ANTIGA' });
  });
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(root, name);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const contexts = [];
  async function session(role, width = 1280) {
    const context = await browser.newContext({ viewport: { width, height: 800 } }); contexts.push(context);
    await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
    for (const lib of ['app', 'auth', 'firestore']) await context.route(new RegExp('https://www\\.gstatic\\.com/firebasejs/[^/]+/firebase-' + lib + '-compat\\.js'), route => route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'node_modules/firebase/firebase-' + lib + '-compat.js'), 'utf8') }));
    await context.route(/\/js\/firebase-config\.js/, async route => { const response = await route.fetch(); const body = (await response.text()).replace(/inventario-log-epe01/g, project) + "\n;window.fb.auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});window.fb.db.useEmulator('127.0.0.1',8080);"; await route.fulfill({ response, body }); });
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.fill('#login-email', accounts[role].email); await page.fill('#login-password', 'Teste#12345'); await page.click('#login-btn'); await page.waitForFunction(() => window.Auth && Auth.current());
    return page;
  }
  try {
    const op = await session('operador');
    const plan = await op.evaluate(async () => {
      const csv = 'ID_PACOTE,CIDADE,BAIRRO,RUA,NUMERO,CEP,LATITUDE,LONGITUDE\nROTA,Sao Paulo,Bairro,Rua,1,00000000,-23.5,-46.6\nSEM-GEO,Sao Paulo,Bairro,Rua,2,00000000,,';
      const parsed = RoteirizadorCore.validarCSV(csv);
      if (parsed.validos.length !== 1 || parsed.invalidos[0].id !== 'SEM-GEO') throw new Error('Exclusão geográfica sintética não reproduzida');
      parsed.validos[0].rota = 'R1';
      const dados = { pacotes: parsed.validos, rotas: [{ id: 'R1', cidade: 'Sao Paulo', meta: 48, estado: 'rascunho' }], pendencias: parsed.invalidos, criado_por: Auth.current().uid, criado_por_nome: Auth.current().nome };
      const id = await RoteirizadorDB.criar(dados);
      const congelado = await RoteirizadorDB.congelar(id, 1, 'R1', { nome: 'AMB 01', motorista: 'Motorista Teste', data_saida: '2026-12-28' });
      const intencao = congelado.dados.rotas[0].intencao.id;
      const grupo = await RoteirizadorDB.aprovar(id, 'R1', intencao);
      return { id, grupo, intencao };
    });
    console.log('OK roteirizador real: CSV excluiu SEM-GEO; planejamento criado, congelado e aprovado ' + JSON.stringify(plan));
    await op.evaluate(() => { location.hash = 'ambulancia'; });
    await op.waitForSelector('#amb-lista .list-item');
    assert.equal(await op.locator('#amb-lista').getByText('Apagar', { exact: true }).count(), 0);
    await op.locator('#amb-lista').getByText('Incluir pacote', { exact: true }).click();
    await op.screenshot({ path: output + '/inclusao-desktop.png' });
    const mobile = await session('operador', 390);
    await mobile.evaluate(() => { location.hash = 'ambulancia'; }); await mobile.waitForSelector('#amb-lista .list-item');
    await mobile.locator('#amb-lista').getByText('Incluir pacote', { exact: true }).click();
    await mobile.screenshot({ path: output + '/inclusao-390.png' });
    assert(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await op.fill('#amb-incluir-id', ' SEM-GEO '); await op.locator('.modal').getByText('Incluir pacote', { exact: true }).click();
    await op.getByText('Pacote SEM-GEO incluído.', { exact: true }).waitFor();
    await op.reload(); await op.waitForSelector('#amb-lista .list-item');
    assert((await op.locator('#amb-lista').innerText()).includes('2 pacote(s)'));
    await op.locator('#amb-lista').getByText('Conferir', { exact: true }).click();
    const text = await op.locator('.modal').innerText(); assert(text.includes('ROTA') && text.includes('SEM-GEO'));
    await op.locator('.modal').getByText('Fechar', { exact: true }).click();
    await seed(async db => {
      const group = (await db.doc('devolucoes/' + plan.grupo).get()).data(); assert.deepEqual(group.itens.map(item => item.id), ['ROTA', 'SEM-GEO']); assert.equal(group.roteirizacao.id, plan.id);
      const pacote = (await db.doc('pacotes/SEM-GEO').get()).data(); assert.equal(pacote.reserva_ativa.id, plan.grupo); assert.equal(pacote.status, 'Ambulância aguardando retirada');
      assert(!(await db.doc('indice/SEM-GEO').get()).exists);
      const event = (await db.doc('historico/amb_inc_' + plan.grupo + '_SEM-GEO').get()).data(); assert.equal(event.detalhes.acao, 'inclusao_manual');
      const data = JSON.parse((await db.doc('roteirizacoes/' + plan.id).get()).data().payload); assert.deepEqual(data.pacotes.map(item => item.id), ['ROTA']); assert.equal(data.rotas[0].estado, 'aprovado');
    });
    assert.equal(await op.evaluate(p => RoteirizadorDB.aprovar(p.id, 'R1', p.intencao), plan), plan.grupo);
    console.log('OK operador incluiu SEM-GEO; persistência, índice, reserva, histórico e snapshot da rota verificados');
    for (const [id, part] of [['SEM-GEO', 'já incluído'], ['INEXISTENTE', 'não cadastrado'], ['RESERVADO', 'reservado'], ['DEV', 'devolução aberta']]) {
      const result = await op.evaluate(async ({ group, id }) => { try { await DB.incluirPacoteAmbulancia(group, id, Auth.current()); return 'ACEITO'; } catch (e) { return e.message; } }, { group: plan.grupo, id });
      assert(result.includes(part), id + ': ' + result);
    }
    await seed(async db => { assert.equal((await db.doc('devolucoes/' + plan.grupo).get()).data().itens.length, 2); assert(!(await db.doc('pacotes/INEXISTENTE').get()).exists); assert.equal((await db.doc('indice/DEV').get()).data().grupos[0], 'DEV-ABERTA'); });
    console.log('OK duplicata, inexistente, reserva e devolução aberta negados sem efeitos');
    const reader = await session('leitor'); await reader.evaluate(() => { location.hash = 'ambulancia'; }); await reader.waitForSelector('#amb-lista .list-item');
    assert.equal(await reader.locator('#amb-lista').getByText('Incluir pacote', { exact: true }).count(), 0);
    const denied = await reader.evaluate(async group => { try { const batch = fb.db.batch(); const ref = fb.db.collection('devolucoes').doc(group); const doc = await ref.get(); batch.update(ref, { itens: [...doc.data().itens, { id: 'LEITOR', status_anterior: 'Pacote No Piso' }] }); batch.update(fb.db.collection('pacotes').doc('LEITOR'), { status: U.STATUS.AGUARDANDO_RETIRADA, reserva_ativa: { tipo: 'ambulancia', id: group, status_anterior: 'Pacote No Piso' }, atualizado_em: fb.firebase.firestore.FieldValue.serverTimestamp() }); batch.set(fb.db.collection('historico').doc('amb_inc_' + group + '_LEITOR'), { tipo: 'ambulancia', id_pacote: 'LEITOR', status_anterior: 'Pacote No Piso', status_novo: U.STATUS.AGUARDANDO_RETIRADA, operador: Auth.current().uid, operador_nome: Auth.current().nome, data_hora: fb.firebase.firestore.FieldValue.serverTimestamp(), detalhes: { acao: 'inclusao_manual', ambulancia_id: group, nome: doc.data().nome } }); await batch.commit(); return 'ACEITO'; } catch (e) { return e.code; } }, plan.grupo);
    assert.equal(denied, 'permission-denied');
    const deleteDenied = await op.evaluate(async group => { try { await fb.db.collection('devolucoes').doc(group).delete(); return 'ACEITO'; } catch (e) { return e.code; } }, plan.grupo);
    assert.equal(deleteDenied, 'permission-denied');
    const sup = await session('supervisor'); await sup.evaluate(() => { location.hash = 'ambulancia'; }); await sup.waitForSelector('#amb-lista .list-item');
    assert.equal(await sup.locator('#amb-lista').getByText('Apagar', { exact: true }).count(), 1);
    await sup.evaluate(group => DB.incluirPacoteAmbulancia(group, 'SUP', Auth.current()), plan.grupo);
    console.log('OK leitor negado inclusive por escrita direta; supervisor inclui e operador não recebe exclusão');
    const stale = await sup.evaluate(async group => { try { await DB.congelarAmbulancia(group, ['ROTA'], Auth.current(), true, ['ROTA', 'SEM-GEO']); return 'ACEITO'; } catch (e) { return e.message; } }, plan.grupo);
    assert(stale.includes('composição mudou'));
    console.log('OK conferência desatualizada não congela composição alterada');
    await op.evaluate(group => {
      const db = fb.db, original = db.runTransaction.bind(db); let paused = false; window.attempts = 0;
      db.runTransaction = (callback, ...args) => original(async transaction => { window.attempts++; const get = transaction.get.bind(transaction); transaction.get = async ref => { const snap = await get(ref); if (!paused && ref.path === 'devolucoes/' + group) { paused = true; window.paused = true; await new Promise(resolve => { window.resume = resolve; }); } return snap; }; return callback(transaction); }, ...args);
      window.inclusion = DB.incluirPacoteAmbulancia(group, 'CORRIDA', Auth.current()).then(() => 'ACEITO', e => e.message);
    }, plan.grupo);
    await op.waitForFunction(() => window.paused);
    await sup.evaluate(group => DB.congelarAmbulancia(group, ['ROTA'], Auth.current(), true, ['ROTA', 'SEM-GEO', 'SUP']), plan.grupo);
    const race = await op.evaluate(async () => { window.resume(); return { result: await window.inclusion, attempts: window.attempts }; });
    assert(race.attempts >= 1 && race.result.includes('congelada'), JSON.stringify(race));
    await sup.evaluate(group => DB.finalizarAmbulancia(group), plan.grupo);
    const after = await sup.evaluate(async group => { try { await DB.incluirPacoteAmbulancia(group, 'DEPOIS', Auth.current()); return 'ACEITO'; } catch (e) { return e.message; } }, plan.grupo);
    assert(after.includes('finalizada'));
    await seed(async db => { const group = (await db.doc('devolucoes/' + plan.grupo).get()).data(); assert.equal(group.status, 'expedida'); assert.deepEqual(group.pacotes_conferidos, ['ROTA']); assert.deepEqual(group.itens.map(item => item.id), ['ROTA', 'SEM-GEO', 'SUP']); assert(!(await db.doc('pacotes/CORRIDA').get()).data().reserva_ativa); assert(!(await db.doc('pacotes/DEPOIS').get()).data().reserva_ativa); });
    console.log('OK concorrência controlada: congelamento venceu, transação negada após congelamento; finalizada permaneceu fechada ' + JSON.stringify(race));
    console.log('TODOS OS CENÁRIOS FOCAIS PASSARAM');
  } finally { for (const context of contexts) await context.close(); await browser.close(); await new Promise(resolve => server.close(resolve)); await env.cleanup(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
