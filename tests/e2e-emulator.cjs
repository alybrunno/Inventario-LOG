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
const JSPDF = process.env.JSPDF_PATH || path.join(raiz, 'node_modules/jspdf/dist/jspdf.umd.min.js');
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
    leitor: { email: 'leitor@teste.local', perfil: 'leitor', ativo: true, doc: true },
    off: { email: 'off@teste.local', perfil: 'operador', ativo: false, doc: true },
    novo: { email: 'novo@teste.local', doc: false }
  };
  for (const [k, c] of Object.entries(contas)) c.uid = await criarConta(c.email, SENHA);
  await env.withSecurityRulesDisabled(async ctx => {
    await ctx.firestore().doc('controle_indice/estado').set({ revisao: 0 });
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
    await page.route(/cdnjs\.cloudflare\.com\/ajax\/libs\/jspdf\/.*jspdf\.umd\.min\.js/, r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(JSPDF, 'utf8') }));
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
    {
      const { page, ctx, erros } = await sessao(contas.leitor);
      await aguardarLogin(page, erros);
      assert.equal(await page.evaluate(() => Auth.current().perfil), 'leitor');
      const resultado = await page.evaluate(async () => {
        const pacotes = await DB.listPacotes();
        const historico = await DB.historicoPacote('E2E2');
        const devolucoes = await DB.listDevolucoes();
        const ambulancias = await DB.listAmbulancias();
        const negar = async fn => { try { await fn(); return 'PERMITIDO'; } catch (erro) { return erro.code; } };
        return {
          pacotes: pacotes.length,
          historico: historico.length,
          devolucoes: Array.isArray(devolucoes),
          ambulancias: Array.isArray(ambulancias),
          criar: await negar(() => fb.db.collection('devolucoes').doc('LEITOR-NAO').set({ status: 'aberta', pacotes: [] })),
          alterar: await negar(() => fb.db.collection('pacotes').doc('E2E1').update({ status: 'forjado' }))
        };
      });
      assert(resultado.pacotes > 0 && resultado.historico > 0 && resultado.devolucoes && resultado.ambulancias);
      assert.equal(resultado.criar, 'permission-denied');
      assert.equal(resultado.alterar, 'permission-denied');
      ok('leitor: login, listagens e historico; criacao e alteracao generica negadas');
      await ctx.close();
    }
    // ===== Fluxos de lista em lotes e perfil Leitor (interface real, emulador) =====
    {
      const adminLer = async caminho => { let d = null; await env.withSecurityRulesDisabled(async ctx => { const s = await ctx.firestore().doc(caminho).get(); d = s.exists ? s.data() : null; }); return d; };
      const adminListar = async colecao => { let l = []; await env.withSecurityRulesDisabled(async ctx => { l = (await ctx.firestore().collection(colecao).get()).docs.map(x => ({ id: x.id, ...x.data() })); }); return l; };
      const semear = async (pref, qtd, status = 'Pacote No Piso') => {
        const ids = Array.from({ length: qtd }, (_, i) => pref + String(i).padStart(9, '0'));
        await env.withSecurityRulesDisabled(async ctx => {
          const d = ctx.firestore();
          for (let i = 0; i < ids.length; i += 400) { const b = d.batch(); ids.slice(i, i + 400).forEach(id => b.set(d.doc('pacotes/' + id), { status, motorista: 'Mot', cidade: 'Cidade', tentativa_numero: 1 })); await b.commit(); }
        });
        return ids;
      };
      const ir = async (page, rota, seletor) => { await page.evaluate(r => { location.hash = r; }, rota); await page.waitForSelector(seletor, { timeout: 15000 }); };
      const bipar = async (page, ids, contador, inicio = 0) => {
        for (let i = 0; i < ids.length; i++) {
          await page.fill('.scan-manual input', ids[i]);
          await page.press('.scan-manual input', 'Enter');
          await page.waitForFunction(([s, n]) => Number(document.querySelector(s).textContent) === n, [contador, inicio + i + 1], { timeout: 20000 });
        }
      };
      const botao = (page, texto) => page.locator('#modal-root .modal-overlay').last().locator('.modal-actions button', { hasText: texto });
      const confirmar = async (page, texto = 'Confirmar') => { await page.waitForSelector('#modal-root .modal-overlay', { timeout: 15000 }); await botao(page, texto).last().click(); };
      const aguardarTexto = (page, texto, ms = 30000) => page.waitForFunction(t => document.body.innerText.includes(t), texto, { timeout: ms });
      const indiceCoerente = async dev => {
        const g = await adminLer('devolucoes/' + dev);
        for (const p of g.pacotes) {
          assert.deepEqual((await adminLer('indice/' + p)).grupos, [dev], 'indice de ' + p);
          assert.equal((await adminLer('pacotes/' + p)).reserva_ativa.id, dev, 'reserva de ' + p);
        }
        return g;
      };
      const itemDev = async (page, id) => page.locator('#dev-list .list-item', { hasText: (await adminLer('devolucoes/' + id)).nome || id });
      const PADRAO_NOME = /^DEV\d*-\d{2}\/\d{2}\/\d{4}$/;
      const achar = async (filtro) => (await adminListar('devolucoes')).find(filtro);

      // --- Supervisor: lista de 124 pela tela, inclusao, remocao e conclusao ---
      const ids124 = await semear('101', 124);
      const extras = await semear('102', 4);
      let devGrande;
      {
        const { page, ctx, erros } = await sessao(contas.sup);
        await aguardarLogin(page, erros);
        await ir(page, 'devolucoes', '#nova-dev');
        await page.click('#nova-dev');
        await bipar(page, ids124, '#dev-count');
        await botao(page, 'Salvar Devolução').click();
        await page.waitForSelector('#dev-list .list-item:has-text("124 pacotes")', { timeout: 60000 });
        let g = await achar(x => x.pacotes && x.pacotes.length === 124);
        assert(g, 'lista de 124 criada'); devGrande = g.id;
        assert.match(g.nome, PADRAO_NOME, 'nome amigavel ' + g.nome); assert(!g.id.includes('/'), 'id tecnico sem barra');
        assert.equal(g.revisao, 7, 'revisao 7 = 7 lotes de ate 20');
        await indiceCoerente(devGrande);
        ok('supervisor (tela): lista de 124 criada em 7 lotes com indice/reserva coerentes');

        const item = async () => itemDev(page, devGrande);
        await (await item()).locator('button:has-text("Adicionar pacotes")').click();
        await page.waitForSelector('#dev-incluidos .list-item');
        await bipar(page, extras, '#dev-count', 124);
        for (let i = 0; i < 2; i++) await page.locator('#dev-incluidos .list-item button:has-text("✕")').first().click();
        await page.waitForFunction(() => Number(document.querySelector('#dev-count').textContent) === 126);
        await botao(page, 'Salvar Devolução').click();
        await page.waitForSelector('#dev-incluidos', { state: 'detached', timeout: 60000 });
        g = await indiceCoerente(devGrande);
        assert.equal(g.pacotes.length, 126);
        for (const removido of ids124.slice(0, 2)) {
          assert.deepEqual((await adminLer('indice/' + removido)).grupos, []);
          assert.equal((await adminLer('pacotes/' + removido)).reserva_ativa, null);
        }
        ok('supervisor (tela): incluiu 4 e removeu 2 em lotes; indice e reservas coerentes (126 pacotes)');
        assert.deepEqual(erros.filter(e => !ruidoCdn(e)), [], 'erros no console (supervisor/lista)');
        await ctx.close();
      }

      // --- Operador: importar CSV, criar lista, remover, conferir e concluir pela tela ---
      let devOp;
      {
        const { page, ctx, erros } = await sessao(contas.op);
        await aguardarLogin(page, erros);
        const ids25 = await semear('103', 25);
        await ir(page, 'devolucoes', '#nova-dev');
        await page.click('#nova-dev');
        await bipar(page, ids25, '#dev-count');
        await botao(page, 'Salvar Devolução').click();
        await page.waitForSelector('#dev-list .list-item:has-text("25 pacotes")', { timeout: 60000 });
        let g = await achar(x => x.pacotes && x.pacotes.length === 25 && x.operador_criacao === contas.op.uid);
        devOp = g.id; assert.equal(g.revisao, 2);
        await indiceCoerente(devOp);
        // remove 1 pela tela
        await (await itemDev(page, devOp)).locator('button:has-text("Adicionar pacotes")').click();
        await page.waitForSelector('#dev-incluidos .list-item');
        await page.locator('#dev-incluidos .list-item button:has-text("✕")').last().click();
        await botao(page, 'Salvar Devolução').click();
        await page.waitForSelector('#dev-incluidos', { state: 'detached', timeout: 60000 });
        g = await indiceCoerente(devOp); assert.equal(g.pacotes.length, 24);
        ok('operador (tela): criou lista de 25 (2 lotes) e removeu 1 pacote');

        // importacao CSV pela tela (um pacote ja esta em devolucao aberta)
        const novos = ['10400000001', '10400000002'];
        const csv = 'ROTA,PACOTE,MOTIVO,MOTORISTA,CIDADE,STATUS\nR1,' + novos[0] + ',Ausente,Fulano,Cidade,PENDENTE\nR1,' + novos[1] + ',Ausente,Fulano,Cidade,INSUCESSO\nR1,' + ids25[0] + ',Ausente,Fulano,Cidade,PENDENTE\n';
        const arquivoCsv = path.join(require('os').tmpdir(), 'e2e-import-' + engine + '.csv');
        fs.writeFileSync(arquivoCsv, csv);
        await ir(page, 'importar', '#imp-file');
        await page.setInputFiles('#imp-file', arquivoCsv);
        await page.selectOption('#imp-transp', { index: 1 });
        await page.waitForFunction(() => !document.querySelector('#imp-preview-btn').disabled);
        await page.click('#imp-preview-btn');
        await page.waitForFunction(() => !document.querySelector('#imp-confirm-btn').disabled);
        await page.click('#imp-confirm-btn');
        await aguardarTexto(page, 'Importado: 2 novos');
        assert.equal((await adminLer('pacotes/' + novos[0])).status, await page.evaluate(() => U.STATUS.EM_ROTA));
        const reservado = await adminLer('pacotes/' + ids25[0]);
        assert.equal(reservado.reserva_ativa.id, devOp); assert.equal(reservado.status, 'Pacote Aguardando Devolução');
        ok('operador (tela): importacao CSV cria pacotes novos e preserva o pacote reservado em devolucao aberta');

        // conferir e concluir pela tela (24 pacotes, 2 faltantes)
        const lista = (await adminLer('devolucoes/' + devOp)).pacotes;
        await ir(page, 'devolucoes', '#dev-list .list-item');
        await (await itemDev(page, devOp)).locator('button:has-text("Conferir")').click();
        await page.waitForSelector('#conf-ok');
        await bipar(page, lista.slice(0, 22), '#conf-ok');
        await botao(page, 'Concluir Conferência').click();
        await aguardarTexto(page, 'Gerar comprovante de devolução');
        await confirmar(page, 'Cancelar');
        g = await adminLer('devolucoes/' + devOp);
        assert.equal(g.status, 'conferida_com_faltantes'); assert.equal(g.pacotes_faltantes.length, 2); assert.equal(g.pacotes_conferidos.length, 22);
        assert.equal((await adminLer('pacotes/' + lista[0])).status, 'Pacote Devolvido');
        assert.equal((await adminLer('pacotes/' + lista[23])).status, 'Aguardando Devolução 2ª Tentativa');
        ok('operador (tela): conferiu e concluiu (22 devolvidos, 2 faltantes)');
        assert.deepEqual(erros.filter(e => !ruidoCdn(e)), [], 'erros no console (operador/lista)');

        // --- Conclusao concorrente: outra pessoa conclui enquanto os lotes estao sendo gravados ---
        const base = await semear('105', 20); const adicionais = await semear('106', 45);
        await page.evaluate(async b => { await DB.createDevolucao({ id: 'DEV-CONCORRENTE', pacotes: b, operador_criacao: Auth.current().uid }); }, base);
        const sup = await sessao(contas.sup); await aguardarLogin(sup.page, sup.erros);
        await page.exposeFunction('__concluirPorOutraPessoa', async () => {
          await sup.page.evaluate(async () => { const d = await DB.getDevolucao('DEV-CONCORRENTE'); await DB.conferirDevolucao('DEV-CONCORRENTE', d.pacotes, { uid: Auth.current().uid, nome: 'Sup' }); });
        });
        await ir(page, 'dashboard', 'body');
        await ir(page, 'devolucoes', '#dev-list .list-item');
        await (await itemDev(page, 'DEV-CONCORRENTE')).locator('button:has-text("Adicionar pacotes")').click();
        await page.waitForSelector('#dev-incluidos .list-item');
        await bipar(page, adicionais, '#dev-count', 20);
        await page.evaluate(() => {
          const original = fb.db.runTransaction.bind(fb.db); let n = 0;
          fb.db.runTransaction = async (fn, o) => { const r = await original(fn, o); n++; if (n === 1) await window.__concluirPorOutraPessoa(); return r; };
        });
        await botao(page, 'Salvar Devolução').click();
        await aguardarTexto(page, 'foi concluída por outra pessoa enquanto os pacotes eram gravados');
        await confirmar(page, 'Confirmar');
        await aguardarTexto(page, 'criada com 25 pacote');
        const fechada = await adminLer('devolucoes/DEV-CONCORRENTE');
        assert(fechada.status.startsWith('conferida'), 'continua concluida');
        assert.equal(fechada.pacotes.length, 40, '20 originais + 20 do primeiro lote');
        const nova = await achar(x => x.id !== 'DEV-CONCORRENTE' && x.pacotes && x.pacotes.length === 25 && x.pacotes.every(p => adicionais.includes(p)));
        assert(nova && nova.status === 'aberta', 'nova devolucao aberta com os 25 restantes');
        assert.match(nova.nome, PADRAO_NOME, 'nova devolucao segue o padrao: ' + nova.nome);
        await indiceCoerente(nova.id);
        for (const p of nova.pacotes) assert(!fechada.pacotes.includes(p));
        ok('operador (tela): conclusao concorrente - restantes (25) vao para NOVA devolucao apos confirmacao; a concluida nao e reaberta');
        await sup.ctx.close();
        await ctx.close();
      }

      // --- Leitor: confere Devolucao e Ambulancia, gera PDF; nao cria nem altera listas ---
      {
        const op = await sessao(contas.op); await aguardarLogin(op.page, op.erros);
        const idsLeitor = await semear('107', 124);
        const idsAmb = await semear('108', 4, 'Em Rota');
        const idsOutra = await semear('109', 3);
        const livreLeitor = await semear('110', 2);
        await op.page.evaluate(async ([a, b, c]) => {
          await DB.createDevolucao({ id: 'DEV-LEITOR', pacotes: a, operador_criacao: Auth.current().uid });
          await DB.criarAmbulancia({ id: 'AMB-LEITOR', nome: 'Rota Leitor', motorista: 'Beltrano', data_saida: '2026-12-29', pacotes: b }, Auth.current());
          await DB.createDevolucao({ id: 'DEV-OUTRA', pacotes: c, operador_criacao: Auth.current().uid });
        }, [idsLeitor, idsAmb, idsOutra]);
        await op.ctx.close();

        const { page, ctx, erros } = await sessao(contas.leitor);
        await aguardarLogin(page, erros);
        await ir(page, 'devolucoes', '#dev-list .list-item');
        assert.equal(await page.locator('#nova-dev').isVisible(), false, 'Leitor nao ve Nova Devolucao');
        const itemLeitor = (await itemDev(page, 'DEV-LEITOR'));
        assert.equal(await itemLeitor.locator('button:has-text("Adicionar pacotes")').count(), 0, 'Leitor nao ve Adicionar pacotes');
        await itemLeitor.locator('button:has-text("Conferir")').click();
        await page.waitForSelector('#conf-ok');
        await bipar(page, idsLeitor.slice(0, 120), '#conf-ok');
        await botao(page, 'Concluir Conferência').click();
        await aguardarTexto(page, 'Gerar comprovante de devolução', 60000);
        await confirmar(page, 'Confirmar');
        await page.waitForSelector('text=Exportar PDF', { timeout: 20000 });
        {
          const nomeLeitor = (await adminLer('devolucoes/DEV-LEITOR')).nome;
          const medir = () => page.evaluate(() => { const a = document.querySelector('#print-area'), w = document.querySelector('.receipt-preview'), m = document.querySelector('#modal-root .modal'); const img = a.querySelector('img.a4-logo'); return { txt: a.innerText, aw: a.scrollWidth, ac: a.clientWidth, ww: w.scrollWidth, wc: w.clientWidth, mw: m.scrollWidth, mc: m.clientWidth, colunas: [...a.querySelectorAll('th')].map(x => x.innerText), logo: img && img.complete && img.naturalWidth > 0, vw: innerWidth }; });
          const pasta = process.env.CAPTURAS_DIR; if (pasta) fs.mkdirSync(pasta, { recursive: true });
          for (const [rotulo, largura, altura] of [['desktop', 1280, 800], ['mobile-390', 390, 844]]) {
            await page.setViewportSize({ width: largura, height: altura });
            await page.waitForTimeout(400);
            const m = await medir();
            assert(m.logo, 'logo carregada (' + rotulo + ')');
            assert(m.txt.includes('LOG Inventário') && m.txt.includes('Comprovante de Devolução'), 'cabecalho novo (' + rotulo + ')');
            assert(!/Centro Logístico\s*—|Inventário LOG\s*—/.test(m.txt), 'sem modelo antigo (' + rotulo + ')');
            assert(m.txt.includes(nomeLeitor), 'nome amigavel no comprovante (' + rotulo + ')');
            assert.deepEqual(m.colunas, ['ID Pacote', 'Data Rota', 'Motivo Sist.', 'Motivo Real', 'Transp.'], 'colunas (' + rotulo + ')');
            assert(m.aw <= m.ac + 1 && m.ww <= m.wc + 1 && m.mw <= m.mc + 1, 'sem rolagem horizontal (' + rotulo + '): ' + JSON.stringify(m));
            if (pasta) await page.screenshot({ path: path.join(pasta, 'comprovante-' + rotulo + '-' + engine + '.png') });
          }
          await page.setViewportSize({ width: 1280, height: 800 });
          ok('comprovante (tela): mesmo modelo do PDF, 5 colunas, sem rolagem horizontal em 1280px e 390px');
        }
        const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('text=Exportar PDF')]);
        const arquivoPdf = path.join(require('os').tmpdir(), 'e2e-' + engine + '-' + download.suggestedFilename());
        await download.saveAs(arquivoPdf);
        const pdf = fs.readFileSync(arquivoPdf);
        assert.equal(pdf.slice(0, 4).toString(), '%PDF'); assert(pdf.length > 2000, 'PDF com conteudo');
        assert.equal(download.suggestedFilename(), 'comprovante_devolucao_DEV-LEITOR.pdf');
        const lt = await adminLer('devolucoes/DEV-LEITOR');
        assert.equal(lt.status, 'conferida_com_faltantes'); assert.equal(lt.operador_conferencia, contas.leitor.uid);
        assert.equal(lt.pacotes_conferidos.length, 120); assert.equal(lt.pacotes_faltantes.length, 4);
        assert.equal((await adminLer('pacotes/' + idsLeitor[0])).status, 'Pacote Devolvido');
        assert.equal((await adminLer('pacotes/' + idsLeitor[123])).status, 'Aguardando Devolução 2ª Tentativa');
        const comprovantes = (await adminListar('comprovantes')).filter(c => c.devolucao_id === 'DEV-LEITOR');
        assert.equal(comprovantes.length, 1); assert.equal(comprovantes[0].operador, contas.leitor.uid);
        ok('leitor (tela): conferiu Devolucao de 124 (120 ok, 4 faltantes) e gerou o PDF (' + pdf.length + ' bytes)');

        await page.locator('#modal-root .modal-overlay').last().locator('button:has-text("Fechar")').last().click().catch(() => {});
        await ir(page, 'ambulancia', '#amb-lista .list-item');
        assert.equal(await page.locator('#amb-nova').isVisible(), false, 'Leitor nao ve Nova Ambulancia');
        await page.locator('#amb-lista .list-item', { hasText: 'Rota Leitor' }).locator('button:has-text("Conferir")').click();
        await page.waitForSelector('#amb-conf-scanner .scan-manual input');
        for (let i = 0; i < 3; i++) { await page.fill('.scan-manual input', idsAmb[i]); await page.press('.scan-manual input', 'Enter'); await page.waitForFunction(n => [...document.querySelectorAll('#amb-conf-lista span')].filter(s => s.textContent === 'Conferido').length === n, i + 1, { timeout: 20000 }); }
        await botao(page, 'Finalizar conferência').click();
        await confirmar(page, 'Confirmar');
        await aguardarTexto(page, 'Ambulância expedida.', 30000);
        const amb = await adminLer('devolucoes/AMB-LEITOR');
        assert.equal(amb.status, 'expedida'); assert.equal(amb.operador_conferencia, contas.leitor.uid);
        const exp = await adminLer('pacotes/' + idsAmb[0]); assert.equal(exp.motorista, 'Beltrano'); assert.equal(exp.reserva_ativa, null);
        const falt = await adminLer('pacotes/' + idsAmb[3]); assert.equal(falt.pacote_faltante, true); assert.equal(falt.status, 'Em Rota');
        ok('leitor (tela): conferiu Ambulancia (3 expedidos, 1 faltante) sem alterar a composicao');

        const negados = await page.evaluate(async ([outra, livre]) => {
          const negar = async fn => { try { await fn(); return 'PERMITIDO'; } catch (e) { return e.code || e.message; } };
          const d = await DB.getDevolucao('DEV-OUTRA');
          return {
            criar: await negar(() => DB.createDevolucao({ pacotes: [livre], operador_criacao: 'x' })),
            incluir: await negar(() => DB.adicionarPacotesDevolucao('DEV-OUTRA', [livre], 'x')),
            remover: await negar(() => DB.removerPacotesDevolucao('DEV-OUTRA', [outra[0]], Auth.current())),
            direto: await negar(() => fb.db.collection('devolucoes').doc('DEV-OUTRA').update({ pacotes: d.pacotes.slice(1), revisao: d.revisao + 1, ultimo_lote: [d.pacotes[0]], tipo_alteracao: 'remover' })),
            indice: await negar(() => fb.db.collection('indice').doc(outra[0]).set({ grupos: [], grupo_alterado: 'DEV-OUTRA' })),
            apagarDireto: await negar(() => fb.db.collection('devolucoes').doc('DEV-OUTRA').delete()),
            conferirSemFechar: await negar(() => fb.db.collection('devolucoes').doc('DEV-OUTRA').update({ status: 'conferida', pacotes_conferidos: d.pacotes })),
            apagarPeloApp: await negar(() => DB.deleteDevolucao('DEV-OUTRA'))
          };
        }, [idsOutra, livreLeitor[0]]);
        for (const [k, v] of Object.entries(negados)) { assert.notEqual(v, 'PERMITIDO', 'leitor ' + k); if (/Direto|indice|direto|conferirSemFechar/.test(k)) assert.equal(v, 'permission-denied', 'leitor ' + k + ' => ' + v); }
        const intacta = await adminLer('devolucoes/DEV-OUTRA'); assert.equal(intacta.pacotes.length, 3); assert.equal(intacta.status, 'aberta');
        ok('leitor (tela): criar/incluir/remover/alterar indice/apagar lista => negados pelas regras; lista intacta');
        assert.deepEqual(erros.filter(e => !ruidoCdn(e) && !/permission|Missing or insufficient/i.test(e)), [], 'erros no console (leitor)');
        await ctx.close();
      }

      // --- Supervisor: conclui a lista grande e limpa a base pela tela ---
      {
        const { page, ctx, erros } = await sessao(contas.sup);
        await aguardarLogin(page, erros);
        await ir(page, 'devolucoes', '#dev-list .list-item');
        const lista = (await adminLer('devolucoes/' + devGrande)).pacotes;
        await (await itemDev(page, devGrande)).locator('button:has-text("Conferir")').click();
        await page.waitForSelector('#conf-ok');
        await bipar(page, lista.slice(0, 120), '#conf-ok');
        await botao(page, 'Concluir Conferência').click();
        await aguardarTexto(page, 'Gerar comprovante de devolução', 60000);
        await confirmar(page, 'Cancelar');
        const g = await adminLer('devolucoes/' + devGrande);
        assert.equal(g.status, 'conferida_com_faltantes'); assert.equal(g.pacotes_faltantes.length, 6);
        ok('supervisor (tela): conferiu e concluiu a lista de 126 (120 devolvidos, 6 faltantes)');
        // lista concluida nao aceita inclusao: nenhuma tela oferece 'Adicionar pacotes'
        assert.equal(await (await itemDev(page, devGrande)).locator('button:has-text("Adicionar pacotes")').count(), 0);

        await ir(page, 'gerenciamento', '#ger-wipe-btn');
        await page.click('#ger-wipe-btn');
        await confirmar(page, 'Confirmar'); await confirmar(page, 'Confirmar');
        try { await aguardarTexto(page, 'Base limpa', 90000); }
        catch (e) { console.error('DIAG limpeza:', (await page.evaluate(() => document.body.innerText)).slice(-600), '|', erros.slice(-5).join(' | ')); throw e; }
        assert.equal((await adminListar('pacotes')).length, 0); assert.equal((await adminListar('indice')).length, 0);
        assert.equal((await adminListar('conferencias')).length, 0);
        const restantes = await adminListar('devolucoes'); assert(restantes.every(x => x.tipo === 'ambulancia'), 'so Ambulancias sobram');
        assert.equal(typeof (await adminLer('controle_indice/estado')).revisao, 'number');
        ok('supervisor (tela): limpeza total apaga pacotes/devolucoes/indice/conferencias e mantem o controle do indice');
        await ctx.close();
      }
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
