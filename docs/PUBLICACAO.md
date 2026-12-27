# Publicação segura (ordem recomendada)

Tudo abaixo é feito **por você**, depois de revisar a branch `seguranca-previa`. Nada foi publicado, enviado ao GitHub nem aplicado no Firebase pela preparação.

## O que a publicação passa a ser

- O GitHub Pages serve apenas `dist/` (gerado por `npm run build`): `index.html`, `css/`, `js/` minificados com cabeçalho de copyright e os `assets/` usados.
- Ficam fora do site: `firestore.rules`, `firebase.json`, `.firebaserc`, `docs/`, `README.md`, `LICENSE`, `exemplo_onhold_meli.csv`, `tests/`, `package*.json`, `build.mjs`, `.github/` e `assets/assinatura-alysson.png` (não rastreada).
- A minificação só dificulta a leitura; **a proteção dos dados vem das regras do Firestore**.

## Passos (sem tirar o site do ar)

0. **Pré-requisitos (antes de qualquer publicação)**:
   - Confirme no Console (Authentication > Settings) que o **sign-up de contas está desligado** e a proteção contra enumeração de e-mails ativa (já feito); contas novas só pelo Console.
   - No Firestore, abra **todos** os docs de `usuarios/{uid}` (incluindo o supervisor) e confirme que o campo `ativo` **existe e é boolean `true`** (não string `"true"`, nem ausente). As regras exigem `ativo == true`; quem falhar nisso perde o acesso assim que as regras forem publicadas. Confirme também ao menos um supervisor ativo.
   - **Não faça push da `main` antes de trocar a Source do Pages** (passo 4): sem isso o Pages publicaria o repositório inteiro como está.
1. **Revise e mescle** `seguranca-previa` em `main` (ainda sem fazer push).
2. **Publique as regras primeiro** (o site atual continua funcionando, pois o app já respeita operador/supervisor):
   - Antes: confirme no Console que **todas as contas existentes têm doc em `usuarios/{uid}` com `ativo: true`** e que ao menos um supervisor ativo existe. Quem não tiver doc ou estiver `ativo:false` perde o acesso no momento da publicação das regras.
   - Console: Firestore > Rules > cole `firestore.rules` > Publicar. Ou CLI: `npx firebase-tools deploy --only firestore:rules --project inventario-log-epe01`.
   - Teste logo em seguida: login de operador (registro físico, devolução) e de supervisor (Usuários, Gerenciamento). Para reverter, republique as regras anteriores (`git show main~N:firestore.rules`).
3. **Troque a fonte do Pages** (site continua no ar com a versão antiga até o próximo deploy): Settings > Pages > Build and deployment > Source = **GitHub Actions**.
4. **Faça o push de `main`**: o workflow `Publicar no GitHub Pages` roda o build e publica `dist/`. Aguarde ficar verde e confira a mesma URL no navegador (login, rotas principais, Ctrl+F5).
5. **Só então privatize o repositório** (Settings > General > Danger Zone > Change visibility > Private). Com GitHub Pro o Pages continua e a URL é a mesma. Antes, confira se há forks do repositório público.
6. Opcional: remova `exemplo_onhold_meli.csv` do histórico se contiver dados reais.

Depois de privatizar, confirme que a URL do site ainda abre e que o workflow continua executando.

## Build e testes locais

```bash
npm ci
npm run build        # gera dist/
npm run test:csv     # injeção de fórmula em CSV
npm run test:rules   # regras do Firestore no emulador (requer Java 25+ no PATH)
node tests/run-e2e.mjs dist chromium   # smoke e2e do dist (Auth+Firestore emulados; PLAYWRIGHT_PATH aponta o playwright)
```
