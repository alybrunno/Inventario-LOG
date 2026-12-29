const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');
const project = 'demo-inventariolog';
const output = 'C:/Users/muller/AppData/Local/Temp/inventariolog-lote-impl';

(async () => {
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const env = await initializeTestEnvironment({ projectId: project, firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8') } });
  await env.clearFirestore();
  const contas = {};
  for (const perfil of ['supervisor', 'operador']) {
    const email = perfil + '@motoristas.teste';
    const resposta = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Teste#12345', returnSecureToken: true }) });
    const conta = await resposta.json();
    if (!conta.localId) throw new Error('Falha ao criar conta sintética.');
    contas[perfil] = { email, uid: conta.localId };
  }
  await env.withSecurityRulesDisabled(async contexto => {
    for (const [perfil, conta] of Object.entries(contas)) await contexto.firestore().doc('usuarios/' + conta.uid).set({ uid: conta.uid, nome: 'Pessoa Teste ' + perfil, email: conta.email, perfil, ativo: true });
  });
  const server = http.createServer((req, res) => {
    const nome = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    const arquivo = path.resolve(root, nome);
    if (!arquivo.startsWith(root + path.sep) || !fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[path.extname(arquivo)] || 'application/octet-stream' });
    fs.createReadStream(arquivo).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const contexts = [];
  async function session(perfil) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }); contexts.push(context);
    await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
    for (const lib of ['app', 'auth', 'firestore']) await context.route(new RegExp('https://www\\.gstatic\\.com/firebasejs/[^/]+/firebase-' + lib + '-compat\\.js'), route => route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'node_modules/firebase/firebase-' + lib + '-compat.js'), 'utf8') }));
    await context.route(/\/js\/firebase-config\.js/, async route => { const response = await route.fetch(); const body = (await response.text()).replace(/inventario-log-epe01/g, project) + "\n;window.fb.auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});window.fb.db.useEmulator('127.0.0.1',8080);"; await route.fulfill({ response, body }); });
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.fill('#login-email', contas[perfil].email); await page.fill('#login-password', 'Teste#12345'); await page.click('#login-btn'); await page.waitForFunction(() => window.Auth && Auth.current());
    return page;
  }
  try {
    const operador = await session('operador');
    await operador.evaluate(() => Router.navigate('registro'));
    await operador.waitForSelector('#lote-cabecalho');
    assert((await operador.locator('#lote-cabecalho').innerText()).includes('Peça ao Supervisor para cadastrar motoristas.'));
    assert(await operador.locator('#lote-cabecalho button').isDisabled());
    await operador.evaluate(() => Router.navigate('motoristas'));
    await operador.waitForFunction(() => document.body.textContent.includes('Acesso restrito'));
    const negado = await operador.evaluate(async () => { try { await DB.importarMotoristas(['Motorista Indevido']); return false; } catch (_) { return true; } });
    assert(negado);
    assert.equal((await operador.evaluate(() => DB.listMotoristas())).length, 0);
    console.log('OK coleção vazia: aviso claro e lote bloqueado; operador não acessa tela nem grava diretamente');

    const supervisor = await session('supervisor');
    await supervisor.evaluate(async () => { await DB.incluirMotorista('Maria Exemplo'); Router.navigate('motoristas'); });
    await supervisor.waitForSelector('#motoristas-arquivo');
    const nomes = Array.from({ length: 118 }, (_, indice) => `Motorista Sintético ${String(indice + 1).padStart(3, '0')}`);
    const texto = nomes.concat(['  maria   EXEMPLO  ', ' MOTORISTA SINTETICO 001 ']).join('\r\n');
    await supervisor.locator('#motoristas-arquivo').setInputFiles({ name: 'motoristas.txt', mimeType: 'text/plain', buffer: Buffer.from(texto) });
    await supervisor.waitForFunction(() => document.querySelector('#motoristas-texto').value.includes('Motorista Sintético 118'));
    await supervisor.click('#motoristas-prever');
    await supervisor.waitForFunction(() => document.querySelector('#motoristas-previa').textContent.includes('Novos: 118'));
    let previa = await supervisor.locator('#motoristas-previa').innerText();
    assert(previa.includes('Já existentes: 1') && previa.includes('Duplicados na lista: 1') && previa.includes('Inválidos: 0'));
    await supervisor.screenshot({ path: path.join(output, 'motoristas-importacao.png'), fullPage: true });
    await supervisor.click('#motoristas-importar');
    await supervisor.waitForFunction(() => document.querySelector('#motoristas-progresso').textContent.includes('Importação concluída'), null, { timeout: 120000 });
    assert((await supervisor.locator('#motoristas-progresso').innerText()).includes('118 incluídos'));
    assert.equal((await supervisor.evaluate(() => DB.listMotoristas())).length, 119);
    console.log('OK Supervisor importa 118 nomes sintéticos via arquivo .txt e prévia distingue novos/existentes/duplicados');

    await supervisor.reload(); await supervisor.waitForSelector('#motoristas-texto');
    await supervisor.fill('#motoristas-texto', 'Nome antigo');
    await supervisor.locator('#motoristas-arquivo').setInputFiles({ name: 'invalido.csv', mimeType: 'text/csv', buffer: Buffer.from('Outro nome') });
    assert.equal(await supervisor.locator('#motoristas-texto').inputValue(), '');
    assert(await supervisor.locator('#motoristas-importar').isDisabled());
    await supervisor.fill('#motoristas-texto', texto);
    await supervisor.click('#motoristas-prever');
    await supervisor.waitForFunction(() => document.querySelector('#motoristas-previa').textContent.includes('Já existentes: 119'));
    previa = await supervisor.locator('#motoristas-previa').innerText();
    assert(previa.includes('Novos: 0') && previa.includes('Duplicados na lista: 1'));
    assert(await supervisor.locator('#motoristas-importar').isDisabled());
    const repeticao = await supervisor.evaluate(async nomes => {
      const original = fb.db.runTransaction.bind(fb.db);
      let atual = 0, maximo = 0;
      fb.db.runTransaction = async (...args) => { atual++; maximo = Math.max(maximo, atual); try { return await original(...args); } finally { atual--; } };
      try { return { resultado: await DB.importarMotoristas(nomes), maximo }; }
      finally { fb.db.runTransaction = original; }
    }, nomes);
    assert.deepEqual(repeticao.resultado, { criados: 0, existentes: 118 });
    assert(repeticao.maximo <= 20 && repeticao.maximo > 1);
    assert.equal((await supervisor.evaluate(() => DB.listMotoristas())).length, 119);
    console.log('OK colagem e repetição idempotente: 0 criados, 118 existentes e nenhuma duplicata');

    await operador.evaluate(() => Router.navigate('registro'));
    await operador.waitForSelector('#lote-cabecalho');
    await operador.fill('#lote-motorista', 'Nome que não existe'); await operador.selectOption('#lote-transportadora', 'LOG SERVIÇOS'); await operador.selectOption('#lote-cidade', 'Caruaru'); await operador.fill('#lote-data', '2026-12-29'); await operador.click('#lote-cabecalho button');
    assert.equal(await operador.locator('#scanner-mount').count(), 0);
    assert((await operador.locator('body').innerText()).includes('Selecione um motorista cadastrado.'));
    await operador.fill('#lote-motorista', ' MOTORISTA SINTETICO 001 '); await operador.click('#lote-cabecalho button');
    await operador.waitForSelector('#scanner-mount');
    assert.equal(await operador.locator('#lote-motorista').inputValue(), nomes[0]);
    console.log('OK lote rejeita nome livre e aceita somente nome cadastrado, preservando grafia oficial');
    console.log('TODOS OS TESTES FOCAIS DE IMPORTAÇÃO PASSARAM');
  } finally {
    for (const context of contexts) await context.close();
    await browser.close(); await new Promise(resolve => server.close(resolve)); await env.cleanup();
  }
})().catch(erro => { console.error(erro); process.exitCode = 1; });
