# Balcão

Central de chamados. Clientes abrem chamados, uma IA faz a triagem (categoria e prioridade) em segundo plano, atendentes assumem, respondem e resolvem, e o admin acompanha as estatísticas.

- `api/`: API em Express + Prisma + Postgres e o worker de triagem.
- `web/`: front em React + Vite.
- `blackbox/`: testes caixa-preta da API (o contrato).
- `kit-gates/`: kit que testa os gates.
- `scripts/`: subida/derrubada por cópia (`balcao.mjs`) e gates (`gates.mjs`).

Este repositório tem um *harness*: qualquer pessoa ou agente sobe o ambiente com um comando, trabalha em várias cópias (worktrees) ao mesmo tempo e prova com os gates que não quebrou nada. Agentes começam pelo [AGENTS.md](AGENTS.md).

## Como rodar

### Pré-requisitos

- Linux ou macOS (no Windows, use o WSL)
- Node.js 22 ou superior (LTS)
- Docker com `docker compose` v2
- Git

Nada mais: as dependências de cada pasta são instaladas pela subida, e o Postgres roda em container.

### Comandos (na raiz da cópia)

| Comando | O que faz |
|---|---|
| `npm run up` | Sobe tudo desta cópia: instala dependências (`npm ci`, só quando o lockfile muda), Postgres próprio, migrations, seed, API, worker e front. Ativa o hook de Git. Pode rodar de novo sem derrubar: reinicia os processos e mantém portas e dados. |
| `npm run down` | Derruba tudo o que o `up` desta cópia iniciou (API, worker, front e o Postgres dela). Os dados ficam. `npm run down -- --purge` apaga também o banco e os anexos. |
| `npm run status` | Mostra o que está no ar e os endereços, sem reiniciar nada. |
| `npm run contract` | Roda a suíte caixa-preta (`blackbox/`) contra a API desta cópia. |
| `npm run gates` | Roda todas as verificações (G1 a G12) e lista as violações. |

### O que a subida informa

```
Balcão no ar — cópia copia_a_1a2b3c
  API:     http://localhost:4123        (saúde: http://localhost:4123/api/health)
  Front:   http://localhost:5323
  Banco:   postgresql://balcao:balcao@localhost:15655/balcao_copia_a_1a2b3c
           (container do projeto compose "balcao-copia-a-1a2b3c", banco balcao_copia_a_1a2b3c)
  Anexos:  /caminho/da/copia-a/.balcao/uploads
  Worker:  pid 4242 (IA em modo fake)
  Logs:    /caminho/da/copia-a/.balcao/logs/{api,worker,web}.log
```

As portas variam por cópia: use sempre as da saída. A IA roda em modo fake por padrão (classifica por palavras-chave, sem chave nenhuma). Para usar a OpenAI, coloque `AI_MODE=openai` e `OPENAI_API_KEY` em `api/.env`; a subida preserva esses valores.

### Duas cópias ao mesmo tempo

```bash
cd copia-a && npm run up
git worktree add ../copia-b && cd ../copia-b && npm run up
```

Cada uma tem suas portas, seu banco, sua pasta de anexos e seu worker, e cada front conversa com a API da própria cópia.

### Testes

