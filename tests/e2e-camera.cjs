// Simula a leitura da camera (callback de decodificacao do Html5Qrcode) contra os emuladores locais.
// Uso: node tests/run-camera.mjs [pasta] [chromium|webkit]
const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert');

const raiz = path.resolve(__dirname, '..');
const pasta = path.resolve(raiz, process.argv[2] || '.');
const engine = process.argv[3] || 'chromium';
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const PROJETO = 'demo-inventariolog';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

const servir = () => new Promise(resolve => {
  const srv = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    const arq = path.join(pasta, rel);
    if (!arq.startsWith(pasta) || !fs.existsSync(arq) || fs.statSync(arq).isDirectory()) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(arq)] || 'application/octet-stream' });
    fs.createReadStream(arq).pipe(res);
  }).listen(0, '127.0.0.1', () => resolve(srv));
});
async function criarConta(email, senha) {
  const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: senha, returnSecureToken: true }) });
  const j = await r.json(); if (!j.localId) throw new Error('signUp falhou'); return j.localId;
}

const CAMERA_FALSA = () => {
  window.Html5QrcodeSupportedFormats = undefined;
  window.Html5Qrcode = class {
    constructor(id) { this.id = id; }
    async start(cfg, conf, onOk) { setTimeout(() => onOk(window.__codigo), 300); }
    async stop() {} async clear() {}
  };
  if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => ({}) }, configurable: true });
};

