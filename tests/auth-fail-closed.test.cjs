const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8');

async function sessao(perfil, erro) {
  let callback;
  let saidas = 0;
  const avisos = [];
  const auth = {
    onAuthStateChanged: funcao => { callback = funcao; },
    signOut: async () => { saidas++; }
  };
  const contexto = { console: { error() {} }, fb: { auth }, U: { toast: mensagem => avisos.push(mensagem) }, DB: { ensureUsuario: async () => { if (erro) throw erro; return perfil; } } };
  contexto.window = contexto;
  vm.runInNewContext(source, contexto);
  contexto.Auth.init();
  await callback({ uid: 'teste' });
  return { usuario: contexto.Auth.current(), saidas, avisos };
}

test('perfis conhecidos e ativos continuam autenticados', async () => {
  for (const perfil of ['operador', 'supervisor', 'leitor']) {
    const resultado = await sessao({ uid: 'teste', ativo: true, perfil });
    assert.equal(resultado.usuario.perfil, perfil);
    assert.equal(resultado.saidas, 0);
  }
});

test('perfis desconhecidos, desativados ou indisponíveis falham fechados', async () => {
  for (const [perfil, erro] of [[{ ativo: true, perfil: 'desconhecido' }], [{ ativo: false, perfil: 'operador' }], [{ perfil: 'operador' }], [null], [null, new Error('indisponível')]]) {
    const resultado = await sessao(perfil, erro);
    assert.equal(resultado.usuario, null);
    assert.equal(resultado.saidas, 1);
    assert.match(resultado.avisos[0], /Acesso bloqueado/);
  }
});