- Unitários da API (sem banco): `cd api && npm test` (também fazem parte dos gates, G3).
- Caixa-preta, com a cópia no ar: `npm run contract` (equivale a `cd blackbox && npm ci && API_URL=<API da saída do up> npm test`, com o `API_URL` desta cópia já preenchido).
- Integração: veja [docs/ambiente.md](docs/ambiente.md#problemas-comuns).

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Gates

`npm run gates` roda todas as verificações em paralelo, sem parar na primeira falha (leva poucos segundos). No fim, lista uma linha por violação, com o ID da regra e o arquivo (para dependência sem uso, também o nome dela), e sai com código 1 se algo falhou:

```
G4 api/src/http/routes/stats.ts — importa api/src/repositories/prisma.ts
G10 api/package.json:22 left-pad — dependência sem uso: left-pad
```

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | `tsc --noEmit` (tsconfig de cada pasta) |
| G2 | Lint sem erro e sem warning, incluindo variável/import sem uso e `any` explícito | ESLint + typescript-eslint (`eslint.config.mjs`, `--max-warnings 0`) |
| G3 | Testes unitários da API (`api/src/**/*.test.ts`) passam | Vitest |
| G4 | `api/src/http/` não importa `@prisma/client` nem `api/src/repositories/` | dependency-cruiser (`.dependency-cruiser.cjs`) |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | `scripts/gates/source-rules.mjs` (AST do TypeScript) |
| G6 | `api/src/services/` não importa express, multer nem `api/src/http/`, nem por `import type` | dependency-cruiser com `tsPreCompilationDeps` |
| G7 | `openai` só em `api/src/integrations/` | dependency-cruiser |
| G8 | `web/` não importa arquivos de `api/`, nem por `import type` | dependency-cruiser com `tsPreCompilationDeps` |
| G9 | Sem import circular em `api/src/` e `web/src/` | dependency-cruiser |
| G10 | Sem arquivo, export (inclusive de tipo) ou dependência sem uso em `api/` e `web/` | Knip (`api/knip.json`, `web/knip.json`) |
| G11 | **Própria:** `@prisma/client` só em `api/src/repositories/` | dependency-cruiser |
| G12 | **Própria:** sem endereço fixo (`localhost`, `127.0.0.1`, `0.0.0.0`, `/tmp/`) em `api/src/` e `web/src/` fora de `config/` | `scripts/gates/source-rules.mjs` (AST) |

Não há comentário de supressão (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`) em `api/src` e `web/src`, e nenhum arquivo dessas pastas fica fora das ferramentas. As únicas exceções são as que definem cada regra (as pastas `config/` em G5 e G12, `integrations/` em G7, `repositories/` em G11).

### Regras próprias

- **G11 — `@prisma/client` só nos repositórios.** O worker abria o próprio `PrismaClient` com `process.env.DATABASE_URL`, fora dos repositórios e fora de qualquer regra de camada (G4 só olha `http/`), e serviços usavam tipos do Prisma. Hoje há uma conexão só (`api/src/repositories/prisma.ts`), e o resto do código usa os tipos de `api/src/domain/`.
- **G12 — sem endereço fixo fora de `config/`.** O Balcão achava que era a única cópia: CORS fixo em `localhost:5173`, URL da API fixa em `localhost:4000` em três lugares do front e anexos em `/tmp/balcao/uploads` para todas as cópias. Com duas worktrees, o front da segunda falava com a API da primeira. Endereço agora é só padrão em `config/`, e a subida grava os valores de cada cópia.

### Como aplicar os exemplos de violação das regras próprias

Os exemplos estão versionados em `kit-gates/violacoes/G11-*` e `kit-gates/violacoes/G12-*`, no formato do kit. Com `git status` limpo e dependências instaladas (`npm run up`), o kit planta cada exemplo, roda os gates, confere a linha com o ID e o arquivo e desfaz:

```bash
bash kit-gates/verificar.sh . "npm run gates" G11
bash kit-gates/verificar.sh . "npm run gates" G12
```

Para ver na mão, copie um `.modelo` para o caminho dele sem a extensão, rode os gates e apague o arquivo:

```bash
cp kit-gates/violacoes/G11-a-worker-abre-prisma/arquivos/api/src/jobs/limpa-triagem.ts.modelo api/src/jobs/limpa-triagem.ts
npm run gates        # falha: G11 api/src/jobs/limpa-triagem.ts ...
rm api/src/jobs/limpa-triagem.ts
```

O kit inteiro (G1 a G12): `bash kit-gates/verificar.sh . "npm run gates"`.

### Hook de Git

`.githooks/pre-commit` roda os gates (inclusive G1 com `tsc` e G2 com ESLint) e bloqueia o commit se algum falhar. A subida ativa o hook com `git config core.hooksPath .githooks`, sem passo extra, e a configuração vale para todas as worktrees.

Detalhes: [docs/gates.md](docs/gates.md).

## Decisões

### Como as cópias foram isoladas

- **Um Postgres por cópia.** Cada cópia sobe o seu container, num projeto do docker compose próprio (`balcao-<cópia>`, derivado do nome da pasta e de um hash do caminho), com volume, porta e banco (`balcao_<cópia>`) próprios. Derrubar uma cópia derruba só o container dela.
- **Portas livres e estáveis.** A subida escolhe portas livres para banco, API e front, começando num ponto derivado do caminho da cópia, pulando portas ocupadas e as já reservadas por outras worktrees do repositório. As portas ficam em `.balcao/state.json` e são reaproveitadas nas próximas subidas.
- **Configuração por cópia, não no código.** A subida grava `api/.env` (banco, porta, pasta de anexos, CORS) e `web/.env.local` (`VITE_API_URL`, `WEB_PORT`). O código lê tudo de `config/`, com os padrões antigos preservados.
- **Anexos e logs dentro da cópia**, em `.balcao/uploads` e `.balcao/logs` (ignorados pelo Git).
- **Processos por grupo.** API, worker e front sobem em segundo plano, cada um no seu grupo de processos. O `down` encerra o grupo inteiro (inclusive filhos do `tsx watch` e do Vite), conferindo antes que o pid pertence àquela cópia.
- **Subida idempotente.** Rodar o `up` de novo reinicia só os processos da cópia, e a seed passou a fazer upsert das contas e a criar os chamados de exemplo só se faltarem.

### Como as violações que já existiam foram corrigidas

Os gates foram escritos primeiro (commit `f774d4c`, 90 violações na `main`), e o código foi corrigido guiado pela saída deles até zerar, sem mudar a API (a suíte caixa-preta passou, 51 de 51, nas duas cópias):

- **G4 e G6 (camadas).** Criada a raiz de composição `api/src/container.ts`. As rotas viraram funções que recebem os serviços prontos (`createApp(deps)`). O que as rotas faziam direto no banco foi para serviços e repositórios novos (`StatsService`, `HealthService`, `SuggestionService`, `HealthRepository`, contagens no `TicketRepository`). `HttpError` saiu de `http/` e virou `AppError` em `domain/errors.ts`. Os serviços deixaram de receber `Request`: recebem `CurrentUser` e um `UploadedFile` do domínio.
- **G5 e G12.** `api/src/config/env.ts` valida todas as variáveis com zod e mantém os padrões antigos. `web/src/config/env.ts` é o único leitor de `import.meta.env`. JWT, IA, anexos, CORS e porta passaram a vir da configuração.
- **G7.** A sugestão de resposta usava `openai` direto na rota; agora usa `suggestReply` de `integrations/ai-client.ts` (com o prompt que já existia lá).
- **G8.** O front tem os próprios tipos do contrato HTTP em `web/src/api/tickets.ts`.
- **G9.** `formatTicketRef` foi para `notification-service.ts`, desfazendo o ciclo com `ticket-service.ts`.
- **G10.** Removidos `utils/legacy-sla.ts`, `calculateSlaDeadline`, `formatCurrency`, exports e tipos sem uso, e as dependências `lodash` (API) e `axios` (front), que nunca eram importadas.
- **G11.** O worker usa o `TicketRepository` através do `TriageService`, em vez de abrir um `PrismaClient`.
- **G2.** Todo `any` virou tipo de verdade (`unknown` com checagem, tipos do domínio, `Prisma.TicketWhereInput`).

### O que mudou na documentação para agentes

- O `CLAUDE.md` antigo citava comando que não existe (`npm run migrate`) e pastas que não existem, e mandava usar `any`, dar `kill -9` em quem estivesse na porta e nunca mudar as portas fixas. Ele foi substituído por um ponteiro para o [AGENTS.md](AGENTS.md).
- O `AGENTS.md` é um índice com menos de 60 linhas: como subir, derrubar e rodar os gates, contas da seed, regras de camada e onde está o detalhe. Todo comando e caminho citado nele existe.
- O detalhe fica em `docs/` (progressive disclosure): [arquitetura](docs/arquitetura.md), [gates](docs/gates.md) e [ambiente](docs/ambiente.md).

## Registro de incidentes

Erros reais de agentes durante este trabalho e a mudança no harness que impede cada um de se repetir: [docs/incidentes.md](docs/incidentes.md).
