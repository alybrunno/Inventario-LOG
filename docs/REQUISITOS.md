# Documento de Requisitos — Inventário LOG

> Aplicação web responsiva para controle de inventário de pacotes com insucesso de entrega da operação logística **LOG** (last mile do Mercado Livre).

| Campo | Valor |
|-------|-------|
| Produto | Inventário LOG |
| Tipo | Aplicação web responsiva (smartphone + PC) |
| Stack | HTML / CSS / JS puro + Firebase Firestore + Firebase Auth |
| Hospedagem | GitHub Pages |
| Versão do documento | 1.0 |

---

## 1. Visão Geral do Sistema

### 1.1 Objetivo

O **Inventário LOG** é uma aplicação web que controla o ciclo de vida dos pacotes que **não foram entregues** (insucessos e pendências) na operação de last mile da LOG. A aplicação substitui o controle manual em planilhas, oferecendo:

- Importação automática dos insucessos sistêmicos (via CSV extraído do site do Mercado Livre).
- Registro físico (conferência) dos pacotes devolvidos pelos motoristas, com bipagem por código de barras.
- Gestão de devoluções ao centro logístico, com conferência física e comprovantes.
- Emissão de comprovantes (térmicos, PNG, A4/PDF).
- Atualização de inventário em lote (entregues, resolvidos, devolvidos).
- Dashboard operacional e históricos de movimentação.

### 1.2 Problema que Resolve

Pacotes com insucesso de entrega precisam ser rastreados desde o momento em que o sistema do Mercado Livre os reporta até sua resolução final (devolução, nova entrega ou solução alternativa). Hoje existe uma lacuna entre:

1. **O dado sistêmico** — o que o motorista registrou no app dele (status e motivo).
2. **A realidade física** — o que o operador de pátio efetivamente conferiu ao receber o pacote de volta.

A aplicação concilia esses dois mundos, mantendo um inventário físico confiável e auditável.

### 1.3 Escopo

**Dentro do escopo:**
- Controle de pacotes em insucesso/pendência.
- Conferência física por bipagem.
- Devoluções e comprovantes.
- Dashboard e históricos.
- Autenticação e permissões por perfil.

**Fora do escopo:**
- Roteirização e despacho de entregas.
- Integração em tempo real (API) com o Mercado Livre — a entrada de dados é via CSV manual.
- Gestão financeira / faturamento das transportadoras.
- Aplicativo nativo (a solução é web responsiva).

### 1.4 Arquitetura de Alto Nível

```
┌─────────────────────────────────────────────────────────────┐
│  Site Mercado Livre (console) ── Script ──► CSV onhold_meli  │
└─────────────────────────────────────────────────────────────┘
                              │ (importação manual ~00:00)
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                  INVENTÁRIO LOG (SPA)                        │
│   HTML/CSS/JS puro · GitHub Pages                           │
│                                                             │
│   [Importação] [Registro Físico] [Devoluções]              │
│   [Atualização Lote] [Dashboard] [Históricos]              │
│                                                             │
│   Scanner de código de barras (câmera / webcam)            │
└──────────────┬──────────────────────────┬──────────────────┘
               │ Auth (email+senha)        │ Dados (CRUD)
               ▼                           ▼
       ┌──────────────┐           ┌──────────────────┐
       │ Firebase Auth│           │ Firestore (NoSQL)│
       └──────────────┘           └──────────────────┘
```

---

## 2. Glossário de Termos

