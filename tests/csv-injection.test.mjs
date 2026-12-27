// Teste da neutralização de injeção de fórmula em CSV (U.csvCell) e do exportCsv do dashboard.
// Uso: npm run test:csv
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.window = globalThis;
globalThis.document = { addEventListener() {}, getElementById: () => null, createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} }) };
(0, eval)(fs.readFileSync(path.join(raiz, 'js', 'utils.js'), 'utf8'));
const { csvCell } = globalThis.U;

test('prefixa apóstrofo em células que começam com = + - @ TAB CR', () => {
  for (const [entrada, esperado] of [
    ['=SOMA(A1:A2)', "'=SOMA(A1:A2)"],
    ['+55 11 99999-0000', "'+55 11 99999-0000"],
    ['-10', "'-10"],
    ['@cmd', "'@cmd"],
    ['\t=1+1', "'\t=1+1"],
    ['=HYPERLINK("http://x";"y")', '"\'=HYPERLINK(""http://x"";""y"")"'],
    ['\rX', '"\'\rX"']
  ]) assert.equal(csvCell(entrada), esperado, JSON.stringify(entrada));
});

test('não altera valores normais e mantém o escape de CSV', () => {
  assert.equal(csvCell('Rua A, 10'), 'Rua A, 10');
  assert.equal(csvCell('a=b'), 'a=b');
  assert.equal(csvCell('x-y'), 'x-y');
  assert.equal(csvCell('com;ponto'), '"com;ponto"');
  assert.equal(csvCell('linha1\nlinha2'), '"linha1\nlinha2"');
  assert.equal(csvCell('diz "oi"'), '"diz ""oi"""');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(undefined), '');
  assert.equal(csvCell(0), '0');
  assert.equal(csvCell(12), '12');
});

test('só o início da célula conta (fórmula no meio do texto é inofensiva)', () => {
  assert.equal(csvCell('texto =1+1'), 'texto =1+1');
});

test('dashboard.exportCsv usa U.csvCell (cabeçalho e linhas)', () => {
  const fonte = fs.readFileSync(path.join(raiz, 'js', 'pages', 'dashboard.js'), 'utf8');
  const trecho = fonte.slice(fonte.indexOf('function exportCsv'), fonte.indexOf('function exportCsv') + 500);
  assert.match(trecho, /const esc = U\.csvCell;/);
  assert.match(trecho, /headers\.map\(esc\)/);
  assert.match(trecho, /rowValues\(p\)\.map\(esc\)/);
});
