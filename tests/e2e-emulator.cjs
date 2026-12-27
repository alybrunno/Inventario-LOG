// Smoke e2e contra os emuladores locais (Auth + Firestore, projeto demo): serve a pasta indicada
// (dist/ ou a fonte), carrega o SDK do Firebase de node_modules, loga com contas do emulador sob as
// regras de firestore.rules, percorre as rotas e roda o código real do app (DB.*) no navegador.
// Nunca toca a produção: o config é reescrito em memória para o emulador.
// Uso: node tests/run-e2e.mjs <pasta> <chromium|webkit>   (ver tests/run-e2e.mjs)
const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert');

const raiz = path.resolve(__dirname, '..');
const pasta = path.resolve(raiz, process.argv[2] || 'dist');
const engine = process.argv[3] || 'chromium';
const PW = process.env.PLAYWRIGHT_PATH || 'playwright';
const { chromium, webkit } = require(PW);
const PROJETO = 'demo-inventariolog';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function servir() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
      const arq = path.join(pasta, rel);
      if (!arq.startsWith(pasta) || !fs.existsSync(arq) || fs.statSync(arq).isDirectory()) { res.writeHead(404); return res.end('404'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(arq)] || 'application/octet-stream' });
      fs.createReadStream(arq).pipe(res);
    }).listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function criarConta(email, senha) {
  const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: senha, returnSecureToken: true })
  });
  const j = await r.json();
  if (!j.localId) throw new Error('signUp falhou: ' + JSON.stringify(j));
  return j.localId;
}