| Termo | Definição |
|-------|-----------|
| **Pacote** | Unidade física rastreada pelo seu ID (`PACOTE` no CSV). Chave do inventário. |
| **Insucesso** | Pacote que o motorista tentou/registrou como não entregue (`STATUS = INSUCESSO` no CSV). |
| **Pendente** | Pacote ainda pendente de entrega (`STATUS = PENDENTE` no CSV), ainda em rota. |
| **Insucesso sistemático** | Registro proveniente do CSV. Reflete o que o motorista reportou no app do ML. |
| **Insucesso físico** | Conferência feita pelo operador ao receber fisicamente o pacote de volta. |
| **Motivo sistemático** | Motivo informado pelo motorista no app do ML (campo `MOTIVO` do CSV). |
| **Motivo real** | Motivo identificado pelo operador na conferência física. Pode divergir do sistemático. |
| **Bipar** | Ler o código de barras do pacote com scanner (câmera do celular ou webcam). |
| **Registro físico** | Processo de conferência em que o operador bipa o pacote devolvido pelo motorista. |
| **No piso / Pacote No Piso** | Pacote já devolvido fisicamente e conferido, armazenado no pátio. |
| **Devolução** | Lote de pacotes a ser devolvido ao centro logístico do Mercado Livre. |
| **Tentativa de reversão** | Indicação (sim/não) de que o motorista realmente tentou entregar antes do insucesso. |
| **Transportadora** | Empresa responsável pelo motorista. Campo informativo, não acessa o sistema. |
| **Motorista / Driver** | Pessoa que realizou a rota. Campo informativo, não acessa o sistema. |
| **Rota** | Identificador da rota de entrega no ML (campo `ROTA` do CSV). |
| **Operador** | Usuário que opera o pátio. Pode tudo, exceto apagar dados. |
| **Supervisor** | Usuário com acesso total, incluindo exclusão de dados. |
| **Comprovante de insucesso** | Documento entregue ao motorista comprovando a devolução física (térmico + PNG). |
| **Comprovante de devolução** | Documento da devolução ao centro logístico (A4 + PDF). |

---

## 3. Perfis de Usuário e Permissões

A autenticação usa **Firebase Authentication (email + senha)**. Motorista e Transportadora **não** são usuários do sistema — são apenas campos informativos armazenados nos pacotes.

### 3.1 Perfis

| Perfil | Qtd. inicial | Descrição |
|--------|:---:|-----------|
| **Operador** | 4 | Executa toda a operação diária. |
| **Supervisor** | 3 | Acesso total, incluindo exclusão de dados. |

### 3.2 Matriz de Permissões

| Ação | Operador | Supervisor |
|------|:---:|:---:|
| Importar CSV de insucessos | ✅ | ✅ |
| Registro físico (conferência / bipagem) | ✅ | ✅ |
| Criar e conferir devoluções | ✅ | ✅ |
| Atualizar inventário em lote | ✅ | ✅ |
| Gerar comprovantes (insucesso / devolução) | ✅ | ✅ |
| Visualizar dashboard e históricos | ✅ | ✅ |
| Editar registros | ✅ | ✅ |
| **Apagar dados** (pacotes, devoluções, históricos) | ❌ | ✅ |

> **Regra-chave:** a única diferença funcional entre os perfis é a capacidade de **apagar dados**, exclusiva do Supervisor. Toda exclusão deve registrar autor e data no histórico.

---

## 4. Fluxos Detalhados

### 4.1 Fluxo 1 — Importação de Insucessos (Registro Sistemático)

Executado **manualmente pelo operador toda noite (~00:00)**.

**Entrada:** CSV exportado pelo script do console do Mercado Livre.

**Formato do CSV** (separador `;`, uma linha de cabeçalho):

```
ROTA;PACOTE;MOTIVO;MOTORISTA;ENDERECO;STATUS
```

| Coluna | Origem | Observação |
|--------|--------|-----------|
| `ROTA` | `routeId` | Identificador da rota. |
| `PACOTE` | `entity.id` | ID do pacote (chave). |
| `MOTIVO` | `incidentDescription` ou "Pendente de entrega" | Motivo sistemático. |
| `MOTORISTA` | `driver.driverName` | Nome do motorista. |
| `ENDERECO` | `stop.stopAddress` | Endereço da parada (origem da cidade). |
| `STATUS` | `INSUCESSO` ou `PENDENTE` | Classificação do script. |

**Processamento:**

```
Para cada linha do CSV:
  1. Ler ID_PACOTE (PACOTE).
  2. Procurar o pacote no inventário físico já existente (Firestore).
  3. SE o pacote JÁ foi bipado fisicamente (já existe como "Pacote No Piso"):
        → manter / marcar status = "Pacote No Piso"
     SENÃO (ainda não bipado):
        SE STATUS do CSV = PENDENTE → status = "Em Rota"
        SE STATUS do CSV = INSUCESSO → status = "Pacote Com Driver"
  4. Extrair CIDADE automaticamente do campo ENDERECO.
  5. Armazenar MOTIVO como motivo_sistematico.
  6. Solicitar ao operador os campos manuais: DATA_ROTA e TRANSPORTADORA.
  7. Gravar/atualizar o pacote no Firestore e registrar no histórico sistemático.
```

