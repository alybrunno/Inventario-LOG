const fs = require('fs');
const path = require('path');
const http = require('http');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(__dirname, '..');
const output = 'C:/Users/muller/AppData/Local/Temp/inventariolog-1010';
const project = 'demo-inventariolog';

(async () => {
  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const env = await initializeTestEnvironment({ projectId: project, firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8') } });
  await env.clearFirestore();
  const response = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'operador@focal1010.teste', password: 'Teste#12345', returnSecureToken: true }) });
  const account = await response.json();
  if (!account.localId) throw new Error('Não foi possível criar conta sintética.');
  const seed = async fn => { let result; await env.withSecurityRulesDisabled(async ctx => { result = await fn(ctx.firestore()); }); return result; };
  await seed(async db => {
    await db.doc('usuarios/' + account.localId).set({ uid: account.localId, nome: 'Operador Teste', email: account.email, perfil: 'operador', ativo: true });
    await db.doc('controle_indice/estado').set({ revisao: 0 });
    await db.doc('motoristas/motorista teste').set({ chave: 'motorista teste', nome: 'Motorista Teste' });
    await db.doc('motoristas/motorista outro').set({ chave: 'motorista outro', nome: 'Motorista Outro' });
    const pacotes = {
      '40000000001': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000002': { status: 'Para 3ª tentativa', tentativa_numero: 2 },
      '40000000003': { status: 'Pacote Entregue', tentativa_numero: 1 },
      '40000000004': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000005': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000006': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000007': { status: 'Pacote No Piso', tentativa_numero: 1, reserva_ativa: { tipo: 'ambulancia', id: 'AMB-TESTE' } },
      '40000000008': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000009': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000010': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000011': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000012': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000013': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000014': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000015': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000016': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000017': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000018': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000019': { status: 'Pacote No Piso', tentativa_numero: 1 },
      '40000000020': { status: 'Pacote No Piso', tentativa_numero: 1 }
    };
    for (const [id, dados] of Object.entries(pacotes)) await db.doc('pacotes/' + id).set({ id_pacote: id, ...dados });
    for (let numero = 21; numero <= 30; numero++) await db.doc('pacotes/400000000' + numero).set({ id_pacote: '400000000' + numero, status: 'Pacote No Piso', tentativa_numero: 1, motorista: 'Legado', data_rota: '2026-01-01', extra_legado: { valor: 'preservar' } });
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
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
  for (const lib of ['app', 'auth', 'firestore']) await context.route(new RegExp('https://www\\.gstatic\\.com/firebasejs/[^/]+/firebase-' + lib + '-compat\\.js'), route => route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'node_modules/firebase/firebase-' + lib + '-compat.js'), 'utf8') }));
  await context.route(/\/js\/firebase-config\.js/, async route => { const result = await route.fetch(); const body = (await result.text()).replace(/inventario-log-epe01/g, project) + "\n;window.fb.auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});window.fb.db.useEmulator('127.0.0.1',8080);"; await route.fulfill({ response: result, body }); });
  const page = await context.newPage();
  try {
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.fill('#login-email', account.email); await page.fill('#login-password', 'Teste#12345'); await page.click('#login-btn'); await page.waitForFunction(() => window.Auth && Auth.current());
    await seed(async db => {
      await db.doc('pacotes/44000000000').set({ id_pacote: '44000000000', status: 'Pacote No Piso', tentativa_numero: 1, ultima_saida_lote: 'identidade-igual' });
    });
    const identidadeIgualNegada = await page.evaluate(async () => {
      await DB.abrirLote('identidade-igual', Auth.current());
      try {
        await DB.registrarTentativa('44000000000', { motorista: 'Motorista Teste', data_rota: '2026-12-31', transportadora: 'LOG SERVIÇOS', sessao_id: 'identidade-igual', leitura_id: 'identidade-igual' }, Auth.current());
        return false;
      } catch (erro) { return erro.code === 'permission-denied'; }
    });
    assert(identidadeIgualNegada);
    console.log('OK nova prova com marca anterior igual à identidade é negada');
    const legado = execFileSync('git', ['show', 'd07aafe:js/db.js'], { cwd: root, encoding: 'utf8' });
    const lotesCusto = [
      { grupo: 'custo-atual-10', inicio: 41000000000, tamanho: 10, legado: false, todasAtivas: true },
      { grupo: 'custo-atual-20', inicio: 42000000000, tamanho: 20, legado: false },
      { grupo: 'custo-legado-20', inicio: 43000000000, tamanho: 20, legado: true },
      { grupo: 'custo-incluir-atual', inicio: 45000000000, tamanho: 21, legado: false, incluir: true, misto: true },
      { grupo: 'custo-incluir-legado', inicio: 46000000000, tamanho: 21, legado: true, incluir: true, misto: true }
    ];
    for (const caso of lotesCusto) {
      const ids = Array.from({ length: caso.tamanho }, (_, numero) => String(caso.inicio + numero));
      await seed(async db => {
        for (let numero = 0; numero < ids.length; numero++) {
          const id = ids[numero], leitura = `custo-${id}`;
          const anterior = { id_pacote: id, status: 'Pacote No Piso', tentativa_numero: 1 };
          const posterior = caso.misto && numero % 3 === 2 ? anterior : { ...anterior, status: 'Pacote Com Motorista 2ª Tentativa', tentativa_numero: 2, ultima_saida_lote: leitura };
          await db.doc('pacotes/' + id).set(posterior);
          if (posterior.ultima_saida_lote) await db.doc('comprovantes_saida/' + leitura).set({ id_pacote: id, status: caso.todasAtivas || numero % 2 === 0 ? 'ativa' : 'desfeita', estado_anterior: anterior, estado_posterior: posterior });
        }
      });
      await page.evaluate(async ({ caso, ids, legado }) => {
        const atual = window.DB;
        if (caso.legado) (0, eval)(legado);
        try {
          await DB.createDevolucao({ id: caso.grupo, pacotes: caso.incluir ? ids.slice(0, 1) : ids, operador_criacao: Auth.current().uid });
          if (caso.incluir) await DB.adicionarPacotesDevolucao(caso.grupo, ids.slice(1), Auth.current().uid);
        }
        finally { window.DB = atual; }
      }, { caso, ids, legado });
      await seed(async db => {
        const grupo = (await db.doc('devolucoes/' + caso.grupo).get()).data();
        assert.equal(grupo.pacotes.length, caso.tamanho);
        assert.equal(grupo.revisao, caso.incluir ? 2 : 1);
        assert((await db.doc('contadores_devolucao/' + grupo.nome_dia).get()).data().n >= grupo.nome_seq);
        assert((await db.doc('controle_indice/estado').get()).data().revisao >= grupo.revisao);
        for (const id of ids) {
          const pacote = (await db.doc('pacotes/' + id).get()).data();
          const indice = (await db.doc('indice/' + id).get()).data();
          assert.equal(pacote.reserva_ativa.id, caso.grupo);
          const numero = ids.indexOf(id);
          assert.equal(pacote.ultima_saida_lote || null, caso.misto && numero % 3 === 2 ? null : 'custo-' + id);
          assert.deepStrictEqual(indice.grupos, [caso.grupo]);
        }
        const eventos = await db.collection('historico').where('detalhes.devolucao_id', '==', caso.grupo).get();
        assert.equal(eventos.size, caso.tamanho);
      });
    }
    await page.evaluate(async () => {
      const ids = Array.from({ length: 10 }, (_, numero) => String(42000000000 + numero));
      await DB.removerPacotesDevolucao('custo-atual-20', ids, Auth.current());
      await DB.adicionarPacotesDevolucao('custo-atual-20', ids, Auth.current().uid);
      await DB.conferirDevolucao('custo-atual-10', Array.from({ length: 10 }, (_, numero) => String(41000000000 + numero)), Auth.current());
    });
    await seed(async db => {
      assert.equal((await db.doc('devolucoes/custo-atual-10').get()).data().status, 'conferida');
      assert.equal((await db.doc('devolucoes/custo-atual-20').get()).data().revisao, 3);
    });
    await seed(async db => {
      for (const id of ['44000000001', '44000000002']) await db.doc('pacotes/' + id).set({ id_pacote: id, status: 'Pacote No Piso', tentativa_numero: 1 });
    });
    const fluxosMarcados = await page.evaluate(async () => {
      const operador = Auth.current(), sessao = 'custo-fluxos';
      await DB.abrirLote(sessao, operador);
      for (const id of ['44000000001', '44000000002']) await DB.registrarTentativa(id, { motorista: 'Motorista Teste', data_rota: '2026-12-31', transportadora: 'LOG SERVIÇOS', sessao_id: sessao, leitura_id: 'saida-' + id }, operador);
      await DB.setStatus({ id: '44000000001' }, DB.STATUS.ENTREGUE, { operador: operador.uid });
      await DB.registrarFisico('44000000002', { motorista: 'Motorista Teste', transportadora: 'LOG SERVIÇOS' }, operador, null);
      const recusas = [];
      for (const id of ['44000000001', '44000000002']) {
        try { await DB.desfazerTentativa(id, sessao, 'saida-' + id, operador); recusas.push(false); }
        catch (erro) { recusas.push(/alterado após/.test(erro.message)); }
      }
      return recusas;
    });
    assert.deepStrictEqual(fluxosMarcados, [true, true]);
    console.log('OK status e recebimento preservam marca e impedem desfazer após alteração');
    console.log('OK composição real 10 e 20 marcas ativas/inativas, cliente anterior, remoção, reinclusão, conferência e índices');
    await page.evaluate(() => Router.navigate('segunda-tentativa'));
    await page.waitForSelector('#segunda-motorista');
    await page.fill('#segunda-motorista', 'Não cadastrado'); await page.fill('#segunda-data', '2026-12-31'); await page.selectOption('#segunda-transp', 'LOG SERVIÇOS'); await page.click('#segunda-dados button');
    assert.equal(await page.locator('#segunda-scanner').count(), 0);
    const rejeitado = await page.evaluate(async () => { try { await DB.registrarTentativa('40000000001', { motorista: 'Não cadastrado', data_rota: '2026-12-31', transportadora: 'LOG SERVIÇOS' }, Auth.current()); return false; } catch (_) { return true; } });
    assert(rejeitado);
    const outraAba = await context.newPage();
    await outraAba.goto('http://127.0.0.1:' + server.address().port + '/');
    await outraAba.waitForFunction(() => window.Auth && Auth.current());
    await outraAba.evaluate(() => Router.navigate('segunda-tentativa'));
    await outraAba.waitForSelector('#segunda-motorista');
    await outraAba.fill('#segunda-motorista', 'Motorista Outro'); await outraAba.fill('#segunda-data', '2026-12-31'); await outraAba.selectOption('#segunda-transp', 'MELI EXTRA'); await outraAba.fill('#segunda-rota', 'Cabeçalho B');
    await page.evaluate(() => {
      const original = DB.abrirLote;
      DB.abrirLote = async (...args) => {
        DB.abrirLote = original;
        await new Promise(resolve => { window.__abrirSaida = resolve; });
        return original(...args);
      };
    });
    await page.fill('#segunda-motorista', 'Motorista Teste'); await page.fill('#segunda-rota', 'Rota Teste'); await page.fill('#segunda-observacao', 'Observação sintética'); await page.click('#segunda-dados button');
    await page.waitForFunction(() => typeof window.__abrirSaida === 'function');
    await outraAba.click('#segunda-dados button');
    await page.evaluate(() => window.__abrirSaida());
    await page.waitForSelector('#segunda-scanner input');
    await outraAba.waitForFunction(() => [...document.querySelectorAll('#toast-container .toast')].some(el => el.textContent.includes('Já existe uma saída')));
    assert.equal(await outraAba.locator('#segunda-motorista').inputValue(), 'Motorista Outro');
    assert.equal(await outraAba.locator('#segunda-rota').inputValue(), 'Cabeçalho B');
    assert.equal(await outraAba.locator('#segunda-rota').isDisabled(), false);
    assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes(':saida:') && key.includes(':sessao:') && ['aberto', 'abrindo'].includes(JSON.parse(localStorage.getItem(key)).status)).length), 1);
    await outraAba.reload(); await outraAba.waitForSelector('#segunda-scanner input');
    assert.equal(await outraAba.locator('#segunda-rota').inputValue(), 'Rota Teste');
    console.log('OK duas abas disputam abertura; cabeçalho divergente não é trocado');
    assert(await page.locator('#segunda-motorista').isDisabled());
    async function scan(id, resultado) {
      const antes = await page.locator('#segunda-list .recebimento-item').count();
      await page.locator('#segunda-scanner input').fill(id); await page.locator('#segunda-scanner input').press('Enter');
      await page.waitForFunction(count => document.querySelectorAll('#segunda-list .recebimento-item').length > count, antes, { timeout: 30000 });
      await page.waitForFunction(({ id, resultado }) => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes(id) && item.textContent.includes(resultado)), { id, resultado }, { timeout: 30000 });
    }
    const pacoteAntes = (await seed(db => db.doc('pacotes/40000000001').get())).data();
    await scan('40000000001', 'Enviado para 2ª tentativa');
    await page.reload(); await page.waitForSelector('#segunda-scanner input');
    const itemDesfazer = page.locator('#segunda-list .recebimento-item').filter({ hasText: '40000000001' });
    await itemDesfazer.getByRole('button', { name: 'Desfazer', exact: true }).click();
    assert.match(await page.locator('.modal').innerText(), /40000000001/);
    await page.locator('.modal').getByText('Confirmar', { exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes('40000000001') && item.textContent.includes('Desfeito')), null, { timeout: 30000 });
    assert.deepStrictEqual((await seed(db => db.doc('pacotes/40000000001').get())).data(), pacoteAntes);
    await outraAba.reload(); await outraAba.waitForSelector('#segunda-scanner input');
    assert.match(await outraAba.locator('#segunda-list .recebimento-item').filter({ hasText: '40000000001' }).innerText(), /Desfeito/);
    await scan('40000000001', 'Enviado para 2ª tentativa');
    assert.equal((await page.evaluate(() => DB.historicoPacote('40000000001'))).filter(item => item.tipo === 'tentativa_desfeita').length, 1);
    await scan('40000000003', 'Recusado');
    await scan('40000000002', 'Enviado para 3ª tentativa');
    await scan('40000000007', 'Recusado');
    assert.equal(await page.locator('#segunda-count').innerText(), '2');
    assert.equal((await seed(db => db.doc('pacotes/40000000001').get())).data().tentativa_numero, 2);
    assert.equal((await seed(db => db.doc('pacotes/40000000002').get())).data().tentativa_numero, 3);
    assert.equal((await seed(db => db.doc('pacotes/40000000003').get())).data().status, 'Pacote Entregue');
    assert.equal((await seed(db => db.doc('pacotes/40000000007').get())).data().status, 'Pacote No Piso');
    await scan('40000000001', 'Já enviado');
    assert.equal((await page.evaluate(() => DB.historicoPacote('40000000001'))).filter(item => item.tipo === 'tentativa_entrega').length, 2);
    await scan('40000000021', 'Enviado para 2ª tentativa');
    await page.evaluate(() => {
      const original = DB.desfazerTentativa;
      DB.desfazerTentativa = async (...args) => { DB.desfazerTentativa = original; await original(...args); throw Object.assign(new Error('resposta perdida'), { code: 'unavailable' }); };
    });
    await page.locator('#segunda-list .recebimento-item').filter({ hasText: '40000000021' }).getByRole('button', { name: 'Desfazer', exact: true }).click();
    await page.locator('.modal').getByText('Confirmar', { exact: true }).click();
    await page.waitForSelector('[data-desfazer]');
    await page.reload();
    await page.getByRole('button', { name: 'Confirmar desfazer pendente' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes('40000000021') && item.textContent.includes('Desfeito')), null, { timeout: 30000 });
    assert.equal((await page.evaluate(() => DB.historicoPacote('40000000021'))).filter(item => item.tipo === 'tentativa_desfeita').length, 1);
    assert.equal((await seed(db => db.doc('pacotes/40000000021').get())).data().motorista, 'Legado');
    console.log('OK desfazer pela interface após recarga; resposta perdida confirmada sem segunda mutação');
    console.log('OK motorista cadastrado obrigatório; vários pacotes, 2ª/3ª, inelegível e reservado recusados; repetido sem evento duplicado');
    await page.waitForFunction(() => !document.querySelector('#toast-container .toast'), null, { timeout: 12000 });
    await page.screenshot({ path: path.join(output, 'saida-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(700); await page.locator('#segunda-list').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(output, 'saida-390.png'), fullPage: true });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.reload(); await page.waitForSelector('#segunda-scanner input');
    assert.equal(await page.locator('#segunda-count').innerText(), '2');
    assert.equal(await page.locator('#segunda-motorista').inputValue(), 'Motorista Teste');
    await scan('40000000004', 'Enviado para 2ª tentativa');
    console.log('OK recarga preserva cabeçalho bloqueado, itens e novas leituras');
    await page.evaluate(() => { const original = DB.registrarTentativa; DB.registrarTentativa = async (...args) => { DB.registrarTentativa = original; await original(...args); throw Object.assign(new Error('resposta perdida'), { code: 'unavailable' }); }; });
    await scan('40000000005', 'Aguardando');
    await page.reload(); await page.waitForSelector('#segunda-retry'); await page.click('#segunda-retry');
    await page.waitForFunction(() => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes('40000000005') && item.textContent.includes('Enviado para 2ª tentativa')), null, { timeout: 30000 });
    assert.equal((await page.evaluate(() => DB.historicoPacote('40000000005'))).filter(item => item.tipo === 'tentativa_entrega').length, 1);
    await page.evaluate(() => { const original = DB.registrarTentativa; DB.registrarTentativa = async () => { DB.registrarTentativa = original; throw Object.assign(new Error('sem rede'), { code: 'unavailable' }); }; });
    await scan('40000000006', 'Aguardando');
    await page.reload(); await page.waitForSelector('#segunda-retry'); await page.click('#segunda-retry');
    await page.waitForFunction(() => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes('40000000006') && item.textContent.includes('Enviado para 2ª tentativa')), null, { timeout: 30000 });
    assert.equal((await page.evaluate(() => DB.historicoPacote('40000000006'))).filter(item => item.tipo === 'tentativa_entrega').length, 1);
    console.log('OK pendência recuperada após recarga: resposta perdida e falha anterior à gravação não duplicam evento');
    const concorrencia = await page.evaluate(async () => {
      const sessao = 'concorrencia1010'; await DB.abrirLote(sessao, Auth.current());
      const dados = { motorista: 'Motorista Teste', data_rota: '2026-12-31', transportadora: 'LOG SERVIÇOS', sessao_id: sessao };
      return Promise.all([DB.registrarTentativa('40000000008', { ...dados, leitura_id: 'primeira' }, Auth.current()), DB.registrarTentativa('40000000008', { ...dados, leitura_id: 'segunda' }, Auth.current())]);
    });
    assert.equal(concorrencia.filter(item => item.repetido === true).length, 1);
    assert.equal((await page.evaluate(() => DB.historicoPacote('40000000008'))).filter(item => item.tipo === 'tentativa_entrega').length, 1);
    console.log('OK transações simultâneas da mesma sessão registram um único evento');
    const dupla = await page.evaluate(async () => {
      const operador = Auth.current();
      const sessao = 'desfazer-dupla'; const id = '40000000022'; const leitura = 'dupla';
      await DB.abrirLote(sessao, operador);
      await DB.registrarTentativa(id, { motorista: 'Motorista Teste', data_rota: '2026-12-31', transportadora: 'LOG SERVIÇOS', sessao_id: sessao, leitura_id: leitura }, operador);
      const resultados = await Promise.all([DB.desfazerTentativa(id, sessao, leitura, operador), DB.desfazerTentativa(id, sessao, leitura, operador)]);
      await DB.encerrarLote(sessao, operador);
      const aposFechar = await DB.desfazerTentativa(id, sessao, leitura, operador);
      return { resultados, aposFechar };
    });
    assert.equal(dupla.resultados.filter(item => !item.repetida).length, 1);
    assert.equal(dupla.aposFechar.repetida, true);
    const estadoDupla = (await seed(db => db.doc('pacotes/40000000022').get())).data();
    assert.deepStrictEqual(estadoDupla, { id_pacote: '40000000022', status: 'Pacote No Piso', tentativa_numero: 1, motorista: 'Legado', data_rota: '2026-01-01', extra_legado: { valor: 'preservar' } });
    assert.equal((await page.evaluate(() => DB.historicoPacote('40000000022'))).filter(item => item.tipo === 'tentativa_desfeita').length, 1);
    const alteracao = await page.evaluate(async () => {
      const operador = Auth.current(); const sessao = 'desfazer-alterado'; const id = '40000000023'; const leitura = 'alterada';
      await DB.abrirLote(sessao, operador);
      await DB.registrarTentativa(id, { motorista: 'Motorista Teste', data_rota: '2026-12-31', transportadora: 'LOG SERVIÇOS', sessao_id: sessao, leitura_id: leitura }, operador);
      await fb.db.collection('pacotes').doc(id).update({ cidade: 'Alterada' });
      try { await DB.desfazerTentativa(id, sessao, leitura, operador); return false; } catch (erro) { return /alterado após/.test(erro.message); }
    });
    assert(alteracao);
    await page.evaluate(async () => {
      const operador = Auth.current(); const sessao = 'desfazer-reserva'; const id = '40000000024';
      await DB.abrirLote(sessao, operador);
      await DB.registrarTentativa(id, { motorista: 'Motorista Teste', data_rota: '2026-12-31', transportadora: 'LOG SERVIÇOS', sessao_id: sessao, leitura_id: 'reservada' }, operador);
    });
    await seed(async db => { await db.doc('devolucoes/reserva-sintetica').set({ status: 'aberta', pacotes: ['40000000024'] }); await db.doc('indice/40000000024').set({ grupos: ['reserva-sintetica'], grupo_alterado: 'reserva-sintetica' }); });
    const reserva = await page.evaluate(async () => { try { await DB.desfazerTentativa('40000000024', 'desfazer-reserva', 'reservada', Auth.current()); return false; } catch (erro) { return /devolução aberta/.test(erro.message); } });
    assert(reserva);
    await page.evaluate(async () => {
      await DB.abrirLote('indice-inativo-saida', Auth.current());
      await DB.registrarTentativa('40000000030', { motorista: 'Motorista Teste', data_rota: '2026-12-31', transportadora: 'LOG SERVIÇOS', sessao_id: 'indice-inativo-saida', leitura_id: 'indice-inativo-saida' }, Auth.current());
    });
    await seed(async db => { await db.doc('devolucoes/indice-inativo-saida').set({ status: 'conferida', pacotes: ['40000000030'] }); await db.doc('indice/40000000030').set({ grupos: ['indice-inativo-saida'], grupo_alterado: 'indice-inativo-saida' }); });
    const inativo = await page.evaluate(() => DB.desfazerTentativa('40000000030', 'indice-inativo-saida', 'indice-inativo-saida', Auth.current()));
    assert.equal(inativo.desfeita, true);
    assert.equal((await seed(db => db.doc('pacotes/40000000030').get())).data().tentativa_numero, 1);
    console.log('OK desfazer com índice inativo e leitura adicional de grupo dentro do orçamento das Rules');
    const ataques = await page.evaluate(async () => {
      const db = fb.db, valor = fb.firebase.firestore.FieldValue, id = '40000000024', sessao = 'desfazer-reserva', leitura = 'reservada';
      const provaRef = db.collection('comprovantes_saida').doc(leitura);
      const prova = (await provaRef.get()).data();
      async function tentativa(alvo, snapshot) {
        const lote = db.batch();
        lote.set(db.collection('pacotes').doc(alvo), snapshot);
        lote.update(provaRef, { status: 'desfeita', desfeita_em: valor.serverTimestamp() });
        lote.update(db.collection('controle_saida').doc(sessao).collection('pacotes').doc(id), { status: 'desfeita' });
        lote.set(db.collection('historico').doc('saida_desfeita_' + leitura), { tipo: 'tentativa_desfeita', id_pacote: id, status_anterior: prova.estado_posterior.status, status_novo: prova.estado_anterior.status, operador: Auth.current().uid, operador_nome: Auth.current().nome, data_hora: valor.serverTimestamp(), detalhes: { sessao_id: sessao, leitura_id: leitura, comprovante_saida_id: leitura, evento_original_id: prova.evento_id } });
        try { await lote.commit(); return false; } catch (erro) { return erro.code === 'permission-denied'; }
      }
      const indiceAtivo = await tentativa(id, prova.estado_anterior);
      const provaAlheia = await tentativa('40000000025', prova.estado_anterior);
      const falsoId = '40000000025', falsoSessao = 'desfazer-reserva', falsoLeitura = 'snapshot-falso';
      const anteriorReal = (await db.collection('pacotes').doc(falsoId).get()).data();
      const anteriorFalso = { ...anteriorReal, cidade: 'snapshot fabricado' };
      const timestamp = valor.serverTimestamp();
      const posterior = { ...anteriorReal, status: 'Pacote Com Motorista 2ª Tentativa', motorista: 'Motorista Teste', data_rota: '2026-12-31', transportadora: 'LOG SERVIÇOS', tentativa_numero: 2, ultima_tentativa_em: timestamp, ultima_tentativa_operador: Auth.current().uid, ultima_tentativa_operador_nome: Auth.current().nome, segunda_tentativa_em: timestamp, segunda_tentativa_operador: Auth.current().uid, segunda_tentativa_operador_nome: Auth.current().nome, bipado_fisicamente: true, atualizado_em: timestamp, ultima_saida_lote: falsoLeitura };
      const fabricado = db.batch();
      fabricado.set(db.collection('pacotes').doc(falsoId), posterior);
      fabricado.set(db.collection('comprovantes_saida').doc(falsoLeitura), { sessao_id: falsoSessao, leitura_id: falsoLeitura, id_pacote: falsoId, operador: Auth.current().uid, status: 'ativa', evento_id: 'saida_' + falsoLeitura, controle_id: falsoId, estado_anterior: anteriorFalso, estado_posterior: posterior });
      fabricado.set(db.collection('controle_saida').doc(falsoSessao).collection('pacotes').doc(falsoId), { sessao_id: falsoSessao, id_pacote: falsoId, leitura_id: falsoLeitura, status: 'ativa' });
      fabricado.set(db.collection('historico').doc('saida_' + falsoLeitura), { tipo: 'tentativa_entrega', id_pacote: falsoId, status_anterior: anteriorReal.status, status_novo: posterior.status, operador: Auth.current().uid, data_hora: timestamp, detalhes: { sessao_id: falsoSessao, leitura_id: falsoLeitura, comprovante_saida_id: falsoLeitura, tentativa_numero: 2 } });
      let snapshotFalso = false;
      try { await fabricado.commit(); } catch (erro) { snapshotFalso = erro.code === 'permission-denied'; }
      let apagarMarca = false;
      try { await db.collection('pacotes').doc(id).update({ ultima_saida_lote: valor.delete() }); } catch (erro) { apagarMarca = erro.code === 'permission-denied'; }
      return { indiceAtivo, provaAlheia, snapshotFalso, apagarMarca };
    });
    assert.deepStrictEqual(ataques, { indiceAtivo: true, provaAlheia: true, snapshotFalso: true, apagarMarca: true });
    assert.equal((await seed(db => db.doc('pacotes/40000000024').get())).data().tentativa_numero, 2);
    console.log('OK desfazer concorrente idempotente, retry após fechamento e recusa por alteração ou índice ativo');
    await page.evaluate(async () => {
      const operador = Auth.current();
      for (const [sessao, id, leitura] of [['fechar-primeiro', '40000000026', 'fechar-primeiro'], ['desfazer-primeiro', '40000000027', 'desfazer-primeiro']]) {
        await DB.abrirLote(sessao, operador);
        await DB.registrarTentativa(id, { motorista: 'Motorista Teste', data_rota: '2026-12-31', transportadora: 'LOG SERVIÇOS', sessao_id: sessao, leitura_id: leitura }, operador);
      }
      window.__bloquearLeitura = caminho => {
        const original = fb.db.runTransaction.bind(fb.db);
        let bloqueada = false;
        fb.db.runTransaction = (funcao, ...args) => original(transaction => funcao(new Proxy(transaction, { get(alvo, propriedade) {
          if (propriedade === 'get') return async ref => {
            const resultado = await alvo.get(ref);
            if (ref.path === caminho && !bloqueada) {
              bloqueada = true;
              fb.db.runTransaction = original;
              await new Promise(resolve => { window.__liberarConflito = resolve; });
            }
            return resultado;
          };
          const valor = alvo[propriedade];
          return typeof valor === 'function' ? valor.bind(alvo) : valor;
        } })), ...args);
      };
      window.__bloquearLeitura('indice/40000000026');
      window.__corrida = DB.desfazerTentativa('40000000026', 'fechar-primeiro', 'fechar-primeiro', operador).then(() => 'desfeita', erro => `${erro.code || ''}: ${erro.message}`);
    });
    await page.waitForFunction(() => typeof window.__liberarConflito === 'function');
    await page.evaluate(async () => { await DB.encerrarLote('fechar-primeiro', Auth.current()); window.__liberarConflito(); });
    assert.match(await page.evaluate(() => window.__corrida), /encerrada|permission/i);
    assert.equal((await seed(db => db.doc('pacotes/40000000026').get())).data().tentativa_numero, 2);
    await page.evaluate(() => {
      delete window.__liberarConflito;
      window.__bloquearLeitura('lotes/desfazer-primeiro');
      window.__corrida = DB.encerrarLote('desfazer-primeiro', Auth.current()).then(() => 'encerrada', erro => erro.message);
    });
    await page.waitForFunction(() => typeof window.__liberarConflito === 'function');
    await page.evaluate(async () => { await DB.desfazerTentativa('40000000027', 'desfazer-primeiro', 'desfazer-primeiro', Auth.current()); window.__liberarConflito(); });
    assert.equal(await page.evaluate(() => window.__corrida), 'encerrada');
    assert.equal((await seed(db => db.doc('pacotes/40000000027').get())).data().tentativa_numero, 1);
    console.log('OK corrida controlada de encerramento e desfazer em ambas as ordens');
    console.log('Preparando corrida de reserva');
    for (const [sessao, id, leitura] of [['reserva-primeiro', '40000000028', 'reserva-primeiro'], ['desfazer-antes-reserva', '40000000029', 'desfazer-antes-reserva']]) {
      console.log('Preparando lote de corrida:', sessao);
      await page.evaluate(async ({ sessao }) => { await Promise.race([DB.abrirLote(sessao, Auth.current()), new Promise((_, reject) => setTimeout(() => reject(new Error('Tempo esgotado ao abrir lote ' + sessao)), 15000))]); }, { sessao });
      console.log('Preparando saída de corrida:', id);
      await page.evaluate(async ({ sessao, id, leitura }) => { await Promise.race([DB.registrarTentativa(id, { motorista: 'Motorista Teste', data_rota: '2026-12-31', transportadora: 'LOG SERVIÇOS', sessao_id: sessao, leitura_id: leitura }, Auth.current()), new Promise((_, reject) => setTimeout(() => reject(new Error('Tempo esgotado ao registrar saída ' + id)), 15000))]); }, { sessao, id, leitura });
    }
    await page.evaluate(() => {
      delete window.__liberarConflito;
      window.__bloquearLeitura('indice/40000000028');
      window.__corrida = DB.desfazerTentativa('40000000028', 'reserva-primeiro', 'reserva-primeiro', Auth.current()).then(() => 'desfeita', erro => `${erro.code || ''}: ${erro.message}`);
    });
    await page.waitForFunction(() => typeof window.__liberarConflito === 'function');
    console.log('Desfazer aguardando primeira reserva');
    await page.evaluate(async () => { try { await Promise.race([DB.createDevolucao({ id: 'reserva-primeiro', pacotes: ['40000000028'], operador_criacao: Auth.current().uid }), new Promise((_, reject) => setTimeout(() => reject(new Error('Tempo esgotado ao criar devolução concorrente')), 15000))]); } finally { window.__liberarConflito(); } });
    console.log('Primeira reserva concluída');
    assert.notEqual(await page.evaluate(() => window.__corrida), 'desfeita');
    const reservaPrimeiro = (await seed(db => db.doc('pacotes/40000000028').get())).data();
    assert.equal(reservaPrimeiro.reserva_ativa.id, 'reserva-primeiro');
    assert.equal(reservaPrimeiro.tentativa_numero, 2);
    await page.evaluate(() => {
      delete window.__liberarConflito;
      window.__bloquearLeitura('indice/40000000029');
      window.__corrida = DB.createDevolucao({ id: 'reserva-depois', pacotes: ['40000000029'], operador_criacao: Auth.current().uid }).then(() => 'reservada', erro => `${erro.code || ''}: ${erro.message}`);
    });
    await page.waitForFunction(() => typeof window.__liberarConflito === 'function');
    console.log('Reserva aguardando segundo desfazer');
    await page.evaluate(async () => { await DB.desfazerTentativa('40000000029', 'desfazer-antes-reserva', 'desfazer-antes-reserva', Auth.current()); window.__liberarConflito(); });
    assert.equal(await page.evaluate(() => window.__corrida), 'reservada');
    const desfazerPrimeiro = (await seed(db => db.doc('pacotes/40000000029').get())).data();
    assert.equal(desfazerPrimeiro.reserva_ativa.id, 'reserva-depois');
    assert.equal(desfazerPrimeiro.reserva_ativa.status_anterior, 'Pacote No Piso');
    assert.equal(desfazerPrimeiro.tentativa_numero, 1);
    console.log('OK corrida controlada entre devolução real e desfazer nas duas ordens');
    const encerramento = await page.evaluate(async () => {
      const sessao = 'encerramento1010'; await DB.abrirLote(sessao, Auth.current());
      const dados = { motorista: 'Motorista Teste', data_rota: '2026-12-31', transportadora: 'LOG SERVIÇOS', sessao_id: sessao, leitura_id: 'confirmacao' };
      await DB.registrarTentativa('40000000012', dados, Auth.current());
      await DB.encerrarLote(sessao, Auth.current());
      const confirmada = await DB.registrarTentativa('40000000012', dados, Auth.current());
      let bloqueada;
      try { await DB.registrarTentativa('40000000013', { ...dados, leitura_id: 'nao-gravada' }, Auth.current()); }
      catch (erro) { bloqueada = erro.code; }
      return { confirmada, bloqueada };
    });
    assert.equal(encerramento.confirmada.tentativa_numero, 2);
    assert.equal(encerramento.bloqueada, 'saida-encerrada');
    assert.equal((await seed(db => db.doc('pacotes/40000000013').get())).data().status, 'Pacote No Piso');
    console.log('OK saída encerrada confirma leitura já gravada e recusa leitura ainda não gravada');
    await page.locator('#segunda-scanner input').fill('123'); await page.locator('#segunda-scanner input').press('Enter');
    assert.equal(await page.locator('#segunda-scanner input').inputValue(), '');
    await scan('40000000009', 'Enviado para 2ª tentativa');
    console.log('OK rejeição de ID inválido limpa o campo antes da próxima leitura');
    await page.evaluate(() => {
      window.Html5Qrcode = class {
        start(camera, config, callback) { window.__focalDecoded1010 = callback; return Promise.resolve(); }
        stop() { return new Promise(resolve => { window.__focalRelease1010 = resolve; }); }
        clear() { return Promise.resolve(); }
      };
      if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} });
      if (!navigator.mediaDevices.getUserMedia) navigator.mediaDevices.getUserMedia = () => Promise.resolve();
    });
    await page.locator('#segunda-scanner button').filter({ hasText: 'Ligar câmera' }).click();
    await page.waitForFunction(() => typeof window.__focalDecoded1010 === 'function');
    assert(await page.locator('#segunda-scanner input').isDisabled());
    await page.evaluate(() => { window.__focalDecoded1010('40000000010'); });
    await page.waitForFunction(() => typeof window.__focalRelease1010 === 'function');
    await page.keyboard.type('400');
    assert.equal(await page.locator('#segunda-scanner input').inputValue(), '');
    await page.evaluate(() => window.__focalRelease1010());
    await page.waitForFunction(() => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes('40000000010') && item.textContent.includes('Enviado')), null, { timeout: 30000 });
    await page.locator('#segunda-scanner input').fill('40000000011'); await page.locator('#segunda-scanner input').press('Enter');
    assert(await page.locator('#toast-container .toast').filter({ hasText: 'Leitura interrompida durante o uso da câmera' }).count());
    assert.equal((await seed(db => db.doc('pacotes/40000000011').get())).data().status, 'Pacote No Piso');
    await scan('40000000011', 'Enviado para 2ª tentativa');
    console.log('OK câmera simulada com fechamento tardio impede teclado parcial e aceita novo bipe completo');
    await page.evaluate(() => {
      const original = DB.registrarTentativa;
      DB.registrarTentativa = async (...args) => {
        DB.registrarTentativa = original;
        await new Promise(resolve => { window.__focalReleaseWrite1010 = resolve; });
        return original(...args);
      };
    });
    await page.locator('#segunda-scanner input').fill('40000000014'); await page.locator('#segunda-scanner input').press('Enter');
    await page.waitForFunction(() => typeof window.__focalReleaseWrite1010 === 'function');
    await page.evaluate(() => Router.navigate('dashboard'));
    await page.waitForFunction(() => !document.querySelector('#segunda-dados'));
    await page.evaluate(() => window.__focalReleaseWrite1010());
    await page.waitForFunction(async () => (await DB.historicoPacote('40000000014')).some(evento => evento.tipo === 'tentativa_entrega'), null, { timeout: 30000 });
    assert.equal(await page.locator('#segunda-dados').count(), 0);
    await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'inventariolog:saida:' + Auth.current().uid + ':sessao:teste' })));
    assert.equal(await page.locator('#segunda-dados').count(), 0);
    await page.evaluate(() => Router.navigate('segunda-tentativa'));
    await page.waitForFunction(() => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes('40000000014') && item.textContent.includes('Enviado')), null, { timeout: 30000 });
    console.log('OK conclusão tardia e atualização de outra aba não substituem a tela de destino');
    await page.evaluate(() => {
      const original = DB.registrarTentativa;
      window.__ordemSaida = [];
      DB.registrarTentativa = async (...args) => {
        window.__ordemSaida.push(args[0]);
        if (window.__ordemSaida.length === 1) await new Promise(resolve => { window.__filaSaida = resolve; });
        if (window.__ordemSaida.length === 3) DB.registrarTentativa = original;
        return original(...args);
      };
    });
    await page.locator('#segunda-scanner input').fill('40000000015'); await page.locator('#segunda-scanner input').press('Enter');
    await page.waitForFunction(() => typeof window.__filaSaida === 'function');
    assert.equal(await page.locator('#segunda-scanner input').isDisabled(), false);
    await page.keyboard.type('40000000016'); await page.keyboard.press('Enter');
    await page.keyboard.type('40000000017'); await page.keyboard.press('Enter');
    const filaSaida = await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes(':saida:') && key.includes(':leitura:')).map(key => JSON.parse(localStorage.getItem(key))).filter(item => ['40000000015', '40000000016', '40000000017'].includes(item.id) && item.tipo === 'pendente').length);
    assert.equal(filaSaida, 3);
    await page.evaluate(() => window.__filaSaida());
    await page.waitForFunction(() => ['40000000015', '40000000016', '40000000017'].every(id => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes(id) && item.textContent.includes('Enviado'))), null, { timeout: 30000 });
    assert.deepStrictEqual(await page.evaluate(() => window.__ordemSaida), ['40000000015', '40000000016', '40000000017']);
    for (const id of ['40000000015', '40000000016', '40000000017']) assert.equal((await page.evaluate(id => DB.historicoPacote(id), id)).filter(item => item.tipo === 'tentativa_entrega').length, 1);
    console.log('OK rajada USB em Nova Tentativa persistida e enviada');
    await page.evaluate(() => {
      const original = DB.registrarTentativa;
      DB.registrarTentativa = async () => { DB.registrarTentativa = original; await new Promise(resolve => { window.__falhaFilaSaida = resolve; }); throw Object.assign(new Error('rede indisponível'), { code: 'unavailable' }); };
    });
    await page.locator('#segunda-scanner input').fill('40000000019'); await page.locator('#segunda-scanner input').press('Enter');
    await page.waitForFunction(() => typeof window.__falhaFilaSaida === 'function');
    await page.keyboard.type('40000000020'); await page.keyboard.press('Enter');
    await page.evaluate(() => window.__falhaFilaSaida());
    await page.waitForSelector('#segunda-retry');
    await page.reload(); await page.waitForSelector('#segunda-retry'); await page.click('#segunda-retry');
    await page.waitForFunction(() => ['40000000019', '40000000020'].every(id => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes(id) && item.textContent.includes('Enviado'))), null, { timeout: 30000 });
    console.log('OK fila da saída retoma ambas as leituras após falha e recarga');
    const abaTardia = await context.newPage();
    await abaTardia.goto('http://127.0.0.1:' + server.address().port + '/');
    await abaTardia.waitForFunction(() => window.Auth && Auth.current());
    await abaTardia.evaluate(() => Router.navigate('segunda-tentativa'));
    await abaTardia.waitForSelector('#segunda-scanner input');
    await abaTardia.locator('#segunda-scanner input').fill('40000000013');
    await page.evaluate(() => {
      const original = DB.encerrarLote;
      DB.encerrarLote = async (...args) => {
        DB.encerrarLote = original;
        await new Promise(resolve => { window.__encerrarSaida = resolve; });
        return original(...args);
      };
    });
    await outraAba.evaluate(() => {
      const original = DB.registrarTentativa;
      DB.registrarTentativa = async (...args) => {
        DB.registrarTentativa = original;
        await new Promise(resolve => { window.__leituraConcorrente = resolve; });
        return original(...args);
      };
    });
    await page.click('#segunda-encerrar'); await page.locator('.modal').getByText('Confirmar', { exact: true }).click();
    await page.waitForFunction(() => typeof window.__encerrarSaida === 'function');
    await outraAba.locator('#segunda-scanner input').fill('40000000018'); await outraAba.locator('#segunda-scanner input').press('Enter');
    await outraAba.waitForFunction(() => typeof window.__leituraConcorrente === 'function');
    await page.evaluate(() => window.__encerrarSaida());
    await page.waitForFunction(() => Object.keys(localStorage).filter(key => key.includes(':saida:') && key.includes(':sessao:')).some(key => JSON.parse(localStorage.getItem(key)).status === 'encerrado'));
    await outraAba.evaluate(() => window.__leituraConcorrente());
    await outraAba.waitForFunction(() => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes('40000000018') && item.textContent.includes('Não enviada — saída encerrada')), null, { timeout: 30000 });
    assert.equal((await seed(db => db.doc('pacotes/40000000018').get())).data().status, 'Pacote No Piso');
    await outraAba.reload();
    await outraAba.waitForFunction(() => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes('40000000018') && item.textContent.includes('Não enviada — saída encerrada')));
    await outraAba.click('#segunda-reconhecer');
    await abaTardia.locator('#segunda-scanner input').press('Enter');
    await abaTardia.waitForFunction(() => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes('40000000013') && item.textContent.includes('Não enviada — saída encerrada')), null, { timeout: 30000 });
    await abaTardia.reload();
    await abaTardia.waitForFunction(() => [...document.querySelectorAll('#segunda-list .recebimento-item')].some(item => item.textContent.includes('40000000013') && item.textContent.includes('Não enviada — saída encerrada')));
    await abaTardia.click('#segunda-reconhecer');
    await abaTardia.close();
    await outraAba.close();
    await page.reload(); await page.waitForSelector('#segunda-dados button');
    console.log('OK leitura não gravada em encerramento concorrente permanece visível após recarga');
    assert.equal(await page.locator('#segunda-scanner').count(), 0);
    console.log('OK saída encerrada permite novo cabeçalho');
    await page.evaluate(() => Router.navigate('registro'));
    await page.waitForSelector('#lote-motorista');
    await page.fill('#lote-motorista', 'Motorista Teste'); await page.selectOption('#lote-transportadora', 'LOG SERVIÇOS'); await page.selectOption('#lote-cidade', 'Caruaru'); await page.fill('#lote-data', '2026-12-31'); await page.click('#lote-cabecalho button');
    await page.waitForSelector('#scanner-mount input');
    await page.evaluate(() => {
      const original = DB.registrarFisico;
      window.__ordemRegistro = [];
      DB.registrarFisico = async (...args) => {
        window.__ordemRegistro.push(args[0]);
        if (window.__ordemRegistro.length === 1) await new Promise(resolve => { window.__filaRegistro = resolve; });
        if (window.__ordemRegistro.length === 3) DB.registrarFisico = original;
        return original(...args);
      };
    });
    await page.selectOption('#lote-motivo', { label: 'O pacote foi perdido' });
    await page.keyboard.type('50000000001'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => typeof window.__filaRegistro === 'function');
    assert.equal(await page.locator('#scanner-mount input').isDisabled(), false);
    await page.selectOption('#lote-motivo', { label: 'O pacote estava avariado' });
    await page.keyboard.type('50000000002'); await page.keyboard.press('Enter');
    await page.keyboard.type('50000000003'); await page.keyboard.press('Enter');
    await page.evaluate(() => window.__filaRegistro());
    await page.waitForFunction(() => ['50000000001', '50000000002', '50000000003'].every(id => [...document.querySelectorAll('.recebimento-item')].some(item => item.textContent.includes(id) && item.textContent.includes('Recebido'))), null, { timeout: 30000 });
    assert.deepStrictEqual(await page.evaluate(() => window.__ordemRegistro), ['50000000001', '50000000002', '50000000003']);
    assert.equal((await seed(db => db.doc('pacotes/50000000001').get())).data().motivo_sistematico, 'O pacote foi perdido');
    assert.equal((await seed(db => db.doc('pacotes/50000000002').get())).data().motivo_sistematico, 'O pacote estava avariado');
    assert.equal((await seed(db => db.doc('pacotes/50000000003').get())).data().motivo_sistematico, 'PENDENTE');
    console.log('OK rajada USB no Registro Físico mantém motivo por bipe');
    await page.evaluate(() => {
      const original = DB.registrarFisico;
      DB.registrarFisico = async () => { DB.registrarFisico = original; await new Promise(resolve => { window.__falhaFilaRegistro = resolve; }); throw Object.assign(new Error('rede indisponível'), { code: 'unavailable' }); };
    });
    await page.selectOption('#lote-motivo', { label: 'O pacote foi perdido' });
    await page.keyboard.type('50000000004'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => typeof window.__falhaFilaRegistro === 'function');
    await page.selectOption('#lote-motivo', { label: 'O pacote estava avariado' });
    await page.keyboard.type('50000000005'); await page.keyboard.press('Enter');
    await page.evaluate(() => window.__falhaFilaRegistro());
    await page.waitForSelector('#lote-tentar');
    await page.reload(); await page.waitForSelector('#lote-tentar'); await page.click('#lote-tentar');
    await page.waitForFunction(() => ['50000000004', '50000000005'].every(id => [...document.querySelectorAll('.recebimento-item')].some(item => item.textContent.includes(id) && item.textContent.includes('Recebido'))), null, { timeout: 30000 });
    assert.equal((await seed(db => db.doc('pacotes/50000000004').get())).data().motivo_sistematico, 'O pacote foi perdido');
    assert.equal((await seed(db => db.doc('pacotes/50000000005').get())).data().motivo_sistematico, 'O pacote estava avariado');
    console.log('OK fila do Registro Físico retoma motivos após falha e recarga');
    await page.evaluate(() => {
      const original = DB.encerrarLote;
      DB.encerrarLote = async (...args) => { DB.encerrarLote = original; await new Promise(resolve => { window.__fecharRegistro = resolve; }); return original(...args); };
    });
    await page.click('#lote-encerrar'); await page.locator('.modal').getByText('Confirmar', { exact: true }).click();
    await page.waitForFunction(() => typeof window.__fecharRegistro === 'function');
    await page.locator('#scanner-mount input').fill('50000000006'); await page.locator('#scanner-mount input').press('Enter');
    await page.keyboard.type('50000000007'); await page.keyboard.press('Enter');
    await page.evaluate(() => window.__fecharRegistro());
    await page.waitForSelector('#lote-tentar');
    await page.click('#lote-tentar');
    await page.waitForFunction(() => ['50000000006', '50000000007'].every(id => [...document.querySelectorAll('.recebimento-item')].some(item => item.textContent.includes(id) && item.textContent.includes('Não registrada'))), null, { timeout: 30000 });
    await page.reload();
    await page.waitForFunction(() => ['50000000006', '50000000007'].every(id => [...document.querySelectorAll('.recebimento-item')].some(item => item.textContent.includes(id) && item.textContent.includes('Não registrada'))), null, { timeout: 30000 });
    for (const id of ['50000000006', '50000000007']) assert.equal((await seed(db => db.doc('pacotes/' + id).get())).exists, false);
    await page.click('#lote-reconhecer');
    await page.waitForSelector('#lote-cabecalho button');
    console.log('OK bipe durante encerramento do lote fica retomável e é identificado como não registrado');
    await page.evaluate(() => {
      const original = DB.listMotoristas;
      DB.listMotoristas = async () => {
        DB.listMotoristas = original;
        await new Promise(resolve => { window.__liberarMotoristas1010 = resolve; });
        return original();
      };
      Router.navigate('segunda-tentativa');
    });
    await page.waitForFunction(() => typeof window.__liberarMotoristas1010 === 'function');
    await page.evaluate(() => Router.navigate('dashboard'));
    await page.waitForFunction(() => location.hash === '#dashboard');
    await page.evaluate(() => window.__liberarMotoristas1010());
    await page.waitForTimeout(500);
    assert.equal(await page.locator('#segunda-dados').count(), 0);
    console.log('OK consulta inicial tardia não substitui outra tela');
    await page.evaluate(() => Router.navigate('segunda-tentativa'));
    await page.waitForSelector('#segunda-motorista');
    await page.fill('#segunda-motorista', 'Motorista Teste'); await page.fill('#segunda-data', '2026-12-31'); await page.selectOption('#segunda-transp', 'LOG SERVIÇOS');
    await page.evaluate(() => {
      const original = DB.abrirLote;
      DB.abrirLote = async (...args) => { DB.abrirLote = original; await new Promise(resolve => { window.__abrirTardio = resolve; }); return original(...args); };
    });
    await page.click('#segunda-dados button');
    await page.waitForFunction(() => typeof window.__abrirTardio === 'function');
    await page.evaluate(() => Router.navigate('dashboard'));
    await page.waitForFunction(() => location.hash === '#dashboard');
    await page.evaluate(() => window.__abrirTardio());
    await page.waitForFunction(() => Object.keys(localStorage).filter(key => key.includes(':saida:') && key.includes(':sessao:')).some(key => JSON.parse(localStorage.getItem(key)).status === 'aberto'));
    assert.equal(await page.locator('#segunda-dados').count(), 0);
    await page.evaluate(() => Router.navigate('segunda-tentativa'));
    await page.waitForSelector('#segunda-encerrar');
    await page.evaluate(() => {
      const original = DB.encerrarLote;
      DB.encerrarLote = async (...args) => { DB.encerrarLote = original; await new Promise(resolve => { window.__fecharTardio = resolve; }); return original(...args); };
    });
    await page.click('#segunda-encerrar'); await page.locator('.modal').getByText('Confirmar', { exact: true }).click();
    await page.waitForFunction(() => typeof window.__fecharTardio === 'function');
    await page.evaluate(() => Router.navigate('dashboard'));
    await page.waitForFunction(() => location.hash === '#dashboard');
    await page.evaluate(() => window.__fecharTardio());
    await page.waitForFunction(() => !Object.keys(localStorage).filter(key => key.includes(':saida:') && key.includes(':sessao:')).some(key => JSON.parse(localStorage.getItem(key)).status === 'aberto'));
    assert.equal(await page.locator('#segunda-dados').count(), 0);
    console.log('OK abertura e encerramento tardios não substituem outra tela');
    console.log('FOCAL 1.0.10 EXIT 0');
  } catch (erro) { console.error('FALHA FOCAL:', erro); throw erro; } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); await env.cleanup(); }
})().catch(erro => { console.error(erro); process.exitCode = 1; });