(async () => {
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const env = await initializeTestEnvironment({ projectId: PROJETO, firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync(path.join(raiz, 'firestore.rules'), 'utf8') } });
  await env.clearFirestore();
  const SENHA = 'Teste#12345';
  const contas = { sup: { email: 'sup@teste.local', perfil: 'supervisor' }, op: { email: 'op@teste.local', perfil: 'operador' } };
  for (const c of Object.values(contas)) c.uid = await criarConta(c.email, SENHA);
  const ids = { registro: '48854479859', dev: '48854479860', amb: '48854479861' };
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await db.doc('controle_indice/estado').set({ revisao: 0 });
    for (const c of Object.values(contas)) await db.doc('usuarios/' + c.uid).set({ uid: c.uid, nome: c.email.split('@')[0], email: c.email, perfil: c.perfil, ativo: true });
    for (const id of Object.values(ids)) await db.doc('pacotes/' + id).set({ id_pacote: id, status: 'Em Rota', rota: 'R1', cidade: 'Cidade', reserva_ativa: null });
  });
  const srv = await servir();
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await (engine === 'chromium' ? chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true }) : webkit.launch({ headless: true }));
  let falhas = 0;
  for (const perfil of ['sup', 'op']) {
    const ctx = await browser.newContext({ viewport: { width: 400, height: 850 } });
    const page = await ctx.newPage();
    const erros = [];
    page.on('console', m => { if (m.type() === 'error') erros.push(m.text()); }); page.on('pageerror', e => console.log('PAGEERR', e.message));
    await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.abort());
    for (const lib of ['app', 'auth', 'firestore']) await page.route(new RegExp('https://www\\.gstatic\\.com/firebasejs/[^/]+/firebase-' + lib + '-compat\\.js'), r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(raiz, 'node_modules/firebase/firebase-' + lib + '-compat.js'), 'utf8') }));
    await page.route(/\/js\/firebase-config\.js/, async r => {
      const resp = await r.fetch(); let corpo = await resp.text();
      corpo = corpo.replace(/inventario-log-epe01/g, PROJETO) + "\n;window.fb.auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});window.fb.db.useEmulator('127.0.0.1',8080);";
      r.fulfill({ response: resp, body: corpo });
    });
    await page.addInitScript(CAMERA_FALSA);
    await page.goto(base + 'index.html');
    await page.waitForSelector('#login-email', { state: 'visible', timeout: 15000 });
    await page.fill('#login-email', contas[perfil].email); await page.fill('#login-password', SENHA); await page.click('#login-btn');
    await page.waitForFunction(() => window.Auth && Auth.current && Auth.current(), null, { timeout: 15000 });
    const camera = async (id) => { await page.evaluate(c => { window.__codigo = c; }, id); await page.locator('button:has-text("Ligar câmera")').last().click(); };
    const passo = async (nome, fn) => {
      try { await fn(); console.log('  OK   [' + engine + '/' + perfil + '] ' + nome); }
      catch (e) { falhas++; console.log('  FALHA [' + engine + '/' + perfil + '] ' + nome + ' - ' + String(e.message).split('\n')[0]); }
    };
    await passo('Registro Fisico: leitura abre o formulario do pacote', async () => {
      await page.evaluate(() => { location.hash = 'registro'; });
      await page.waitForSelector('#scanner-mount button:has-text("Ligar câmera")');
      await camera(ids.registro);
      await page.waitForFunction(id => (document.querySelector('#form-area') || {}).innerText && document.querySelector('#form-area').innerText.includes(id), ids.registro, { timeout: 8000 });
      assert(await page.evaluate(() => !document.querySelector('.scan-diag')), 'painel visivel');
      const logTxt = await page.evaluate(() => JSON.stringify(window.__scanLog.slice(-1)[0].etapas.map(e => e.s)));
      assert(/decodificado.*getPacote:inicio.*getPacote:ok.*formulario/.test(logTxt), 'log: ' + logTxt);
      for (const id of [ids.registro, ids.dev, ids.registro]) {
        const antes = await page.evaluate(() => window.__scanLog.filter(r => r.etapas.some(e => e.s === 'formulario')).length);
        await page.waitForSelector('#scanner-mount button:has-text("Ligar câmera")', { timeout: 8000 });
        await camera(id);
        await page.waitForFunction(n => window.__scanLog.filter(r => r.etapas.some(e => e.s === 'formulario')).length > n, antes, { timeout: 8000 });
      }
      const lp = await page.evaluate(() => (firebase.firestore()._delegate || firebase.firestore())._settings.experimentalForceLongPolling);
      assert(lp === true, 'long polling nao forcado');
    });
    await passo('Registro Fisico: pacote inexistente mostra o dialogo de confirmacao', async () => {
      await page.evaluate(() => { location.hash = 'dashboard'; });
      await page.evaluate(() => { location.hash = 'registro'; });
      await page.waitForSelector('#scanner-mount button:has-text("Ligar câmera")');
      await camera('99999999999');
      await page.waitForSelector('text=não existe no inventário', { timeout: 8000 });
      await page.locator('.modal button:has-text("Cancelar"), .modal .btn-ghost').first().click();
    });
    await passo('Devolucao: leitura inclui o pacote na lista', async () => {
      await page.evaluate(() => { location.hash = 'devolucoes'; });
      await page.click('#nova-dev');
      await camera(ids.dev);
      await page.waitForFunction(id => (document.querySelector('#dev-incluidos') || {}).innerText && document.querySelector('#dev-incluidos').innerText.includes(id), ids.dev, { timeout: 8000 });
      await page.keyboard.press('Escape');
      await page.evaluate(() => { document.querySelectorAll('.modal-backdrop, .modal-overlay').forEach(e => e.remove()); });
    });
    await passo('Ambulancia: leitura inclui o pacote na lista', async () => {
      await page.evaluate(() => { location.hash = 'ambulancia'; });
      await page.click('#amb-nova');
      await camera(ids.amb);
      await page.waitForFunction(id => (document.querySelector('#amb-incluidos, #amb-lista-pacotes, .modal') || {}).innerText.includes(id) && document.querySelector('.modal').innerText.includes('Remover'), ids.amb, { timeout: 8000 });
    });
    if (erros.length) console.log('  erros de console:', [...new Set(erros)].slice(0, 5).join(' | '));
    await ctx.close();
  }
  await browser.close(); srv.close(); await env.cleanup();
  console.log(falhas ? 'FALHAS: ' + falhas : 'TODOS OK');
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