**Diagrama textual:**

```
CSV ──► [Para cada pacote]
          │
          ├─ já bipado? ──SIM──► "Pacote No Piso"
          │
          └─ NÃO
              ├─ CSV = PENDENTE  ──► "Em Rota"
              └─ CSV = INSUCESSO ──► "Pacote Com Driver"

Campos automáticos: CIDADE (de ENDERECO), MOTIVO_SISTEMATICO
Campos manuais:     DATA_ROTA, TRANSPORTADORA
```

**Regras:**
- A importação é **idempotente por ID_PACOTE**: reimportar o mesmo CSV não deve duplicar pacotes.
- Pacotes já conferidos fisicamente **não** regridem de status pela reimportação.
- Registrar no histórico sistemático cada importação (data, operador, totais importados/atualizados).

---

### 4.2 Fluxo 2 — Registro Físico (Conferência de Insucesso)

Quando o motorista **devolve fisicamente** os pacotes ao pátio.

**Passos:**

```
1. Operador abre "Registro Físico".
2. Bipa o pacote (câmera no celular ou webcam no PC).
3. Sistema localiza o pacote pelo ID bipado.
4. Operador preenche:
     - Motivo sistemático (pré-carregado do CSV; editável/confirmável)
     - Motivo real (identificado pelo operador)
     - Nome do motorista
     - Tentativa de reversão: SIM / NÃO
         (o motorista realmente tentou entregar?)
5. Pacote muda para status "Pacote No Piso".
6. Ao final, gera-se o Comprovante de Insucesso (ver Fluxo 4).
```

**Regras:**
- **Motivo sistemático** = o que o motorista colocou no app dele.
- **Motivo real** = o que o operador identifica na conferência (pode divergir).
- Se o pacote bipado não existir no inventário (não veio em nenhum CSV), o sistema deve **alertar** e permitir criar o registro físico manualmente.
- Cada conferência gera uma entrada no histórico de insucessos físicos (data/hora, operador, motorista).

---

### 4.3 Fluxo 3 — Devoluções

Processo em **duas etapas**: criação (noite) e conferência (manhã seguinte).

#### Etapa A — Criação da Devolução (noite)

```
1. Operador cria uma nova Devolução.
2. Bipa cada pacote fisicamente para adicioná-lo à lista da devolução.
3. Cada pacote incluído → status "Pacote Aguardando Devolução".
4. A devolução fica aberta até a conferência da manhã.
```

#### Etapa B — Conferência Física (manhã, antes de carregar o caminhão)

```
1. Operador abre a devolução criada e inicia a conferência.
2. Bipa cada pacote e o sistema compara com a lista da devolução:

     ┌─ Pacote está na lista ──────────► marca como conferido
     │
     └─ Pacote NÃO está na lista ──────► ALERTA ao operador
                                          sugere criar OUTRA devolução
                                          para esse pacote

3. Ao concluir a conferência:
     SE houver pacotes faltantes (na lista mas não bipados):
        → AVISO de pacotes faltantes
        → esses pacotes ficam "Aguardando Devolução 2ª Tentativa"
     Pacotes conferidos → status "Pacote Devolvido"

4. Gera-se o Comprovante de Devolução (A4 + PDF).
```

**Diagrama textual:**

```
NOITE                              MANHÃ
─────                              ─────
Criar devolução                    Conferir devolução
   │ bipa pacotes                     │ bipa cada pacote
   ▼                                  ▼
"Pacote Aguardando Devolução"   ┌─ na lista? ─SIM─► "Pacote Devolvido"
                                └─ NÃO ─► ALERTA (sugerir nova devolução)

   faltantes ao concluir ──► "Aguardando Devolução 2ª Tentativa"
```

**Comprovante de Devolução** (impresso em **A4** + exportação **PDF**):

| Campo |
|-------|
| Data/hora da devolução |
| ID do pacote |
| Data da rota (DATA_ROTA) |
| Motivo sistemático |
| Motivo real |
| Transportadora |

**Regras:**
- Um pacote bipado fora da lista **nunca** é adicionado silenciosamente — sempre gera alerta.
- Pacotes em "Aguardando Devolução 2ª Tentativa" devem poder ser incluídos em uma próxima devolução.
- A conferência deve registrar operador e data/hora.

