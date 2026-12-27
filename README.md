# Inventário LOG

Aplicação web responsiva (SPA) para controle de inventário de pacotes com insucesso de entrega da operação last-mile **LOG** (Mercado Livre).

HTML/CSS/JS puro · Firebase Firestore · Firebase Auth · GitHub Pages.

---

## Funcionalidades

- **Login** (Firebase Auth — email + senha) com perfis `operador` e `supervisor`.
- **Importação de insucessos** via CSV (idempotente, cidade automática, prévia).
- **Registro físico** com scanner de código de barras (câmera/webcam) + comprovante térmico/PNG.
- **Devoluções** em duas etapas (criação à noite, conferência pela manhã) + comprovante A4/PDF.
- **Atualização em lote** (Entregues / Resolvidos / Devolvidos).
- **Dashboard** (status, atrasos por faixa, motorista/cidade ofensores).
- **Históricos** (Físicos, Sistemáticos, Devoluções, Movimentações) com filtros.
- Permissões por perfil: apenas o **supervisor** pode apagar dados.

---

## Estrutura

```
InventarioLOG/
├── index.html                 # shell da SPA
├── css/
│   └── styles.css             # estilos (mobile-first)
├── js/
│   ├── firebase-config.js     # CREDENCIAIS (substituir)
│   ├── utils.js               # helpers (status, toast, modal, CSV, datas)
│   ├── db.js                  # camada Firestore
│   ├── auth.js                # autenticação e perfis
│   ├── scanner.js             # leitor de código de barras
│   ├── receipts.js            # comprovantes (térmico/PNG, A4/PDF)
│   ├── router.js              # navegação SPA
│   ├── app.js                 # bootstrap
│   └── pages/
│       ├── dashboard.js
│       ├── importar.js
│       ├── registro.js
│       ├── devolucoes.js
│       ├── lote.js
│       └── historicos.js
├── firestore.rules            # regras de segurança (perfis)
├── exemplo_onhold_meli.csv    # CSV de exemplo para teste
└── docs/REQUISITOS.md
```

---

## Setup

### 1. Criar projeto Firebase

1. Acesse <https://console.firebase.google.com> e crie um projeto.
2. **Authentication** → *Sign-in method* → habilite **Email/senha**.
3. **Firestore Database** → crie o banco (modo produção).
4. **Configurações do projeto** → *Seus apps* → registre um app Web e copie o objeto `firebaseConfig`.

### 2. Configurar credenciais

Edite `js/firebase-config.js` e substitua os placeholders pelos valores reais:

```js
const firebaseConfig = {
  apiKey: "...",
  authDomain: "SEU_PROJETO.firebaseapp.com",
  projectId: "SEU_PROJETO",
  storageBucket: "SEU_PROJETO.appspot.com",
  messagingSenderId: "...",
  appId: "..."
};
```

> As chaves do Firebase Web são públicas por natureza; a segurança real vem das **regras do Firestore** (`firestore.rules`) e do Firebase Auth.

### 3. Publicar as regras de segurança

No Console → **Firestore** → aba *Rules*, cole o conteúdo de `firestore.rules` e publique.
(Ou via CLI: `firebase deploy --only firestore:rules`.)

### 4. Criar usuários

1. **Authentication** → *Users* → adicione os usuários (email + senha).
2. No primeiro login, cada usuário gera automaticamente seu documento na coleção `usuarios` com perfil `operador`.
3. Para promover a **supervisor**, edite o documento em `usuarios/{uid}` (Console ou supervisor ativo) e altere `perfil` para `supervisor`. As regras impedem que um operador altere o proprio perfil/ativo. Com o sign-up desligado no Console, contas novas so sao criadas pelo Console.

---

## Rodar localmente

- Abra `index.html` diretamente **ou** use um servidor estático (recomendado para a câmera):

```bash
# Python
python -m http.server 8080

# Node (http-server)
npx http-server -p 8080

# VS Code: extensão "Live Server"
```

Acesse `http://localhost:8080`.

> O scanner de câmera exige **HTTPS** ou **localhost** (requisito de `getUserMedia`). Em produção, o GitHub Pages já fornece HTTPS. A entrada manual de ID (ou leitor USB) funciona em qualquer contexto.

---

## Publicar no GitHub Pages

O site publicado e o conteudo minificado de `dist/` (gerado por `npm run build`), nunca o codigo-fonte. Passo a passo seguro em [docs/PUBLICACAO.md](docs/PUBLICACAO.md). Resumo: **Settings > Pages > Source = "GitHub Actions"**; o workflow `.github/workflows/pages.yml` roda o build e publica `dist/` a cada push em `main`.

---

## Modelo de dados (Firestore)

| Coleção | Chave | Descrição |
|---------|-------|-----------|
| `pacotes` | `id_pacote` | Inventário físico (status, motivos, cidade, datas). |
| `devolucoes` | auto `DEV-...` | Lotes de devolução (aberta/conferida/com faltantes). |
| `usuarios` | `uid` | Perfil (`operador`/`supervisor`). |
| `historico` | auto | Auditoria de todas as movimentações. |
| `comprovantes` | auto `CMP-...` | Registro de comprovantes emitidos. |

Status dos pacotes: `Em Rota`, `Pacote Com Driver`, `Pacote No Piso`, `Pacote Aguardando Devolução`, `Aguardando Devolução 2ª Tentativa`, `Pacote Devolvido`, `Pacote Entregue`, `Pacote Resolvido`.

---

## Teste rápido

1. Faça login.
2. Em **Importar CSV**, selecione `exemplo_onhold_meli.csv`, informe DATA_ROTA e TRANSPORTADORA, gere a prévia e processe.
3. Veja os pacotes no **Dashboard**.
4. Em **Registro Físico**, bipe (ou digite) um ID como `DEF456` e confirme → vira "Pacote No Piso".
5. Em **Devoluções**, crie uma devolução com pacotes "No Piso", depois confira pela manhã.
6. Consulte os **Históricos**.

---

## Observações técnicas

- Bibliotecas externas via CDN: Firebase SDK (compat), `html5-qrcode` (scanner), `jsPDF` (PDF).
- Importação e lote processam em blocos (`setTimeout` yield) para não travar a UI com centenas de pacotes.
- Importação **idempotente** por `id_pacote`; pacotes já bipados fisicamente **não regridem** de status.
- Cidade extraída automaticamente do campo `ENDERECO`.
