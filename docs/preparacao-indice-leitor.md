# Perfil Leitor e índice de devoluções

**Situação:** o perfil Leitor está pronto e foi testado **somente no emulador local** (projeto demonstrativo, dados de exemplo). Nada foi publicado, nenhuma regra foi enviada ao Firebase real e nenhum dado real foi lido. Antes de publicar, é preciso fazer a inicialização do índice (explicada abaixo), que **ainda não existe para o banco real**.

## O que o Leitor pode e não pode fazer

- **Pode:** consultar inventário, pacotes, históricos e listas; conferir Devoluções e Ambulâncias que já existem, usando as mesmas telas do Operador; gerar o PDF do comprovante de devolução.
- **Não pode:** criar lista, incluir ou remover pacote de uma lista, apagar lista. Isso é barrado pelas **regras do banco**, não apenas escondendo botões. Os testes tentam essas ações direto no banco e todas são negadas.
- **Supervisor e Operador** continuam fazendo tudo o que faziam, inclusive incluir e remover pacotes.

## Como funciona (em poucas palavras)

1. Cada pacote tem uma "ficha de índice" que diz em quais devoluções abertas ele está. Isso permite ao banco conferir, na hora de gravar, que ninguém colocou o mesmo pacote em duas listas.
2. O banco só aceita mudar a composição de uma lista se a ficha de índice mudar **junto, no mesmo lote**. Mudar só a ficha, ou só a lista, é negado.
3. O banco limita cada gravação a poucos itens. Por isso as listas são gravadas em **lotes de 20 pacotes**. Uma lista de 124 pacotes vira 7 lotes. Cada lote grava lista, índice, pacotes, histórico e um contador de revisão de uma só vez.
4. A conferência (Leitor, Operador ou Supervisor) grava um pacote por vez e só fecha a devolução no final. Se a composição da lista mudar durante a conferência, ela é interrompida com aviso.

## Decisões aceitas

- O Operador não consegue remover da lista um pacote que o Leitor já conferiu.
- Se outra pessoa concluir a devolução enquanto os lotes ainda estão sendo gravados, os pacotes restantes **não** entram nela. O sistema avisa quantos entraram e quantos não, e pergunta se deve criar uma **nova devolução** com os restantes. Uma devolução concluída nunca é reaberta. (Testado em tela, com 20 pacotes já gravados e 25 restantes.)

## O que a inicialização do índice fará nos dados reais

Antes de ligar as novas regras, é preciso criar a ficha de índice de **todos** os pacotes e o contador de controle (`controle_indice/estado`).

- Percorre todas as devoluções abertas e, para cada pacote, anota em quais listas ele está. Listas antigas sem reserva entram também.
- Se um pacote estiver em duas listas, as duas ligações são mantidas e o caso é informado. Nada é apagado nem escolhido automaticamente.
- Grava em blocos de até 400 fichas e confere tudo no final. Se alguma lista for alterada durante o processo, ele **para** e é preciso repetir.
- **Não altera** pacotes, devoluções, históricos ou comprovantes. Só cria/atualiza fichas de índice e o contador.

**Estado do programa:** `scripts/auditar-indice.cjs` tem o modo `--dry-run` (só conta problemas, sem alterar) e `--apply-emulador` (grava, mas só aceita o emulador local) e `--apply-real` (banco real, descrito no roteiro abaixo). O `--apply-real` exige repetir o id do projeto, usa credencial de administrador, roda o dry-run antes e **aborta sem gravar nada** se houver divergência ou conflito; ao final grava um arquivo de relatório. Foi testado apenas contra o emulador (confirmação errada barrada, conflito barrado, aplicação correta com relatório); **nunca foi executado no banco real**.

## Tempo e parada estimados

- No emulador, 401 pacotes de teste foram indexados em cerca de 0,8 segundo.
- **Estimativa, não medida em dados reais:** como cada bloco de 400 fichas é uma gravação, 10.000 pacotes seriam cerca de 25 gravações, na ordem de 1 a 2 minutos no total. O tempo real depende do número de pacotes e da rede, e precisa ser medido com um ensaio autorizado.
- **Parada necessária:** durante a inicialização e a troca das regras, ninguém deve criar, incluir ou remover pacotes em listas (conferir pode continuar a ser evitado por prudência). Janela sugerida: poucos minutos fora do horário de uso, com aviso prévio.
- **Versões antigas do app aberto:** quem estiver com a versão antiga do app, depois que as novas regras entrarem, **terá as gravações de lista negadas** (a versão antiga não atualiza o índice). Todos precisam recarregar a página após a publicação.

## Roteiro de publicação (passo a passo)

Projeto real: `inventario-log-epe01`. Faça em horário sem uso, com todos avisados. Pré-requisitos: `gcloud` e `firebase-tools` instalados e logados com conta de administrador; um bucket do Cloud Storage para o backup; chave de conta de serviço de administrador em arquivo local (nunca no Git); `npm i --no-save firebase-admin` na pasta do projeto.

