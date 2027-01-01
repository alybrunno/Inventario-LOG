const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');
const output = 'C:/Users/muller/AppData/Local/Temp/inventariolog-108';
const project = 'demo-inventariolog';

(async () => {
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const env = await initializeTestEnvironment({ projectId: project, firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8') } });
  await env.clearFirestore();
  const accounts = {};
  for (const role of ['operador', 'supervisor', 'leitor']) {
    const email = role + '@focal108.teste';
    const response = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Teste#12345', returnSecureToken: true }) });
    const account = await response.json();
    if (!account.localId) throw new Error('Não foi possível criar conta sintética.');
    accounts[role] = { email, uid: account.localId };
  }
  const seed = async fn => { let value; await env.withSecurityRulesDisabled(async ctx => { value = await fn(ctx.firestore()); }); return value; };
  const existente = { id_pacote: '20000000002', status: 'Ambulância - Com driver 2ª Tentativa', tentativa_numero: 2, pacote_faltante: true, pacote_faltante_ambulancia_id: 'AMB-ANTIGA', pacote_faltante_em: new Date('2026-12-20T12:30:00Z'), motorista: 'Motorista Antigo', transportadora: 'MELI EXTRA', cidade: 'Recife', data_rota: '2026-12-10', motivo_sistematico: 'Ausente', outros: { itens: [1, null, 'a'] } };
  await seed(async db => {
    for (const [role, account] of Object.entries(accounts)) await db.doc('usuarios/' + account.uid).set({ uid: account.uid, nome: 'Pessoa Teste ' + role, email: account.email, perfil: role, ativo: true });
    await db.doc('controle_indice/estado').set({ revisao: 0 });
    await db.doc('motoristas/motorista teste').set({ chave: 'motorista teste', nome: 'Motorista Teste' });
    await db.doc('pacotes/20000000002').set(existente);
    await db.doc('pacotes/20000000003').set({ id_pacote: '20000000003', status: 'Pacote No Piso' });
    await db.doc('pacotes/20000000004').set({ id_pacote: '20000000004', status: 'Pacote No Piso' });
    await db.doc('pacotes/20000000007').set({ id_pacote: '20000000007', status: 'Pacote No Piso' });
    await db.doc('pacotes/20000000008').set({ id_pacote: '20000000008', status: 'Pacote No Piso' });
  });
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(root, name);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  const contexts = [];
  async function session(role) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }); contexts.push(context);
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
    const leitor = await session('leitor');
    await op.evaluate(() => Router.navigate('registro'));
    await op.waitForSelector('#lote-motorista');
    await op.fill('#lote-motorista', 'Pessoa sem cadastro'); await op.selectOption('#lote-transportadora', 'LOG SERVIÇOS'); await op.selectOption('#lote-cidade', 'Caruaru'); await op.fill('#lote-data', '2026-12-29'); await op.click('#lote-cabecalho button');
    assert.equal(await op.locator('#scanner-mount').count(), 0);
    await op.fill('#lote-motorista', 'Motorista Teste'); await op.selectOption('#lote-transportadora', 'LOG SERVIÇOS'); await op.selectOption('#lote-cidade', 'Caruaru'); await op.fill('#lote-data', '2026-12-29'); await op.click('#lote-cabecalho button');
    await op.waitForSelector('#scanner-mount input');
    async function scan(id) {
      const antes = await op.locator('.recebimento-item').count();
      await op.locator('#scanner-mount input').fill(id); await op.locator('#scanner-mount input').press('Enter');
      await op.waitForFunction(count => document.querySelectorAll('.recebimento-item').length > count && !document.querySelector('#lote-tentar'), antes, { timeout: 30000 });
      await op.waitForFunction(id => [...document.querySelectorAll('.recebimento-item')].some(item => item.textContent.includes(id) && item.textContent.includes('Recebido')), id, { timeout: 30000 });
    }
    async function undo(id) {
      await op.locator('.recebimento-item').filter({ hasText: id }).getByRole('button', { name: 'Desfazer' }).click();
      await op.locator('.modal').getByText('Confirmar', { exact: true }).click();
      await op.waitForFunction(id => [...document.querySelectorAll('.recebimento-item')].some(item => item.textContent.includes(id) && item.textContent.includes('Desfeito')), id, { timeout: 30000 });
    }
    await scan('20000000001');
    await op.waitForTimeout(5000);
    await op.screenshot({ path: path.join(output, 'lote-desktop.png'), fullPage: true });
    await op.setViewportSize({ width: 390, height: 844 }); await op.waitForTimeout(800); await op.screenshot({ path: path.join(output, 'lote-390.png'), fullPage: true });
    assert(await op.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await op.setViewportSize({ width: 1280, height: 900 });
    const info = await op.evaluate(() => { const chave = 'inventariolog:lote:' + Auth.current().uid; const principal = JSON.parse(localStorage.getItem(chave)); const auxiliar = Object.keys(localStorage).find(nome => nome.startsWith(chave + ':aba:' + principal.sessao_id + ':')); const lote = JSON.parse(localStorage.getItem(auxiliar)); return { sessao: lote.sessao_id, leitura: lote.leituras[0].leitura_id }; });
    const negado = await leitor.evaluate(async info => { try { await DB.desfazerLeitura('20000000001', info.sessao, info.leitura, Auth.current()); return 'permitido'; } catch (erro) { return erro.code; } }, info);
    assert.equal(negado, 'permission-denied');
    const exclusaoForjada = await op.evaluate(async info => {
      const reciboId = DB.idComprovanteLote(info.sessao, '20000000001');
      const outra = fb.db.collection('pacotes').doc('20000000004');
      await outra.update({ ultima_leitura_lote: reciboId });
      const lote = fb.db.batch();
      lote.delete(fb.db.collection('pacotes').doc('20000000001'));
      lote.delete(outra);
      lote.delete(fb.db.collection('comprovantes').doc(reciboId));
      lote.set(fb.db.collection('historico').doc('desfeito_' + info.leitura), { tipo: 'leitura_desfeita', id_pacote: '20000000001', operador: Auth.current().uid, data_hora: fb.firebase.firestore.FieldValue.serverTimestamp(), detalhes: { comprovante_id: reciboId, sessao_id: info.sessao, leitura_id: info.leitura } });
      let resultado;
      try { await lote.commit(); resultado = 'permitido'; } catch (erro) { resultado = erro.code; }
      await outra.update({ ultima_leitura_lote: fb.firebase.firestore.FieldValue.delete() });
      return resultado;
    }, info);
    assert.equal(exclusaoForjada, 'permission-denied');
    await undo('20000000001');
    assert.equal((await seed(db => db.doc('pacotes/20000000001').get())).exists, false);
    assert.equal((await seed(db => db.collection('comprovantes').where('id_pacote', '==', '20000000001').get())).size, 0);
    assert.equal((await seed(db => db.collection('historico').where('id_pacote', '==', '20000000001').get())).size, 2);
    const tentativaAtrasada = await op.evaluate(async info => {
      try { await DB.registrarFisico('20000000001', { transportadora: 'LOG SERVIÇOS', status: U.STATUS.NO_PISO, motorista: 'Motorista Teste', cidade: 'Caruaru', bipado_fisicamente: true }, Auth.current(), U.STATUS.EM_ROTA, { sessao_id: info.sessao, leitura_id: info.leitura }); return 'permitida'; } catch (erro) { return erro.code; }
    }, info);
    assert.equal(tentativaAtrasada, 'leitura-desfeita');
    await scan('20000000001');
    assert.equal((await seed(db => db.collection('historico').where('id_pacote', '==', '20000000001').get())).size, 3);
    console.log('OK novo: pacote removido, comprovante invalidado, histórico preservado, rebipe permitido e leitor negado');
    const antes = (await seed(db => db.doc('pacotes/20000000002').get())).data();
    await scan('20000000002'); await undo('20000000002');
    assert.deepStrictEqual((await seed(db => db.doc('pacotes/20000000002').get())).data(), antes);
    console.log('OK existente: estado integral restaurado, inclusive ciclo, faltante, campos antigos e timestamps');
    const sequencia = await op.evaluate(async () => {
      const dados = { transportadora: 'LOG SERVIÇOS', status: U.STATUS.NO_PISO, motorista: 'Motorista Teste', cidade: 'Caruaru', bipado_fisicamente: true };
      const registrar = (sessao, leitura) => DB.registrarFisico('20000000006', dados, Auth.current(), U.STATUS.EM_ROTA, { sessao_id: sessao, leitura_id: leitura });
      await DB.abrirLote('primeira', Auth.current());
      await DB.abrirLote('segunda', Auth.current());
      await registrar('primeira', 'primeira-leitura');
      await registrar('segunda', 'segunda-leitura');
      await DB.desfazerLeitura('20000000006', 'segunda', 'segunda-leitura', Auth.current());
      try { await DB.desfazerLeitura('20000000006', 'primeira', 'primeira-leitura', Auth.current()); return 'permitido'; } catch (erro) { return erro.message; }
    });
    assert.match(sequencia, /alterado após a leitura/);
    console.log('OK leitura antiga permanece bloqueada após outra leitura ser desfeita');
    const forjados = await op.evaluate(async () => {
      const id = '20000000018', sessao = 'lote-forjado', leitura = 'leitura-forjada';
      const reciboId = DB.idComprovanteLote(sessao, id), eventoId = 'registro_' + leitura;
      await DB.abrirLote(sessao, Auth.current());
      const pacote = fb.db.collection('pacotes').doc(id);
      await pacote.set({ id_pacote: id, status: U.STATUS.NO_PISO, motorista: 'Motorista Teste', ultima_leitura_lote: reciboId });
      const antes = (await pacote.get()).data();
      async function tentar(mudarPacote, incluirEvento) {
        const depois = mudarPacote ? { ...antes, status: 'Estado sintético alterado' } : { ...antes };
        const batch = fb.db.batch();
        if (mudarPacote) batch.set(pacote, depois);
        batch.set(fb.db.collection('comprovantes').doc(reciboId), { tipo: 'insucesso_registro', id_pacote: id, sessao_id: sessao, leitura_id: leitura, motorista: 'Motorista Teste', motorista_chave: 'motorista teste', estado_anterior: antes, estado_posterior: depois, evento_registro_id: eventoId });
        batch.set(fb.db.collection('controle_leitura').doc(id), { leitura_id: leitura, comprovante_id: reciboId, revisao: 1 });
        if (incluirEvento) batch.set(fb.db.collection('historico').doc(eventoId), { tipo: 'registro_fisico', id_pacote: id, operador: Auth.current().uid, data_hora: fb.firebase.firestore.FieldValue.serverTimestamp(), detalhes: { comprovante_id: reciboId, sessao_id: sessao, leitura_id: leitura } });
        try { await batch.commit(); return 'permitido'; } catch (erro) { return erro.code; }
      }
      return [await tentar(false, false), await tentar(true, false), await tentar(false, true)];
    });
    assert.deepStrictEqual(forjados, ['permission-denied', 'permission-denied', 'permission-denied']);
    assert.equal((await seed(db => db.collection('comprovantes').where('id_pacote', '==', '20000000018').get())).size, 0);
    assert.equal((await seed(db => db.collection('historico').where('id_pacote', '==', '20000000018').get())).size, 0);
    console.log('OK comprovante fabricado é negado: snapshots iguais e registro físico ausente');
    await op.evaluate(async () => {
      const dados = { transportadora: 'LOG SERVIÇOS', status: U.STATUS.NO_PISO, motorista: 'Motorista Teste', cidade: 'Caruaru', bipado_fisicamente: true };
      await DB.abrirLote('lote-sem-original', Auth.current());
      await DB.registrarFisico('20000000019', dados, Auth.current(), U.STATUS.EM_ROTA, { sessao_id: 'lote-sem-original', leitura_id: 'leitura-sem-original' });
    });
    await seed(db => db.doc('historico/registro_leitura-sem-original').delete());
    const desfazerSemOriginal = await op.evaluate(async () => {
      const id = '20000000019', sessao = 'lote-sem-original', leitura = 'leitura-sem-original';
      const reciboId = DB.idComprovanteLote(sessao, id);
      const controle = await fb.db.collection('controle_leitura').doc(id).get();
      const batch = fb.db.batch();
      batch.delete(fb.db.collection('pacotes').doc(id));
      batch.delete(fb.db.collection('comprovantes').doc(reciboId));
      batch.set(fb.db.collection('controle_leitura').doc(id), { leitura_id: null, comprovante_id: null, revisao: controle.data().revisao + 1 });
      batch.set(fb.db.collection('historico').doc('desfeito_' + leitura), { tipo: 'leitura_desfeita', id_pacote: id, operador: Auth.current().uid, data_hora: fb.firebase.firestore.FieldValue.serverTimestamp(), detalhes: { comprovante_id: reciboId, sessao_id: sessao, leitura_id: leitura } });
      try { await batch.commit(); return 'permitido'; } catch (erro) { return erro.code; }
    });
    assert.equal(desfazerSemOriginal, 'permission-denied');
    assert((await seed(db => db.doc('pacotes/20000000019').get())).exists);
    assert.equal((await seed(db => db.doc('historico/desfeito_leitura-sem-original').get())).exists, false);
    console.log('OK desfazimento direto negado quando o registro físico original está ausente');
    await scan('20000000003');
    await op.evaluate(() => { const chave = 'inventariolog:lote:' + Auth.current().uid; const principal = JSON.parse(localStorage.getItem(chave)); const auxiliar = Object.keys(localStorage).find(nome => nome.startsWith(chave + ':aba:' + principal.sessao_id + ':')); const lote = JSON.parse(localStorage.getItem(auxiliar)); lote.leituras.push({ id: 'LEGADO-SINTETICO', leitura_id: 'legado-teste', tipo: 'recebido', descricao: 'Registro anterior' }); localStorage.setItem(auxiliar, JSON.stringify(lote)); });
    await op.reload(); await op.waitForSelector('#scanner-mount');
    assert((await op.locator('.recebimento-item').filter({ hasText: 'LEGADO-SINTETICO' }).innerText()).includes('Desfazer indisponível para leitura antiga'));
    assert.equal(await op.locator('.recebimento-item').filter({ hasText: 'LEGADO-SINTETICO' }).getByRole('button', { name: 'Desfazer' }).count(), 0);
    await seed(db => db.doc('pacotes/20000000003').update({ motivo_sistematico: 'Alteração posterior' }));
    await op.locator('.recebimento-item').filter({ hasText: '20000000003' }).getByRole('button', { name: 'Desfazer' }).click();
    await op.locator('.modal').getByText('Confirmar', { exact: true }).click();
    await op.getByText(/O pacote foi alterado após a leitura/).waitFor({ timeout: 30000 });
    assert.equal((await seed(db => db.doc('pacotes/20000000003').get())).data().motivo_sistematico, 'Alteração posterior');
    const exclusao = await op.evaluate(async () => { try { await fb.db.collection('pacotes').doc('20000000004').delete(); return 'permitido'; } catch (erro) { return erro.code; } });
    assert.equal(exclusao, 'permission-denied');
    console.log('OK alteração posterior impede desfazer; operador não apaga pacote arbitrário; leitura antiga não oferece desfazer');
    const supervisor = await session('supervisor');
    const eventoSupervisorSemOriginal = await supervisor.evaluate(async () => {
      const id = '20000000019', sessao = 'lote-sem-original', leitura = 'leitura-sem-original';
      const reciboId = DB.idComprovanteLote(sessao, id);
      const batch = fb.db.batch();
      batch.delete(fb.db.collection('comprovantes').doc(reciboId));
      batch.set(fb.db.collection('historico').doc('desfeito_' + leitura), { tipo: 'leitura_desfeita', id_pacote: id, operador: Auth.current().uid, data_hora: fb.firebase.firestore.FieldValue.serverTimestamp(), detalhes: { comprovante_id: reciboId, sessao_id: sessao, leitura_id: leitura } });
      try { await batch.commit(); return 'permitido'; } catch (erro) { return erro.code; }
    });
    assert.equal(eventoSupervisorSemOriginal, 'permission-denied');
    await supervisor.evaluate(() => fb.db.collection('comprovantes').doc(DB.idComprovanteLote('lote-sem-original', '20000000019')).delete());
    assert.equal((await seed(db => db.doc('historico/desfeito_leitura-sem-original').get())).exists, false);
    console.log('OK Supervisor não cria evento sem registro original; exclusão genérica permanece');
    await supervisor.evaluate(async () => {
      const dados = { transportadora: 'LOG SERVIÇOS', status: U.STATUS.NO_PISO, motorista: 'Motorista Teste', cidade: 'Caruaru', bipado_fisicamente: true };
      await DB.abrirLote('sessao-supervisor', Auth.current());
      await DB.registrarFisico('20000000005', dados, Auth.current(), U.STATUS.EM_ROTA, { sessao_id: 'sessao-supervisor', leitura_id: 'leitura-supervisor' });
      await DB.desfazerLeitura('20000000005', 'sessao-supervisor', 'leitura-supervisor', Auth.current());
    });
    assert.equal((await seed(db => db.doc('pacotes/20000000005').get())).exists, false);
    console.log('OK Supervisor também registra e desfaz leitura');
    const aba = await op.context().newPage();
    await aba.goto(op.url()); await aba.waitForFunction(() => window.Auth && Auth.current()); await aba.evaluate(() => Router.navigate('registro')); await aba.waitForSelector('#scanner-mount');
    await op.click('#lote-encerrar'); await op.locator('.modal').getByText('Confirmar', { exact: true }).click(); await op.waitForSelector('#lote-cabecalho button');
    assert.equal(await op.locator('[data-desfazer]').count(), 0);
    await aba.waitForSelector('#lote-cabecalho button');
    assert.equal(await aba.locator('[data-desfazer]').count(), 0);
    await aba.close();
    console.log('OK lote encerrado não oferece desfazer, inclusive em outra aba');
    const aposEncerrar = await op.evaluate(async info => { try { await DB.desfazerLeitura('20000000001', info.sessao, info.leitura, Auth.current()); return 'permitido'; } catch (erro) { return erro.message; } }, info);
    assert.match(aposEncerrar, /encerrado/);

    async function testarRetomadaAposEncerramento(id, gravada) {
      await op.evaluate(() => Router.navigate('registro'));
      await op.waitForSelector('#lote-cabecalho button');
      await op.fill('#lote-motorista', 'Motorista Teste');
      await op.selectOption('#lote-transportadora', 'LOG SERVIÇOS');
      await op.selectOption('#lote-cidade', 'Caruaru');
      await op.fill('#lote-data', '2026-12-29');
      await op.click('#lote-cabecalho button');
      await op.waitForSelector('#scanner-mount input');
      await op.evaluate(gravada => {
        const original = DB.registrarFisico;
        DB.registrarFisico = async (...args) => {
          DB.registrarFisico = original;
          if (gravada) await original(...args);
          throw new Error('Falha sintética na confirmação');
        };
      }, gravada);
      await op.locator('#scanner-mount input').fill(id);
      await op.locator('#scanner-mount input').press('Enter');
      await op.waitForSelector('#lote-tentar', { timeout: 30000 });
      const dados = await op.evaluate(() => {
        const chave = 'inventariolog:lote:' + Auth.current().uid;
        const principal = JSON.parse(localStorage.getItem(chave));
        const auxiliar = Object.keys(localStorage).find(nome => nome.startsWith(chave + ':aba:' + principal.sessao_id + ':'));
        const atual = JSON.parse(localStorage.getItem(auxiliar));
        return { chave, auxiliar, sessao: atual.sessao_id, leitura: atual.pendente.comprovante.leitura_id };
      });
      const outraAba = await op.context().newPage();
      await outraAba.goto(op.url()); await outraAba.waitForFunction(() => window.Auth && Auth.current());
      await outraAba.evaluate(sessao => DB.encerrarLote(sessao, Auth.current()), dados.sessao);
      await outraAba.close();
      await op.reload(); await op.waitForSelector('#lote-tentar');
      await op.click('#lote-tentar');
      if (!gravada) {
        await op.waitForSelector('#lote-reconhecer');
        assert.match(await op.locator('.recebimento-lista').innerText(), /Não registrada/);
        await op.click('#lote-reconhecer');
      }
      await op.waitForSelector('#lote-cabecalho button');
      const resolvida = await op.evaluate(({ chave, sessao, leitura }) => {
        const prefixo = chave + ':aba:' + sessao + ':';
        const registros = Object.keys(localStorage).filter(nome => nome.startsWith(prefixo)).map(nome => JSON.parse(localStorage.getItem(nome)));
        const atual = registros.find(valor => valor.leituras.some(item => item.leitura_id === leitura && item.tipo !== 'pendente'));
        return atual && { pendente: atual.pendente, pendencias: atual.pendencias, linha: atual.leituras.find(item => item.leitura_id === leitura) };
      }, dados);
      assert(resolvida);
      assert.equal(resolvida.pendente, null);
      assert.equal(Object.keys(resolvida.pendencias || {}).length, 0);
      assert.equal(resolvida.linha.tipo, gravada ? 'recebido' : 'nao_registrado');
      if (!gravada) assert.match(resolvida.linha.descricao, /Não registrada.*lote encerrado/);
      assert.equal((await seed(db => db.doc('pacotes/' + id).get())).exists, gravada);
      assert.equal((await seed(db => db.collection('historico').where('id_pacote', '==', id).get())).size, gravada ? 1 : 0);
      assert.equal((await seed(db => db.collection('comprovantes').where('id_pacote', '==', id).get())).size, gravada ? 1 : 0);
      const direto = await op.evaluate(async ({ id, sessao, leitura }) => {
        const extra = { transportadora: 'LOG SERVIÇOS', status: U.STATUS.NO_PISO, motorista: 'Motorista Teste', cidade: 'Caruaru', bipado_fisicamente: true };
        try {
          const resultado = await DB.registrarFisico(id, extra, Auth.current(), U.STATUS.EM_ROTA, { sessao_id: sessao, leitura_id: leitura });
          return resultado.repetido ? 'repetido' : 'recebido';
        } catch (erro) { return erro.code; }
      }, { id, sessao: dados.sessao, leitura: dados.leitura });
      assert.equal(direto, gravada ? 'recebido' : 'lote-encerrado');
      await op.reload(); await op.evaluate(() => Router.navigate('registro')); await op.waitForSelector('#lote-cabecalho button');
      if (!gravada) {
        await op.fill('#lote-motorista', 'Motorista Teste');
        await op.selectOption('#lote-transportadora', 'LOG SERVIÇOS');
        await op.selectOption('#lote-cidade', 'Caruaru');
        await op.fill('#lote-data', '2026-12-29');
        await op.click('#lote-cabecalho button');
        await op.waitForSelector('#scanner-mount input');
        await scan(id);
        assert.equal((await seed(db => db.collection('historico').where('id_pacote', '==', id).get())).size, 1);
        await op.click('#lote-encerrar');
        await op.locator('.modal').getByText('Confirmar', { exact: true }).click();
        await op.waitForSelector('#lote-cabecalho button');
      }
    }
    await testarRetomadaAposEncerramento('20000000014', true);
    await testarRetomadaAposEncerramento('20000000015', false);
    console.log('OK retomada após encerramento: gravação confirmada uma vez; leitura não gravada resolvida e novo lote disponível');
    if (process.env.FOCAL_ENCERRAMENTO === '1') return;
    const invalidos = await op.evaluate(async () => {
      const dados = { motorista: 'Não Cadastrado', transportadora: 'LOG SERVIÇOS', status: U.STATUS.NO_PISO, cidade: 'Caruaru' };
      const chamadas = [() => DB.registrarFisico('20000000009', dados, Auth.current(), U.STATUS.EM_ROTA), () => DB.registrarTentativa('20000000004', { ...dados, data_rota: '2026-12-29' }, Auth.current()), () => DB.criarAmbulancia({ nome: 'Teste', motorista: dados.motorista, data_saida: '2026-12-29', pacotes: ['20000000007'] }, Auth.current())];
      return Promise.all(chamadas.map(async chamada => { try { await chamada(); return false; } catch (erro) { return /motorista cadastrado/i.test(erro.message); } }));
    });
    assert.deepStrictEqual(invalidos, [true, true, true]);
    const motoristaRules = await op.evaluate(async () => {
      try { await fb.db.collection('devolucoes').doc('AMB-MOTORISTA-LIVRE').set({ tipo: 'ambulancia', exclusao_restrita: true, nome: 'Teste', motorista: 'Não Cadastrado', motorista_chave: 'nao cadastrado', data_saida: '2026-12-29', status: 'aguardando_retirada', itens: [] }); return 'permitido'; } catch (erro) { return erro.code; }
    });
    assert.equal(motoristaRules, 'permission-denied');
    console.log('OK camada de dados recusa motorista não cadastrado em lote, tentativa e Ambulância; Rules negam Ambulância direta');

    await op.evaluate(async () => {
      const dados = { transportadora: 'LOG SERVIÇOS', status: U.STATUS.NO_PISO, motorista: 'Motorista Teste', cidade: 'Caruaru', bipado_fisicamente: true };
      await DB.abrirLote('sessao-indice', Auth.current());
      await DB.registrarFisico('20000000010', dados, Auth.current(), U.STATUS.EM_ROTA, { sessao_id: 'sessao-indice', leitura_id: 'leitura-indice' });
    });
    await seed(async db => { await db.doc('devolucoes/DEV-INDICE').set({ status: 'aberta', pacotes: ['20000000010'] }); await db.doc('indice/20000000010').set({ grupos: ['DEV-INDICE'] }); });
    const indiceApp = await op.evaluate(async () => { try { await DB.desfazerLeitura('20000000010', 'sessao-indice', 'leitura-indice', Auth.current()); return 'permitido'; } catch (erro) { return erro.message; } });
    assert.match(indiceApp, /devolução aberta/);
    const indiceRules = await op.evaluate(async () => {
      const id = '20000000010', sessao = 'sessao-indice', leitura = 'leitura-indice', recibo = DB.idComprovanteLote(sessao, id);
      const controle = await fb.db.collection('controle_leitura').doc(id).get();
      const batch = fb.db.batch();
      batch.delete(fb.db.collection('pacotes').doc(id));
      batch.delete(fb.db.collection('comprovantes').doc(recibo));
      batch.set(fb.db.collection('controle_leitura').doc(id), { leitura_id: null, comprovante_id: null, revisao: controle.data().revisao + 1 });
      batch.set(fb.db.collection('historico').doc('desfeito_' + leitura), { tipo: 'leitura_desfeita', id_pacote: id, operador: Auth.current().uid, data_hora: fb.firebase.firestore.FieldValue.serverTimestamp(), detalhes: { comprovante_id: recibo, sessao_id: sessao, leitura_id: leitura } });
      try { await batch.commit(); return 'permitido'; } catch (erro) { return erro.code; }
    });
    assert.equal(indiceRules, 'permission-denied');
    assert((await seed(db => db.doc('pacotes/20000000010').get())).exists);
    await seed(db => db.doc('pacotes/20000000012').set({ id_pacote: '20000000012', status: 'Pacote No Piso', motorista: 'Motorista Antigo' }));
    await op.evaluate(async () => {
      const dados = { transportadora: 'LOG SERVIÇOS', status: U.STATUS.NO_PISO, motorista: 'Motorista Teste', cidade: 'Caruaru', bipado_fisicamente: true };
      await DB.registrarFisico('20000000012', dados, Auth.current(), U.STATUS.EM_ROTA, { sessao_id: 'sessao-indice', leitura_id: 'leitura-existente-indice' });
    });
    await seed(async db => { await db.doc('devolucoes/DEV-INDICE').update({ pacotes: ['20000000010', '20000000012'] }); await db.doc('indice/20000000012').set({ grupos: ['DEV-INDICE'] }); });
    const restauracaoRules = await op.evaluate(async () => {
      const id = '20000000012', sessao = 'sessao-indice', leitura = 'leitura-existente-indice', recibo = DB.idComprovanteLote(sessao, id);
      const comprovante = await fb.db.collection('comprovantes').doc(recibo).get();
      const controle = await fb.db.collection('controle_leitura').doc(id).get();
      const batch = fb.db.batch();
      batch.set(fb.db.collection('pacotes').doc(id), comprovante.data().estado_anterior);
      batch.delete(fb.db.collection('comprovantes').doc(recibo));
      batch.set(fb.db.collection('controle_leitura').doc(id), { leitura_id: null, comprovante_id: null, revisao: controle.data().revisao + 1 });
      batch.set(fb.db.collection('historico').doc('desfeito_' + leitura), { tipo: 'leitura_desfeita', id_pacote: id, operador: Auth.current().uid, data_hora: fb.firebase.firestore.FieldValue.serverTimestamp(), detalhes: { comprovante_id: recibo, sessao_id: sessao, leitura_id: leitura } });
      try { await batch.commit(); return 'permitido'; } catch (erro) { return erro.code; }
    });
    assert.equal(restauracaoRules, 'permission-denied');
    await op.evaluate(async () => {
      const dados = { transportadora: 'LOG SERVIÇOS', status: U.STATUS.NO_PISO, motorista: 'Motorista Teste', cidade: 'Caruaru', bipado_fisicamente: true };
      await DB.registrarFisico('20000000013', dados, Auth.current(), U.STATUS.EM_ROTA, { sessao_id: 'sessao-indice', leitura_id: 'leitura-indice-inativo' });
    });
    await seed(async db => { await db.doc('devolucoes/DEV-FECHADA').set({ status: 'conferida', pacotes: ['20000000013'] }); await db.doc('indice/20000000013').set({ grupos: ['DEV-FECHADA'] }); });
    await op.evaluate(() => DB.desfazerLeitura('20000000013', 'sessao-indice', 'leitura-indice-inativo', Auth.current()));
    assert.equal((await seed(db => db.doc('pacotes/20000000013').get())).exists, false);
    assert.equal((await seed(db => db.doc('indice/20000000013').get())).exists, false);
    assert((await seed(db => db.doc('devolucoes/DEV-FECHADA').get())).exists);
    await seed(db => db.doc('pacotes/20000000017').set({ id_pacote: '20000000017', status: 'Pacote No Piso', motorista: 'Motorista Antigo' }));
    const estadoAnteriorIndice = (await seed(db => db.doc('pacotes/20000000017').get())).data();
    await op.evaluate(async () => {
      const dados = { transportadora: 'LOG SERVIÇOS', status: U.STATUS.NO_PISO, motorista: 'Motorista Teste', cidade: 'Caruaru', bipado_fisicamente: true };
      await DB.registrarFisico('20000000017', dados, Auth.current(), U.STATUS.EM_ROTA, { sessao_id: 'sessao-indice', leitura_id: 'leitura-existente-indice-inativo' });
    });
    await seed(async db => { await db.doc('devolucoes/DEV-FECHADA').update({ pacotes: ['20000000013', '20000000017'] }); await db.doc('indice/20000000017').set({ grupos: ['DEV-FECHADA'] }); });
    await op.evaluate(() => DB.desfazerLeitura('20000000017', 'sessao-indice', 'leitura-existente-indice-inativo', Auth.current()));
    assert.deepStrictEqual((await seed(db => db.doc('pacotes/20000000017').get())).data(), estadoAnteriorIndice);
    assert((await seed(db => db.doc('indice/20000000017').get())).exists);
    await op.evaluate(async () => {
      const dados = { transportadora: 'LOG SERVIÇOS', status: U.STATUS.NO_PISO, motorista: 'Motorista Teste', cidade: 'Caruaru', bipado_fisicamente: true };
      await DB.registrarFisico('20000000016', dados, Auth.current(), U.STATUS.EM_ROTA, { sessao_id: 'sessao-indice', leitura_id: 'leitura-evento-antigo' });
    });
    const eventoIsolado = await op.evaluate(async () => {
      const id = '20000000016', leitura = 'leitura-evento-antigo', sessao = 'sessao-indice';
      try {
        await fb.db.collection('historico').doc('desfeito_' + leitura).set({ tipo: 'leitura_desfeita', id_pacote: id, operador: Auth.current().uid, data_hora: fb.firebase.firestore.FieldValue.serverTimestamp(), detalhes: { comprovante_id: DB.idComprovanteLote(sessao, id), sessao_id: sessao, leitura_id: leitura } });
        return 'permitido';
      } catch (erro) { return erro.code; }
    });
    assert.equal(eventoIsolado, 'permission-denied');
    const eventoAntigo = await op.evaluate(() => ({ tipo: 'leitura_desfeita', id_pacote: '20000000016', operador: Auth.current().uid, detalhes: { comprovante_id: DB.idComprovanteLote('sessao-indice', '20000000016'), sessao_id: 'sessao-indice', leitura_id: 'leitura-evento-antigo' } }));
    await seed(db => db.doc('historico/desfeito_leitura-evento-antigo').set({ ...eventoAntigo, data_hora: new Date(1) }));
    const reusoEvento = await op.evaluate(async () => {
      const id = '20000000016', recibo = DB.idComprovanteLote('sessao-indice', id);
      const controle = await fb.db.collection('controle_leitura').doc(id).get();
      const batch = fb.db.batch();
      batch.delete(fb.db.collection('pacotes').doc(id));
      batch.delete(fb.db.collection('comprovantes').doc(recibo));
      batch.set(fb.db.collection('controle_leitura').doc(id), { leitura_id: null, comprovante_id: null, revisao: controle.data().revisao + 1 });
      try { await batch.commit(); return 'permitido'; } catch (erro) { return erro.code; }
    });
    assert.equal(reusoEvento, 'permission-denied');
    assert((await seed(db => db.doc('pacotes/20000000016').get())).exists);
    await seed(async db => { await db.doc('indice/20000000010').delete(); await db.doc('indice/20000000012').delete(); await db.doc('indice/20000000017').delete(); await db.doc('devolucoes/DEV-INDICE').delete(); await db.doc('devolucoes/DEV-FECHADA').delete(); });
    console.log('OK índice ativo impede desfazer; índice inativo permite remoção ou restauração; evento antigo não pode ser reutilizado');

    await op.evaluate(async () => {
      const dados = { transportadora: 'LOG SERVIÇOS', status: U.STATUS.NO_PISO, motorista: 'Motorista Teste', cidade: 'Caruaru', bipado_fisicamente: true };
      await DB.abrirLote('sessao-corrida', Auth.current());
      await DB.registrarFisico('20000000011', dados, Auth.current(), U.STATUS.EM_ROTA, { sessao_id: 'sessao-corrida', leitura_id: 'leitura-corrida' });
      const executar = fb.db.runTransaction.bind(fb.db);
      let pausou = false;
      window.liberarCorrida = null;
      window.corridaPausada = new Promise(resolve => { window.avisarCorrida = resolve; });
      fb.db.runTransaction = callback => executar(async tx => {
        const get = tx.get.bind(tx);
        tx.get = async ref => {
          const snap = await get(ref);
          if (ref.path === 'lotes/sessao-corrida' && !pausou) { pausou = true; window.avisarCorrida(); await new Promise(resolve => { window.liberarCorrida = resolve; }); }
          return snap;
        };
        return callback(tx);
      });
      window.resultadoCorrida = DB.desfazerLeitura('20000000011', 'sessao-corrida', 'leitura-corrida', Auth.current()).then(() => 'permitido', erro => erro.message).finally(() => { fb.db.runTransaction = executar; });
    });
    await op.evaluate(() => window.corridaPausada);
    const outro = await op.context().newPage(); await outro.goto(op.url()); await outro.waitForFunction(() => window.Auth && Auth.current());
    await outro.evaluate(() => DB.encerrarLote('sessao-corrida', Auth.current()));
    const corrida = await op.evaluate(async () => { window.liberarCorrida(); return window.resultadoCorrida; });
    assert.match(corrida, /encerrado/);
    assert((await seed(db => db.doc('pacotes/20000000011').get())).exists);
    const aposCorrida = await outro.evaluate(async () => { try { await DB.desfazerLeitura('20000000011', 'sessao-corrida', 'leitura-corrida', Auth.current()); return 'permitido'; } catch (erro) { return erro.message; } });
    assert.match(aposCorrida, /encerrado/);
    const encerradoRules = await outro.evaluate(async () => {
      const id = '20000000011', sessao = 'sessao-corrida', leitura = 'leitura-corrida', recibo = DB.idComprovanteLote(sessao, id);
      const controle = await fb.db.collection('controle_leitura').doc(id).get();
      const batch = fb.db.batch();
      batch.delete(fb.db.collection('pacotes').doc(id)); batch.delete(fb.db.collection('comprovantes').doc(recibo));
      batch.set(fb.db.collection('controle_leitura').doc(id), { leitura_id: null, comprovante_id: null, revisao: controle.data().revisao + 1 });
      batch.set(fb.db.collection('historico').doc('desfeito_' + leitura), { tipo: 'leitura_desfeita', id_pacote: id, operador: Auth.current().uid, data_hora: fb.firebase.firestore.FieldValue.serverTimestamp(), detalhes: { comprovante_id: recibo, sessao_id: sessao, leitura_id: leitura } });
      try { await batch.commit(); return 'permitido'; } catch (erro) { return erro.code; }
    });
    assert.equal(encerradoRules, 'permission-denied');
    await outro.close();
    console.log('OK encerramento concorrente invalida desfazer em retry e chamada direta posterior');

    await op.evaluate(() => Router.navigate('ambulancia')); await op.waitForSelector('#amb-nova'); await op.click('#amb-nova'); await op.waitForSelector('#amb-motorista');
    assert.equal(await op.locator('#amb-motoristas option').count(), 1);
    await op.fill('#amb-motorista', 'Motorista Teste');
    await op.waitForTimeout(7500);
    await op.screenshot({ path: path.join(output, 'ambulancia-desktop.png'), fullPage: true });
    await op.setViewportSize({ width: 390, height: 844 }); await op.waitForTimeout(800); await op.screenshot({ path: path.join(output, 'ambulancia-390.png'), fullPage: true });
    assert(await op.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await op.setViewportSize({ width: 1280, height: 900 });
    await op.fill('#amb-nome', 'Ambulância Teste'); await op.fill('#amb-motorista', 'Pessoa sem cadastro'); await op.fill('#amb-data', '2026-12-29');
    await op.getByRole('button', { name: 'Criar Ambulância' }).click(); await op.getByText('Selecione um motorista cadastrado.').last().waitFor();
    assert.equal((await seed(db => db.collection('devolucoes').get())).size, 0);
    await op.fill('#amb-motorista', 'Motorista Teste');
    await op.locator('#amb-scanner input').fill('20000000007'); await op.locator('#amb-scanner input').press('Enter');
    await op.locator('#amb-itens').getByText('20000000007').waitFor();
    await op.getByRole('button', { name: 'Criar Ambulância' }).click();
    await op.waitForSelector('#amb-motorista', { state: 'detached' });
    const ambulancia = await seed(db => db.collection('devolucoes').get());
    assert.equal(ambulancia.size, 1); assert.equal(ambulancia.docs[0].data().motorista, 'Motorista Teste');
    await op.evaluate(() => Router.navigate('segunda-tentativa')); await op.waitForSelector('#segunda-motorista');
    assert.equal(await op.locator('#segunda-motoristas option').count(), 1);
    await op.fill('#segunda-motorista', 'Pessoa sem cadastro'); await op.selectOption('#segunda-transp', 'LOG SERVIÇOS'); await op.click('#segunda-dados button'); await op.getByText('Selecione um motorista cadastrado.').last().waitFor();
    assert.equal((await seed(db => db.doc('pacotes/20000000004').get())).data().status, 'Pacote No Piso');
    await op.fill('#segunda-motorista', 'Motorista Teste'); await op.click('#segunda-dados button');
    await op.waitForSelector('#segunda-scanner input');
    await op.locator('#segunda-scanner input').fill('20000000004'); await op.locator('#segunda-scanner input').press('Enter');
    await op.waitForFunction(() => document.querySelector('#segunda-count').textContent === '1');
    assert.equal((await seed(db => db.doc('pacotes/20000000004').get())).data().motorista, 'Motorista Teste');
    console.log('OK Nova Ambulância e Nova Tentativa aceitam cadastro e recusam nome livre');
    await op.evaluate(() => Router.navigate('historicos')); await op.getByRole('button', { name: 'Comprovantes', exact: true }).click(); await op.waitForSelector('#hist-motoristas option', { state: 'attached' });
    await op.fill('#hist-motorista', 'Pessoa sem cadastro'); await op.click('#hist-filtrar');
    await op.locator('#hist-comprovantes').getByText('Selecione um motorista da lista de comprovantes ou cadastrados.').waitFor();
    await seed(db => db.doc('comprovantes/legado-motorista').set({ tipo: 'insucesso', motorista: 'Motorista Legado', pacotes: ['LEGADO-123'] }));
    await op.fill('#hist-motorista', 'Motorista Legado'); await op.click('#hist-filtrar');
    await op.locator('#hist-comprovantes').getByText(/Motorista: Motorista Legado/).waitFor();
    assert.equal(await op.locator('#hist-motoristas option[value="Motorista Legado"]').count(), 1);
    console.log('OK filtro de motorista inclui legado sem cadastrar nome');
    const planejamento = await op.evaluate(() => RoteirizadorDB.criar({ criado_por: Auth.current().uid, criado_por_nome: Auth.current().nome, pacotes: [{ id: '20000000008', cidade: 'Caruaru', rua: 'Rua Teste', numero: '1', latitude: '-8.2', longitude: '-35.9', rota: 'R1' }], rotas: [{ id: 'R1', cidade: 'Caruaru', meta: 5, estado: 'rascunho' }], pendencias: [], avisos: [] }));
    const rejeitaPlanejamento = await op.evaluate(async id => {
      const rejeita = async chamada => { try { await chamada(); return false; } catch (erro) { return /motorista cadastrado/i.test(erro.message); } };
      const dados = { pacotes: [{ id: '20000000008', cidade: 'Caruaru', rota: 'R1' }], rotas: [{ id: 'R1', cidade: 'Caruaru', estado: 'rascunho', intencao: { motorista: 'Não Cadastrado' } }], pendencias: [] };
      return Promise.all([
        rejeita(() => RoteirizadorDB.congelar(id, 1, 'R1', { nome: 'Teste', motorista: 'Não Cadastrado', data_saida: '2026-12-29' })),
        rejeita(() => RoteirizadorDB.criar(dados)),
        rejeita(() => RoteirizadorDB.alterar(id, 1, atual => { atual.rotas[0].intencao = { motorista: 'Não Cadastrado' }; return atual; }))
      ]);
    }, planejamento);
    assert.deepStrictEqual(rejeitaPlanejamento, [true, true, true]);
    await op.evaluate(() => Router.navigate('roteirizador')); await op.waitForSelector('#roteiro-lista button'); await op.locator('#roteiro-lista').getByRole('button', { name: 'Abrir' }).first().click(); await op.waitForSelector('[name=motorista]');
    assert.equal(await op.locator('#roteiro-motoristas option').count(), 1);
    await op.locator('[name=nome]').fill('Ambulância Planejada'); await op.locator('[name=motorista]').fill('Pessoa sem cadastro'); await op.locator('[name=data]').fill('2026-12-29'); await op.getByRole('button', { name: 'Aprovar Ambulância' }).click();
    await op.getByText('Selecione um motorista cadastrado.').last().waitFor();
    const salvo = await seed(db => db.doc('roteirizacoes/' + planejamento).get()); assert.equal(JSON.parse(salvo.data().payload).rotas[0].estado, 'rascunho');
    await op.locator('[name=motorista]').fill('Motorista Teste'); await op.getByRole('button', { name: 'Aprovar Ambulância' }).click();
    await op.waitForFunction(async id => { const doc = await fb.db.collection('roteirizacoes').doc(id).get(); return JSON.parse(doc.data().payload).rotas[0].estado === 'aprovado'; }, planejamento, { timeout: 30000 });
    let finalizado;
    for (let tentativa = 0; tentativa < 40; tentativa++) {
      const snapshot = await seed(db => db.doc('roteirizacoes/' + planejamento).get());
      finalizado = JSON.parse(snapshot.data().payload);
      if (finalizado.rotas[0].estado === 'aprovado' && finalizado.rotas[0].intencao) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert.equal(finalizado.rotas[0].estado, 'aprovado');
    assert.equal(finalizado.rotas[0].intencao.motorista, 'Motorista Teste');
    console.log('OK planejamento aceita cadastro e recusa nome livre sem congelar rota');
    console.log('TODOS OS TESTES FOCAIS 1.0.8 PASSARAM');
  } finally { for (const context of contexts) await context.close(); await browser.close(); await new Promise(resolve => server.close(resolve)); await env.cleanup(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