---

### 4.4 Fluxo 4 — Comprovantes de Insucesso (Devolução Física pelo Motorista)

Emitido no **Registro Físico (Fluxo 2)**, quando o motorista devolve pacotes.

**Saídas:**
1. **Papel impresso** via **impressora térmica**.
2. **Imagem PNG** para envio via **WhatsApp**.

**Dados do comprovante:**

| Campo |
|-------|
| Lista de pacotes devolvidos (IDs) |
| Motorista |
| Data/hora |
| Operador responsável |

**Regras:**
- O comprovante consolida todos os pacotes devolvidos pelo motorista naquela conferência.
- O layout do PNG deve ser legível em tela de celular (proporção vertical, fonte grande).
- O layout térmico deve respeitar a largura do papel (tipicamente 58/80 mm).

---

### 4.5 Fluxo 5 — Atualização de Inventário (em Lote)

Processo **semi-automático**: o operador importa uma lista de IDs e aplica um status em lote.

```
1. Operador cola/importa uma lista de IDs de pacotes.
2. Escolhe um dos três botões:
     [ Pacotes Entregues ]   → status "Pacote Entregue"
     [ Pacotes Resolvidos ]  → status "Pacote Resolvido"
     [ Pacotes Devolvidos ]  → status "Pacote Devolvido"
3. Sistema atualiza o status de todos os IDs encontrados.
4. IDs não encontrados são reportados ao operador.
```

**Regras:**
- Cada atualização em lote registra no histórico (quantidade, status aplicado, operador, data/hora).
- IDs inexistentes **não** devem ser criados automaticamente; apenas reportados.

---

### 4.6 Fluxo 6 — Status dos Pacotes

Lista completa dos status possíveis:

| Status | Significado |
|--------|-------------|
| **Em Rota** | Pacote pendente de entrega (veio como `PENDENTE` do CSV). |
| **Pacote Com Driver** | Insucesso ainda não devolvido fisicamente (veio como `INSUCESSO`). |
| **Pacote No Piso** | Devolvido fisicamente pelo motorista e bipado (conferido). |
| **Pacote Aguardando Devolução** | Incluído em uma devolução, mas ainda não conferido. |
| **Aguardando Devolução 2ª Tentativa** | Não conferido na devolução anterior. |
| **Pacote Devolvido** | Conferido e devolvido ao centro logístico. |
| **Pacote Entregue** | Motorista conseguiu entregar em outra data. |
| **Pacote Resolvido** | Problema solucionado por outro meio. |

(Ver seção 6 para transições.)

---

### 4.7 Fluxo 7 — Dashboard (Painel de Controle)

Indicadores principais:

- **Quantidade de pacotes por status** (todos os status da seção 4.6).
- **Pacotes atrasados** por faixa:
  - 1 dia
  - 3 dias
  - 5+ dias
  - 15+ dias
- **Motorista mais ofensor** (maior nº de insucessos).
- **Cidade mais ofensora** (maior nº de insucessos).
- **Dados gerais da operação** (totais e resumos).

**Regras:**
- O atraso é calculado a partir de `DATA_ROTA` até a data atual, considerando apenas pacotes ainda não resolvidos/entregues/devolvidos.
- Os rankings de motorista e cidade devem permitir filtro por período.

---

### 4.8 Fluxo 8 — Históricos

Áreas de consulta:

- **Histórico de insucessos físicos** — conferências realizadas (Fluxo 2).
- **Histórico de insucessos sistemáticos** — importações de CSV (Fluxo 1).
- **Histórico de devoluções** — devoluções criadas e conferidas (Fluxo 3).
- **Movimentações do inventário** — visão unificada de todas as transições de status.

**Regras:**
- Cada registro de histórico deve conter: data/hora, operador, ação, pacote(s) afetado(s) e status anterior/novo quando aplicável.
- Históricos são somente-leitura para Operador; apenas Supervisor pode apagar.

---

## 5. Modelo de Dados (Firestore)

Firestore é NoSQL orientado a documentos. Proposta de coleções:

### 5.1 Coleção `pacotes`

Documento identificado pelo **ID do pacote** (`PACOTE`).