(async () => {
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const env = await initializeTestEnvironment({ projectId: PROJETO, firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync(path.join(raiz, 'firestore.rules'), 'utf8') } });
  await env.clearFirestore();
  const SENHA = 'Teste#12345';
  const contas = {
    sup: { email: 'sup@teste.local', perfil: 'supervisor', ativo: true, doc: true },
    op: { email: 'op@teste.local', perfil: 'operador', ativo: true, doc: true },
    off: { email: 'off@teste.local', perfil: 'operador', ativo: false, doc: true },
    novo: { email: 'novo@teste.local', doc: false }
  };
  for (const [k, c] of Object.entries(contas)) c.uid = await criarConta(c.email, SENHA);
  await env.withSecurityRulesDisabled(async ctx => {
    for (const c of Object.values(contas)) if (c.doc) await ctx.firestore().doc('usuarios/' + c.uid).set({ uid: c.uid, nome: c.email.split('@')[0], email: c.email, perfil: c.perfil, ativo: c.ativo });
  });

  const srv = await servir();
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await (engine === 'chromium'
    ? chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true })
    : webkit.launch({ headless: true }));
  const resultados = [];
  const ok = (nome, extra) => { resultados.push({ nome, ok: true }); console.log('  OK   ' + nome + (extra ? ' - ' + extra : '')); };

  async function sessao(conta, rotas) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    const erros = [];
    page.on('pageerror', e => erros.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') erros.push('console: ' + m.text()); });
    // Playwright aplica primeiro a rota registrada por último: o bloqueio genérico vem antes das exceções.
    await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.abort());
    for (const lib of ['app', 'auth', 'firestore']) {
      await page.route(new RegExp('https://www\\.gstatic\\.com/firebasejs/[^/]+/firebase-' + lib + '-compat\\.js'), r =>
        r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(raiz, 'node_modules/firebase/firebase-' + lib + '-compat.js'), 'utf8') }));
    }
    await page.route(/\/js\/firebase-config\.js/, async r => {
      const resp = await r.fetch();
      let corpo = await resp.text();
      assert(corpo.includes('inventario-log-epe01'), 'config esperado');
      corpo = corpo.replace(/inventario-log-epe01/g, PROJETO) + "\n;window.fb.auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});window.fb.db.useEmulator('127.0.0.1',8080);";
      r.fulfill({ response: resp, body: corpo });
    });
    await page.goto(base + 'index.html');
    await page.waitForSelector('#login-email', { state: 'visible', timeout: 15000 });
    await page.fill('#login-email', conta.email);
    await page.fill('#login-password', SENHA);
    await page.click('#login-btn');
    return { page, ctx, erros };
  }
  async function aguardarLogin(page, erros) {
    try { await page.waitForFunction(() => window.Auth && Auth.current && Auth.current(), null, { timeout: 15000 }); }
    catch (e) {
      console.error('Login nao concluiu. Erros:', erros.join(' | '));
      console.error('Mensagem de login:', await page.evaluate(() => (document.querySelector('#login-error') || {}).innerText));
      console.error('typeof Auth:', await page.evaluate(() => typeof window.Auth));
      throw e;
    }
  }
  const ruidoCdn = e => /net::ERR_FAILED|Failed to load resource|html5-qrcode|jspdf|leaflet|Leaflet|Html5Qrcode|jsPDF|ERR_BLOCKED/i.test(e);

  try {
    // 1) Supervisor: login + todas as rotas
    {
      const { page, ctx, erros } = await sessao(contas.sup);
      await aguardarLogin(page, erros);
      assert.equal(await page.evaluate(() => Auth.current().perfil), 'supervisor'); ok('supervisor: login com conta do emulador');
      const rotas = ['dashboard', 'importar', 'registro', 'segunda-tentativa', 'ambulancia', 'roteirizador', 'devolucoes', 'lote', 'historicos', 'usuarios', 'gerenciamento'];
      for (const rota of rotas) {
        await page.evaluate(r => { location.hash = r; }, rota);
        await page.waitForFunction(() => (document.querySelector("#view-app, main, #app-content, #page-container") || document.body).innerText.trim().length > 20, null, { timeout: 10000 });
        const vazio = await page.evaluate(() => (document.querySelector('#view-app, main, #app-content, #page-container') || document.body).innerText.trim().length);
        assert(vazio > 20, 'rota ' + rota + ' vazia');
      }
      ok('supervisor: ' + rotas.length + ' rotas renderizam');
      const lista = await page.evaluate(async () => (await DB.listUsuarios()).length);
      assert(lista >= 3); ok('supervisor: DB.listUsuarios (' + lista + ' usuarios) sob as regras');
      const csv = await page.evaluate(() => [U.csvCell('=1+1'), U.csvCell('+55'), U.csvCell('-1'), U.csvCell('@x'), U.csvCell('ok')]);
      assert.deepEqual(csv, ["'=1+1", "'+55", "'-1", "'@x", 'ok']); ok('U.csvCell no bundle servido');
      const ruins = erros.filter(e => !ruidoCdn(e));
      assert.deepEqual(ruins, [], 'erros no console (supervisor): ' + ruins.join(' | ')); ok('supervisor: sem erros no console/pageerror');
      await ctx.close();
    }
    // 2) Operador: fluxos reais via DB.* e negacoes
    {
      const { page, ctx, erros } = await sessao(contas.op);
      await aguardarLogin(page, erros);
      assert.equal(await page.evaluate(() => Auth.current().perfil), 'operador'); ok('operador: login');
      for (const rota of ['dashboard', 'importar', 'registro', 'segunda-tentativa', 'ambulancia', 'roteirizador', 'devolucoes', 'lote', 'historicos']) {
        await page.evaluate(r => { location.hash = r; }, rota); await page.waitForFunction(() => document.body.innerText.trim().length > 20, null, { timeout: 10000 });
      }
      ok('operador: rotas diarias renderizam');
      const fluxo = await page.evaluate(async () => {
        const out = {};
        const op = { uid: Auth.current().uid, nome: 'Operador' };
        await DB.importarPacote('E2E1', { motorista: 'M', cidade: 'C' }, 'PENDENTE', { devolucoesAbertas: [] }); out.importar = true;
        const r = await DB.registrarFisico('E2E2', { id_pacote: 'E2E2', transportadora: 'LOG SERVIÇOS', motorista: 'M', data_rota: '2026-12-24', motivo_real: 'Ausente', motivo_sistematico: 'Ausente', cidade: 'C', tentativa_reversao: null, bipado_fisicamente: true, status: U.STATUS.NO_PISO }, op, U.STATUS.EM_ROTA, { id: 'CMP-E2E2' });
        out.registro = !!r;
        out.historico = (await DB.historicoPacote('E2E2')).length > 0;
        out.listas = [(await DB.listPacotes()).length > 0, Array.isArray(await DB.listDevolucoes()), Array.isArray(await DB.listAmbulancias())];
        const negar = async f => { try { await f(); return 'PERMITIDO'; } catch (e) { return e.code; } };
        out.negados = {
          virarSupervisor: await negar(() => DB.updateUsuario(op.uid, { perfil: 'supervisor' })),
          apagarPacote: await negar(() => DB.deletePacote('E2E1')),
          apagarHistorico: await negar(() => fb.db.collection('historico').limit(1).get().then(s => s.docs[0].ref.delete()))
        };
        return out;
      });
      assert.equal(fluxo.importar && fluxo.registro && fluxo.historico, true); assert(fluxo.listas.every(Boolean));
      ok('operador: importar, registro fisico, historico e listagens (codigo real do app)');
      for (const [k, v] of Object.entries(fluxo.negados)) assert.equal(v, 'permission-denied', k + ' => ' + v);
      ok('operador: virar supervisor / apagar pacote / apagar historico => permission-denied');
      const ruins = erros.filter(e => !ruidoCdn(e) && !/permission|Missing or insufficient/i.test(e));
      assert.deepEqual(ruins, [], 'erros no console (operador): ' + ruins.join(' | ')); ok('operador: sem erros inesperados no console');
      await ctx.close();
    }
    // 3) Conta nova (sem doc): ensureUsuario cria como operador
    {
      const { page, ctx, erros } = await sessao(contas.novo);
      await aguardarLogin(page, erros);
      const info = await page.evaluate(async () => { const u = await DB.getUsuario(Auth.current().uid); return { perfil: u && u.perfil, incompleto: !!Auth.current()._perfilIncompleto }; });
      assert.equal(info.perfil, 'operador', 'doc nao criado; fallback=' + info.incompleto + '; erros: ' + erros.join(' | ')); ok('conta nova: doc criado automaticamente como operador');
      await ctx.close();
    }
    // 4) Desativado: sem acesso
    {
      const { page, ctx } = await sessao(contas.off);
      await page.waitForFunction(() => !(window.Auth && Auth.current && Auth.current()), null, { timeout: 10000 }).catch(() => {});
      const logado = await page.evaluate(() => !!(window.Auth && Auth.current && Auth.current()));
      const leitura = await page.evaluate(async () => { try { await fb.db.collection('pacotes').limit(1).get(); return 'PERMITIDO'; } catch (e) { return e.code; } });
      assert.equal(leitura, 'permission-denied');
      ok('desativado: leitura de pacotes negada pelas regras (app ' + (logado ? 'manteve sessao' : 'bloqueou a sessao') + ')');
      await ctx.close();
    }
  } finally {
    await browser.close(); srv.close(); await env.cleanup();
  }
  console.log(`\n${resultados.length} verificacoes OK [${engine}] em ${pasta}`);
})().catch(e => { console.error('FALHA e2e:', e && e.stack || e); process.exit(1); });
