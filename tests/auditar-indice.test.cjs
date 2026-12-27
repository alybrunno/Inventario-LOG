const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { analisar } = require('../scripts/auditar-indice.cjs');

const script = path.join(__dirname, '..', 'scripts', 'auditar-indice.cjs');

test('auditoria rejeita execução fora do emulador e modo de escrita genérico', () => {
  for (const [argumentos, host] of [[['--dry-run'], ''], [['--dry-run'], 'example.invalid:8080'], [['--apply-emulador'], 'example.invalid:8080'], [[], '127.0.0.1:8080'], [['--apply'], '127.0.0.1:8080']]) {
    const resultado = spawnSync(process.execPath, [script, ...argumentos], { encoding: 'utf8', env: { ...process.env, FIRESTORE_EMULATOR_HOST: host } });
    assert.equal(resultado.status, 1);
    assert.match(resultado.stderr, /Somente --dry-run ou --apply-emulador no emulador local/);
  }
});

test('auditoria reconhece índice exato, vazio e associações excedentes', () => {
  const resultado = analisar(
    [{ id: 'D1', status: 'aberta', pacotes: [' P1 '] }, { id: 'FECHADA', status: 'conferida', pacotes: ['P2'] }],
    [{ id: 'P1' }],
    [{ id: 'P1', grupos: ['D1'] }, { id: 'VAZIO', grupos: [] }, { id: 'SOBRA', grupos: ['D2'] }]
  );
  assert.deepEqual(resultado, { gruposAbertos: 1, pacotesReferenciados: 1, conflitos: 0, idsNaoNormalizados: 1, idsInvalidos: 0, listasInvalidas: 0, duplicatas: 0, pacotesAusentes: 0, indicesAusentes: 0, indicesDivergentes: 0, indicesExtras: 1 });
});