| Campo | Tipo | Origem | Descrição |
|-------|------|--------|-----------|
| `id_pacote` | string | CSV `PACOTE` | Chave do documento. |
| `rota` | string | CSV `ROTA` | Rota de origem. |
| `motivo_sistematico` | string | CSV `MOTIVO` | Motivo informado pelo motorista. |
| `motivo_real` | string | Registro físico | Motivo identificado pelo operador. |
| `motorista` | string | CSV / físico | Nome do motorista (informativo). |
| `transportadora` | string | Manual (importação) | Transportadora (informativo). |
| `endereco` | string | CSV `ENDERECO` | Endereço completo da parada. |
| `cidade` | string | Derivado de `ENDERECO` | Cidade extraída automaticamente. |
| `data_rota` | date | Manual (importação) | Data da rota. |
| `status` | string (enum) | Fluxos | Status atual (ver seção 6). |
| `tentativa_reversao` | boolean | Registro físico | Motorista tentou entregar? |
| `status_csv` | string | CSV `STATUS` | `INSUCESSO` \| `PENDENTE` (original). |
| `devolucao_id` | string (ref) | Fluxo 3 | Devolução associada, se houver. |
| `criado_em` | timestamp | Sistema | Data de criação. |
| `atualizado_em` | timestamp | Sistema | Última atualização. |
| `bipado_fisicamente` | boolean | Fluxo 2 | Já passou por registro físico. |

### 5.2 Coleção `devolucoes`

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `id` | string | Identificador da devolução. |
| `criada_em` | timestamp | Data/hora de criação (noite). |
| `conferida_em` | timestamp | Data/hora da conferência (manhã). |
| `status` | string (enum) | `aberta` \| `conferida` \| `conferida_com_faltantes`. |
| `operador_criacao` | string (ref) | Operador que criou. |
| `operador_conferencia` | string (ref) | Operador que conferiu. |
| `pacotes` | array\<string\> | IDs dos pacotes incluídos. |
| `pacotes_conferidos` | array\<string\> | IDs efetivamente bipados na conferência. |
| `pacotes_faltantes` | array\<string\> | IDs não conferidos → 2ª tentativa. |

### 5.3 Coleção `usuarios`

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `uid` | string | UID do Firebase Auth. |
| `nome` | string | Nome do usuário. |
| `email` | string | Email de login. |
| `perfil` | string (enum) | `operador` \| `supervisor`. |
| `ativo` | boolean | Usuário ativo. |

### 5.4 Coleção `historico`

Registro unificado de movimentações (também usado pelas visões específicas).

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `id` | string | Identificador do evento. |
| `tipo` | string (enum) | `importacao_sistematica` \| `registro_fisico` \| `devolucao` \| `atualizacao_lote` \| `exclusao`. |
| `id_pacote` | string | Pacote afetado (quando aplicável). |
| `status_anterior` | string | Status antes do evento. |
| `status_novo` | string | Status após o evento. |
| `operador` | string (ref) | Quem executou. |
| `data_hora` | timestamp | Quando ocorreu. |
| `detalhes` | map | Dados extras (totais, motivo, etc.). |

### 5.5 Coleção `comprovantes` (opcional)

Registro dos comprovantes emitidos para auditoria.

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `id` | string | Identificador. |
| `tipo` | string (enum) | `insucesso` \| `devolucao`. |
| `pacotes` | array\<string\> | IDs envolvidos. |
| `motorista` | string | Motorista (comprovante de insucesso). |
| `operador` | string (ref) | Operador emissor. |
| `emitido_em` | timestamp | Data/hora de emissão. |

### 5.6 Diagrama de Entidades (textual)

```
usuarios ──(operador)──► historico ◄──(afeta)── pacotes
                                                    │
                                                    │ devolucao_id
                                                    ▼
                                                devolucoes
                                                    │
                                                    └──► comprovantes
```

---

## 6. Lista de Status e Transições

### 6.1 Enumeração de Status

```
Em Rota
Pacote Com Driver
Pacote No Piso
Pacote Aguardando Devolução
Aguardando Devolução 2ª Tentativa
Pacote Devolvido
Pacote Entregue
Pacote Resolvido
```

### 6.2 Máquina de Estados (transições válidas)

