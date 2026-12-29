const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const root = path.resolve(__dirname, '..');
const output = process.env.FOCAL_OUTPUT || path.join(require('os').tmpdir(), 'inventariolog-rascunhos-20261228');
const rotas = [
  { id: 'R1', cidade: 'Caruaru', estado: 'rascunho', meta: 5 },
  { id: 'R2', cidade: 'Caruaru', estado: 'rascunho', meta: 5, nome: 'Caruaru — rascunho' },
  { id: 'R3', cidade: 'Caruaru', estado: 'rascunho', meta: 5 },
  { id: 'R4', cidade: 'Recife', estado: 'rascunho', meta: 5 },
  { id: 'R5', cidade: 'Recife', estado: 'rascunho', meta: 5, nome: 'Rota especial' }
];
const dados = { rotas, pacotes: rotas.map((rota, indice) => ({ id: 'PACOTE-' + (indice + 1), cidade: rota.cidade, rua: 'Rua Exemplo', numero: '1', latitude: String(-8 - indice / 100), longitude: String(-35 - indice / 100), rota: rota.id })), pendencias: [], avisos: [] };
const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><link rel="stylesheet" href="/css/styles.css"></head><body><main id="fixture" style="max-width:1100px;margin:auto;padding:16px"></main><script>
window.fixtureOriginal = ${JSON.stringify(dados)};
window.Auth = { canDelete: () => false };
window.Router = { register: (nome, pagina) => { window.pagina = pagina; } };
window.RoteirizadorDB = {
  listar: async () => ({ itens: [{ id: 'PLANO-SINTETICO', estado: 'rascunho', total_pacotes: 5, total_rotas: 5 }], mais: false }),
  observar: (id, callback) => { window.atualizarFixture = callback; setTimeout(() => callback({ id, revisao: 1, dados: structuredClone(window.fixtureOriginal) }, { fromCache: false }), 0); return () => {}; }
};
window.L = {
  map: elemento => { elemento.textContent = 'Mapa simulado — dados sintéticos'; return { setView() { return this; }, remove() {}, fitBounds(coords) { window.limitesMapa = coords; } }; },
  tileLayer: () => ({ addTo() {} }),
  layerGroup: () => ({ addTo() { return this; }, clearLayers() { window.marcadores = []; } }),
  marker: coordenadas => ({ bindPopup(id) { this.id = id; return this; }, addTo() { window.marcadores.push({ id: this.id, coordenadas }); } })
};
</script><script src="/js/utils.js"></script><script src="/js/roteirizador-core.js"></script><script src="/js/pages/roteirizador.js"></script><script>window.pagina.render(document.getElementById('fixture'));</script></body></html>`;

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const server = http.createServer((req, res) => {
    if (req.url === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); return; }
    const file = path.resolve(root, '.' + req.url.split('?')[0]);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': file.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 950 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    async function abrir() {
      await page.goto(url);
      await page.getByRole('button', { name: 'Abrir', exact: true }).click();
      await page.waitForSelector('#roteiro-mapa-rota');
    }
    const esperados = ['Caruaru — Rascunho 1', 'Caruaru — Rascunho 2', 'Caruaru — Rascunho 3', 'Recife — Rascunho 1', 'Rota especial'];
    await abrir();
    assert.deepStrictEqual(await page.locator('#roteiro-mapa-rota option').allTextContents(), esperados);
    assert.deepStrictEqual(await page.locator('#roteiro-rotas > section > h4').allTextContents(), esperados);
    for (let indice = 0; indice < rotas.length; indice++) {
      const rota = rotas[indice];
      const pacote = dados.pacotes[indice];
      await page.selectOption('#roteiro-mapa-rota', rota.id);
      assert.deepStrictEqual(await page.evaluate(() => window.marcadores), [{ id: pacote.id, coordenadas: [Number(pacote.latitude), Number(pacote.longitude)] }]);
      assert((await page.locator('[data-rota-id="' + rota.id + '"]').innerText()).includes(pacote.id));
      const destinos = await page.locator('[data-rota-id="' + rota.id + '"] select option').allTextContents();
      assert(destinos.includes(esperados[indice]));
    }
    console.log('OK seletor, cards, destino de pacote e marcadores correspondem a cada rota e cidade');
    await page.reload();
    await page.getByRole('button', { name: 'Abrir', exact: true }).click();
    await page.waitForSelector('#roteiro-mapa-rota');
    assert.deepStrictEqual(await page.locator('#roteiro-mapa-rota option').allTextContents(), esperados);
    assert.deepStrictEqual(await page.evaluate(() => window.fixtureOriginal), dados);
    await page.evaluate(() => { const copia = structuredClone(window.fixtureOriginal); copia.rotas[0].estado = 'aprovado'; window.atualizarFixture({ id: 'PLANO-SINTETICO', revisao: 2, dados: copia }, { fromCache: false }); });
    assert.deepStrictEqual((await page.locator('#roteiro-mapa-rota option').allTextContents()).slice(0, 3), ['Caruaru — aprovado', 'Caruaru — Rascunho 2', 'Caruaru — Rascunho 3']);
    console.log('OK recarga, dados legados duplicados, nome personalizado e estabilidade após aprovação');
    await page.reload();
    await page.getByRole('button', { name: 'Abrir', exact: true }).click();
    await page.waitForSelector('#roteiro-mapa-rota');
    await page.evaluate(() => { document.querySelector('#roteiro-mapa-rota').size = 5; document.querySelector('#roteiro-aberto').scrollIntoView(); });
    await page.screenshot({ path: path.join(output, 'rotas-desktop.png') });
    assert.deepStrictEqual(errors, []);
    console.log('OK nenhuma alteração de IDs ou composição; captura sintética gravada; erros de página: 0');
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
