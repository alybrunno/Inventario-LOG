const fs = require('fs');
const path = require('path');
const assert = require('assert');

(async () => {
  const { initializeTestEnvironment, assertFails, assertSucceeds } = await import('@firebase/rules-unit-testing');
  const env = await initializeTestEnvironment({ projectId: 'demo-inventariolog', firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') } });
  try {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await db.doc('usuarios/operador-sintetico').set({ uid: 'operador-sintetico', perfil: 'operador', ativo: true });
      await db.doc('usuarios/leitor-sintetico').set({ uid: 'leitor-sintetico', perfil: 'leitor', ativo: true });
      await db.doc('lotes/saida-sintetica').set({ status: 'aberto', operador: 'operador-sintetico' });
      await db.doc('pacotes/40000000001').set({ id_pacote: '40000000001', status: 'Pacote No Piso', tentativa_numero: 1 });
    });
    const operador = env.authenticatedContext('operador-sintetico').firestore();
    const leitor = env.authenticatedContext('leitor-sintetico').firestore();
    const anonimo = env.unauthenticatedContext().firestore();
    const eventoFalso = { tipo: 'tentativa_desfeita', id_pacote: '40000000001', operador: 'operador-sintetico', detalhes: { sessao_id: 'saida-sintetica', leitura_id: 'fabricada', comprovante_id: 'inexistente' } };
    await assertSucceeds(operador.doc('historico/evento-preexistente').set({ tipo: 'tentativa_entrega', id_pacote: '40000000001', detalhes: {} }));
    await assertFails(leitor.doc('historico/desfazer-leitor').set(eventoFalso));
    await assertFails(anonimo.doc('historico/desfazer-anonimo').set(eventoFalso));
    await assertFails(operador.doc('historico/desfazer-fabricado').set(eventoFalso));
    assert.equal((await operador.doc('pacotes/40000000001').get()).data().tentativa_numero, 1);
    const anterior = { id_pacote: '40000000002', status: 'Pacote No Piso', tentativa_numero: 1 };
    const posterior = { ...anterior, status: 'Pacote Com Motorista 2ª Tentativa', tentativa_numero: 2, ultima_saida_lote: 'leitura-valida' };
    const prova = { sessao_id: 'saida-sintetica', leitura_id: 'leitura-valida', id_pacote: anterior.id_pacote, operador: 'operador-sintetico', status: 'ativa', evento_id: 'saida_leitura-valida', controle_id: anterior.id_pacote, estado_anterior: anterior, estado_posterior: posterior };
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await db.doc('pacotes/' + anterior.id_pacote).set(posterior);
      await db.doc('pacotes/40000000003').set(posterior);
      await db.doc('comprovantes_saida/leitura-valida').set(prova);
      await db.doc('controle_saida/saida-sintetica/pacotes/' + anterior.id_pacote).set({ sessao_id: 'saida-sintetica', id_pacote: anterior.id_pacote, leitura_id: 'leitura-valida', status: 'ativa' });
      await db.doc('historico/saida_leitura-valida').set({ tipo: 'tentativa_entrega', id_pacote: anterior.id_pacote, detalhes: { comprovante_saida_id: 'leitura-valida', sessao_id: 'saida-sintetica', leitura_id: 'leitura-valida' } });
    });
    const { serverTimestamp } = await import('firebase/firestore');
    function desfazerDireto(db, usuario = 'operador-sintetico', incluirOutro = false) {
      const batch = db.batch();
      batch.set(db.doc('pacotes/' + anterior.id_pacote), anterior);
      if (incluirOutro) batch.set(db.doc('pacotes/40000000003'), anterior);
      batch.update(db.doc('comprovantes_saida/leitura-valida'), { status: 'desfeita', desfeita_em: serverTimestamp() });
      batch.update(db.doc('controle_saida/saida-sintetica/pacotes/' + anterior.id_pacote), { status: 'desfeita' });
      batch.set(db.doc('historico/saida_desfeita_leitura-valida'), { tipo: 'tentativa_desfeita', id_pacote: anterior.id_pacote, status_anterior: posterior.status, status_novo: anterior.status, operador: usuario, data_hora: serverTimestamp(), detalhes: { sessao_id: 'saida-sintetica', leitura_id: 'leitura-valida', comprovante_saida_id: 'leitura-valida', evento_original_id: 'saida_leitura-valida' } });
      return batch.commit();
    }
    await assertFails(operador.doc('pacotes/' + anterior.id_pacote).set(anterior));
    assert.deepStrictEqual((await operador.doc('pacotes/' + anterior.id_pacote).get()).data(), posterior);
    await assertFails(desfazerDireto(leitor));
    await assertFails(desfazerDireto(anonimo));
    await assertFails(desfazerDireto(operador, 'operador-sintetico', true));
    assert.deepStrictEqual((await operador.doc('pacotes/40000000003').get()).data(), posterior);
    await assertSucceeds(desfazerDireto(operador));
    assert.deepStrictEqual((await operador.doc('pacotes/' + anterior.id_pacote).get()).data(), anterior);
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await db.doc('usuarios/supervisor-sintetico').set({ uid: 'supervisor-sintetico', perfil: 'supervisor', ativo: true });
      await db.doc('lotes/saida-sintetica').set({ status: 'aberto', operador: 'supervisor-sintetico' });
      await db.doc('pacotes/' + anterior.id_pacote).set(posterior);
      await db.doc('comprovantes_saida/leitura-valida').set({ ...prova, operador: 'supervisor-sintetico' });
      await db.doc('controle_saida/saida-sintetica/pacotes/' + anterior.id_pacote).set({ sessao_id: 'saida-sintetica', id_pacote: anterior.id_pacote, leitura_id: 'leitura-valida', status: 'ativa' });
      await db.doc('historico/saida_desfeita_leitura-valida').delete();
    });
    const supervisor = env.authenticatedContext('supervisor-sintetico').firestore();
    await assertSucceeds(desfazerDireto(supervisor, 'supervisor-sintetico'));
    assert.deepStrictEqual((await supervisor.doc('pacotes/' + anterior.id_pacote).get()).data(), anterior);
    console.log('OK operação completa autorizada ao operador e supervisor; leitor, anônimo e alteração de outro pacote negados');
    console.log('OK evento de desfazer exige prova real; leitor e anônimo negados; eventos anteriores compatíveis');
  } finally {
    await env.cleanup();
  }
})().catch(erro => { console.error(erro); process.exitCode = 1; });