| De | Para | Gatilho |
|----|------|---------|
| *(novo)* | **Em Rota** | Importação CSV, `STATUS = PENDENTE`, não bipado. |
| *(novo)* | **Pacote Com Driver** | Importação CSV, `STATUS = INSUCESSO`, não bipado. |
| *(novo)* / Em Rota / Com Driver | **Pacote No Piso** | Importação detecta pacote já bipado **ou** Registro Físico (Fluxo 2). |
| Em Rota | **Pacote Entregue** | Atualização em lote "Entregues". |
| Em Rota / Com Driver / No Piso | **Pacote Resolvido** | Atualização em lote "Resolvidos". |
| Pacote No Piso | **Pacote Aguardando Devolução** | Incluído em devolução (Fluxo 3-A). |
| Pacote Aguardando Devolução | **Pacote Devolvido** | Conferido na devolução (Fluxo 3-B) ou lote "Devolvidos". |
| Pacote Aguardando Devolução | **Aguardando Devolução 2ª Tentativa** | Faltante ao concluir conferência. |
| Aguardando Devolução 2ª Tentativa | **Pacote Aguardando Devolução** | Incluído em nova devolução. |

**Diagrama de transições:**

```
            ┌──────────┐  lote entregues   ┌───────────────┐
  CSV ─────►│  Em Rota │──────────────────►│Pacote Entregue│
 PENDENTE   └────┬─────┘                    └───────────────┘
                 │
  CSV ────► ┌────▼─────────────┐  registro físico  ┌───────────────┐
 INSUCESSO  │Pacote Com Driver │──────────────────►│Pacote No Piso │
            └──────────────────┘                   └───────┬───────┘
                                                           │ incluir em devolução
                                                           ▼
                                           ┌──────────────────────────┐
                                           │Pacote Aguardando Devolução│
                                           └───┬──────────────────┬────┘
                                 conferido OK  │                  │ faltante
                                               ▼                  ▼
                                  ┌────────────────┐   ┌───────────────────────────────┐
                                  │Pacote Devolvido│   │Aguardando Devolução 2ª Tentativa│
                                  └────────────────┘   └──────────────┬────────────────┘
                                                                      │ nova devolução
                                                                      ▼
                                                      (volta a "Pacote Aguardando Devolução")

  Qualquer status ativo ──lote resolvidos──► Pacote Resolvido
```

---

## 7. Regras de Negócio

**RN-01 — Chave única por pacote.** Cada pacote é identificado unicamente por `id_pacote`. Importações são idempotentes por esse ID.

**RN-02 — Não regressão de status por reimportação.** Pacote já conferido fisicamente ("Pacote No Piso" ou posterior) não volta para "Em Rota"/"Com Driver" ao reimportar o CSV.

**RN-03 — Classificação na importação.** Pacote não bipado: `PENDENTE → Em Rota`; `INSUCESSO → Pacote Com Driver`. Pacote já bipado: `→ Pacote No Piso`.

**RN-04 — Cidade automática.** A cidade é derivada do campo `ENDERECO`; nunca digitada manualmente na importação.

**RN-05 — Campos manuais da importação.** `DATA_ROTA` e `TRANSPORTADORA` são informados pelo operador durante a importação.

**RN-06 — Dois motivos distintos.** `motivo_sistematico` (app do motorista) e `motivo_real` (operador) coexistem; o real pode divergir do sistemático.

**RN-07 — Tentativa de reversão.** No registro físico, o operador registra se o motorista realmente tentou entregar (sim/não).

**RN-08 — Bip fora da lista na devolução.** Pacote bipado na conferência que não pertence à devolução gera alerta e sugestão de nova devolução; nunca é adicionado silenciosamente.

**RN-09 — Faltantes na devolução.** Ao concluir a conferência, pacotes não bipados da lista vão para "Aguardando Devolução 2ª Tentativa" e disparam aviso.

**RN-10 — Comprovantes obrigatórios.** Devolução física do motorista gera comprovante de insucesso (térmico + PNG); devolução ao centro gera comprovante de devolução (A4 + PDF).

**RN-11 — Atualização em lote sem criação.** A atualização em lote só altera pacotes existentes; IDs inexistentes são reportados, não criados.

**RN-12 — Exclusão restrita.** Apenas Supervisor pode apagar dados; toda exclusão é registrada no histórico com autor e data/hora.

**RN-13 — Auditoria de movimentações.** Toda transição de status gera entrada no histórico (pacote, status anterior/novo, operador, data/hora).

