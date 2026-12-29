const fs = require('node:fs');
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

async function main() {
  const args = process.argv.slice(2);
  const valor = flag => { const posicao = args.indexOf(flag); return posicao < 0 ? null : args[posicao + 1]; };
  const arquivo = valor('--arquivo');
  const projeto = valor('--projeto');
  const aplicar = args.includes('--aplicar');
  if (!arquivo || !projeto) throw new Error('Informe --arquivo <Motoristas.txt> e --projeto <id>.');
  if (aplicar && valor('--confirmar-projeto') !== projeto) throw new Error('Para gravar, confirme o projeto com --confirmar-projeto <id>.');
  if (aplicar && !process.env.FIRESTORE_EMULATOR_HOST && !process.env.GOOGLE_APPLICATION_CREDENTIALS) throw new Error('Configure credencial administrativa via ambiente antes de gravar.');
  const nomes = fs.readFileSync(arquivo, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).map(nome => nome.trim().replace(/\s+/g, ' ')).filter(Boolean);
  const normalizar = nome => nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();
  const registros = nomes.map(nome => ({ nome, chave: normalizar(nome) }));
  if (registros.length !== 118 || new Set(registros.map(registro => registro.chave)).size !== 118 || registros.some(registro => registro.chave.includes('/') || registro.chave.length > 120)) throw new Error('A lista deve conter 118 nomes válidos e distintos após normalização.');
  if (!aplicar) { console.log('Prévia: 118 motoristas válidos; nenhuma gravação.'); return; }
  const opcoes = { projectId: projeto };
  if (!process.env.FIRESTORE_EMULATOR_HOST) opcoes.credential = applicationDefault();
  initializeApp(opcoes);
  const db = getFirestore();
  let criados = 0, existentes = 0;
  for (const registro of registros) {
    const ref = db.collection('motoristas').doc(registro.chave);
    const criado = await db.runTransaction(async transacao => {
      const atual = await transacao.get(ref);
      if (atual.exists) return false;
      transacao.create(ref, registro);
      return true;
    });
    if (criado) criados++; else existentes++;
  }
  console.log(`Motoristas: ${criados} criados, ${existentes} já existentes.`);
}
main().catch(erro => { console.error(erro.message); process.exitCode = 1; });