1. **Avisar a equipe** e pedir que ninguém crie/inclua/remova pacotes em listas até o fim do roteiro.
2. **Backup (obrigatório, sem ele não há reversão):**
   `gcloud firestore export gs://SEU-BUCKET/backup-pre-leitor-AAAAMMDD --project=inventario-log-epe01`
   Anote o caminho. Confirme que terminou: `gcloud firestore operations list --project=inventario-log-epe01`
3. **Dry-run real** (somente lê; mostra os números). Defina a chave e rode:
   `set GOOGLE_APPLICATION_CREDENTIALS=C:\caminho\chave-admin.json`
   `node scripts/auditar-indice.cjs --dry-run-real --confirmo-projeto inventario-log-epe01`
   Só lê, não grava. Esperado: `conflitos`, `idsInvalidos`, `listasInvalidas`, `pacotesAusentes`, `duplicatas` e `indicesDivergentes` iguais a 0. (`indicesAusentes` > 0 é normal antes do passo 4.) Se houver conflito (ex.: pacote em duas listas abertas), resolva e repita.
4. **Aplicar o índice no real:**
   `node scripts/auditar-indice.cjs --apply-real --confirmo-projeto inventario-log-epe01`
   Resultado esperado: JSON com `documentosAtualizados` e arquivo `relatorio-indice-inventario-log-epe01-<hora>.json` na pasta atual. Guarde o relatório. Se falhar, nada de regras/app deve ser publicado.
5. **Publicar as Rules:**
   `firebase deploy --only firestore:rules --project inventario-log-epe01`
6. **Publicar o app** (GitHub Pages): fazer merge da branch `seguranca-previa` em `main` e `git push origin main`; aguardar o fluxo `pages.yml` ficar verde. Peça a todos para recarregar a página (Ctrl+F5).
7. **Validação pós-publicação** (com contas reais, dados de teste):
   - Operador: cria uma devolução com 2 pacotes de teste, confere e conclui.
   - Leitor: abre uma devolução aberta já criada, confere e gera o PDF; confirma que não vê "Nova Devolução" nem "Adicionar pacotes".
   - Supervisor: inclui e remove um pacote em uma lista de teste.
   - Se algo falhar, vá para o passo 8.
8. **Rollback** (só funciona com o backup do passo 2):
   1. Voltar as regras: `git checkout <commit-anterior> -- firestore.rules` e `firebase deploy --only firestore:rules --project inventario-log-epe01`.
   2. Voltar o app: reverter o merge em `main` (`git revert -m 1 <merge>`) e `git push origin main`.
   3. Os dados normalmente não precisam ser restaurados (o índice extra não atrapalha a versão anterior). Somente se houver dado corrompido: `gcloud firestore import gs://SEU-BUCKET/backup-pre-leitor-AAAAMMDD --project=inventario-log-epe01` (isso sobrescreve documentos com o estado do backup; avisar a equipe antes).

## Riscos

- **Índice incompleto ou divergente:** se uma ficha faltar, o banco pode negar uma gravação legítima. A auditoria (`--dry-run`) deve mostrar zero divergências antes de publicar.
- **Pacote em duas listas antigas:** é preservado e informado; precisa ser resolvido por uma pessoa.
- **Falha no meio de uma lista grande:** os lotes já gravados ficam confirmados (a lista fica parcial e consistente). O app avisa e permite salvar de novo para completar. Não há risco de pacote reservado sem ficha de índice, porque cada lote é gravado por inteiro ou não é gravado.
- **Limite do banco:** cada gravação consulta no máximo 20 fichas. O tamanho do lote (20) foi escolhido para respeitar esse limite; aumentá-lo faz as regras falharem.
- **Operador não remove pacote já conferido** pelo Leitor (decisão aceita).

## Como reverter

1. Se houver problema, primeiro **voltar as regras anteriores** (arquivo `firestore.rules` do commit anterior) e a versão anterior do app. Listas, pacotes, históricos e comprovantes não são tocados pela inicialização e continuam válidos.
2. As fichas de índice e o contador podem ficar no banco sem causar dano: a versão anterior do app e das regras não as usa.
3. Antes da publicação real, fazer **exportação (backup) do Firestore** para poder restaurar. Esse procedimento de backup e restauração ainda não foi executado e precisa ser aprovado.
4. Para reativar depois, repetir a auditoria (`--dry-run`), corrigir divergências e só então publicar de novo.

## Como foi testado (emulador)

- Regras: 51 testes (positivos e negativos), incluindo lotes de 20, listas de 124, índice só mudando junto com a lista, Leitor barrado em criar/incluir/remover/apagar, devolução concluída que não reabre, limpeza total.
- Interface em Chromium e WebKit, 24 verificações cada: Supervisor e Operador criam lista de 124, incluem, removem, concluem, importam CSV e limpam a base; Leitor confere Devolução (124 pacotes), confere Ambulância e gera o PDF; conclusão concorrente com oferta de nova devolução.
- Também passam as suítes existentes de CSV e de autenticação.