**RN-14 — Cálculo de atraso.** O atraso é contado de `DATA_ROTA` até a data atual, apenas para pacotes ainda não resolvidos/entregues/devolvidos.

**RN-15 — Informativos sem acesso.** Motorista e transportadora são apenas dados; não possuem login nem acesso ao sistema.

---

## 8. Requisitos Não-Funcionais

**RNF-01 — Responsividade (mobile-first).** A interface deve ser projetada primeiro para smartphone e adaptar-se a PC. Operações de bipagem priorizam o uso em celular.

**RNF-02 — Scanner de código de barras.** Leitura via câmera do celular e via webcam no desktop. Deve funcionar com os códigos dos pacotes do Mercado Livre.

**RNF-03 — Hospedagem.** GitHub Pages (site estático). Sem backend próprio; toda a lógica roda no cliente.

**RNF-04 — Persistência.** Firebase Firestore como banco de dados único.

**RNF-05 — Autenticação.** Firebase Auth (email + senha); rotas/telas protegidas por perfil.

**RNF-06 — Geração de documentos.**
- Comprovante de insucesso: impressora térmica + PNG.
- Comprovante de devolução: A4 + PDF.

**RNF-07 — Desempenho.** Importação de CSV e atualizações em lote devem processar centenas de pacotes sem travar a interface (processamento assíncrono / em blocos).

**RNF-08 — Disponibilidade.** Operação noturna (~00:00) e matinal; o sistema deve estar disponível nesses horários críticos.

**RNF-09 — Compatibilidade de navegadores.** Navegadores modernos (Chrome/Edge/Firefox) com suporte a `getUserMedia` para o scanner.

**RNF-10 — Segurança.** Regras de segurança do Firestore alinhadas aos perfis (operador não apaga; supervisor apaga). Credenciais nunca expostas no código versionado.

**RNF-11 — Usabilidade.** Fluxos de bipagem com feedback visual/sonoro imediato de sucesso/erro na leitura.

**RNF-12 — Integridade.** Operações idempotentes e validação de IDs para evitar duplicidade e inconsistência de inventário.

---

## 9. Wireframes Textuais das Telas Principais

### 9.1 Login

```
┌───────────────────────────────┐
│          INVENTÁRIO LOG       │
│                               │
│   Email    [________________] │
│   Senha    [________________] │
│                               │
│          [   Entrar   ]       │
│                               │
│   Firebase Auth (email+senha) │
└───────────────────────────────┘
```

### 9.2 Dashboard

```
┌──────────────────────────────────────────────┐
│  INVENTÁRIO LOG        [Operador: Fulano ▾]   │
├──────────────────────────────────────────────┤
│  PACOTES POR STATUS                           │
│  Em Rota: 120   Com Driver: 45   No Piso: 30  │
│  Aguard. Dev.: 12   2ª Tent.: 3   Devolv.: 88 │
│  Entregue: 210   Resolvido: 17                │
├──────────────────────────────────────────────┤
│  ATRASADOS   1d:40  3d:22  5d+:15  15d+:4     │
├──────────────────────────────────────────────┤
│  Motorista ofensor: João (18 insuc.)          │
│  Cidade ofensora:   São Paulo (52 insuc.)     │
├──────────────────────────────────────────────┤
│ [Importar] [Reg.Físico] [Devoluções] [Lote]  │
│ [Históricos]                                  │
└──────────────────────────────────────────────┘
```

### 9.3 Importação de Insucessos

```
┌──────────────────────────────────────────────┐
│  IMPORTAR INSUCESSOS (CSV)                    │
│                                               │
│  Arquivo: [ Selecionar onhold_meli.csv ]      │
│  DATA_ROTA:      [ __/__/____ ]               │
│  TRANSPORTADORA: [_________________]          │
│                                               │
│            [ Processar Importação ]           │
├──────────────────────────────────────────────┤
│  Prévia:                                      │
│  PACOTE   STATUS CSV   → NOVO STATUS   CIDADE │
│  ABC123   PENDENTE     → Em Rota       SP     │
│  DEF456   INSUCESSO    → Com Driver    Osasco │
│  GHI789   INSUCESSO    → No Piso*      SP      │
│  * já bipado fisicamente                      │
└──────────────────────────────────────────────┘
```

### 9.4 Registro Físico (Conferência)

```
┌──────────────────────────────────────────────┐
│  REGISTRO FÍSICO            [ 📷 Bipar ]      │
│                                               │
│  Pacote bipado: DEF456                        │
│  Motivo sistemático: [Ausente__________] (ed.)│
│  Motivo real:        [Endereço errado__]      │
│  Motorista:          [João_____________]      │
│  Tentou entregar?     ( ) Sim   ( ) Não       │
│                                               │
│         [ Confirmar → Pacote No Piso ]        │
├──────────────────────────────────────────────┤
│  Conferidos nesta sessão: 7 pacotes           │
│      [ Gerar Comprovante (Térmico/PNG) ]      │
└──────────────────────────────────────────────┘
```

### 9.5 Devoluções — Criação (noite)

```
┌──────────────────────────────────────────────┐
│  NOVA DEVOLUÇÃO            [ 📷 Bipar ]       │
│                                               │
│  Pacotes incluídos (bipados):                 │
│   • ABC123  → Aguardando Devolução            │
│   • DEF456  → Aguardando Devolução            │
│   • ...                                       │
│                                               │
│  Total: 24 pacotes                            │
│            [ Salvar Devolução ]               │
└──────────────────────────────────────────────┘
```

### 9.6 Devoluções — Conferência (manhã)

```
┌──────────────────────────────────────────────┐
│  CONFERIR DEVOLUÇÃO #2026-001  [ 📷 Bipar ]  │
│                                               │
│  Bipado: ABC123  ✅ na lista → Devolvido      │
│  Bipado: XYZ999  ⚠ NÃO está na lista!         │
│           → [ Criar nova devolução ]          │
│                                               │
│  Conferidos: 20 / 24                          │
│  Faltantes: 4 → Aguardando 2ª Tentativa       │
│                                               │
│   [ Concluir Conferência ]                    │
│   [ Gerar Comprovante (A4/PDF) ]              │
└──────────────────────────────────────────────┘
```

### 9.7 Atualização em Lote

```
┌──────────────────────────────────────────────┐
│  ATUALIZAR INVENTÁRIO (LOTE)                  │
│                                               │
│  Cole/importe os IDs:                         │
│  [ ABC123                                   ] │
│  [ DEF456                                   ] │
│  [ ...                                      ] │
│                                               │
│  [ Pacotes Entregues ] [ Resolvidos ]         │
│  [ Pacotes Devolvidos ]                       │
├──────────────────────────────────────────────┤
│  Resultado: 18 atualizados, 2 não encontrados │
└──────────────────────────────────────────────┘
```

### 9.8 Históricos

```
┌──────────────────────────────────────────────┐
│  HISTÓRICOS                                   │
│  [Físicos] [Sistemáticos] [Devoluções] [Movs] │
├──────────────────────────────────────────────┤
│  DATA/HORA     TIPO         PACOTE   STATUS    │
│  26/11 00:12  Importação    —        +120 pac. │
│  26/11 08:30  Reg.Físico    DEF456   →No Piso  │
│  26/11 09:05  Devolução     ABC123   →Devolv.  │
│  26/11 09:40  Exclusão*     GHI789   (removido)│
│  * somente Supervisor                         │
└──────────────────────────────────────────────┘
```

---

## Apêndice A — Mapeamento Script → CSV → Inventário

| Campo Script (ML API) | Coluna CSV | Campo Firestore | Uso |
|-----------------------|-----------|-----------------|-----|
| `routeId` | `ROTA` | `rota` | Rastreio da rota |
| `entity.id` | `PACOTE` | `id_pacote` | Chave do inventário |
| `incidentDescription` / "Pendente de entrega" | `MOTIVO` | `motivo_sistematico` | Motivo do motorista |
| `driver.driverName` | `MOTORISTA` | `motorista` | Informativo |
| `stop.stopAddress` | `ENDERECO` | `endereco` / `cidade` | Endereço + cidade derivada |
| `frontStatus` → classificação | `STATUS` | `status_csv` → `status` | Em Rota / Com Driver |

> O script (`Script Extrair On-Hold paginação automática.txt`) roda no console do site do Mercado Livre, pagina automaticamente as rotas, ignora pacotes `delivered` e `transferred`, e exporta `onhold_meli.csv` com separador `;`.
