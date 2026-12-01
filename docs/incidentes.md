# Registro de incidentes

Cada erro de agente vira uma mudança no harness (gate, hook, script ou documento) para não se
repetir. Os incidentes 1 a 3 foram cometidos pelo agente (Claude Code) que instalou este harness; o 4 veio
dos agentes que construíram o Balcão antes; o 5 apareceu numa sessão nova do Claude Code, aberta
depois da troca do CLAUDE.md para testar se o AGENTS.md bastava. Confira cada mudança com `git show --stat <hash>`.

## 1. Gate de dependência desligado em silêncio por `exclude: node_modules`

- **O que aconteceu.** Ao escrever `.dependency-cruiser.cjs`, o agente colocou `node_modules` em
  `options.exclude`, achando que só evitava analisar terceiros. O efeito foi apagar do grafo todas as
  dependências externas: `import type { Request } from 'express'` em `services/`, `openai` numa rota
  e `@prisma/client` no worker deixaram de aparecer. G6, G7 e G11 passavam com o código violando as
  três regras, sem nenhum aviso. O erro só apareceu ao comparar a saída com as violações conhecidas.
- **Mudança no harness.** `exclude` passou a cobrir só `dist/` (as dependências continuam com
  `doNotFollow`); comentário no arquivo explicando por quê; regras casam também o especificador cru
  (pacote não instalado). `docs/gates.md` registra a armadilha e o `AGENTS.md` manda rodar o
  `kit-gates/` sempre que uma configuração de gate mudar.
- **Commit:** `f774d4c`

## 2. Import circular criado na refatoração das rotas

- **O que aconteceu.** Ao transformar as rotas em funções que recebem os serviços, o agente declarou
  o tipo `AppDeps` em `http/app.ts` e fez `http/routes/tickets.ts` importar esse tipo de `../app`.
  Como `app.ts` importa as rotas, surgiu o ciclo `app.ts → routes/tickets.ts → app.ts` (só de tipo,
  mas real). O G9 barrou.
- **Mudança no harness.** Tipos compartilhados da camada HTTP foram para `api/src/http/types.ts`, e a
  convenção entrou no `AGENTS.md` ("nunca importe `app.ts` numa rota") e em `docs/arquitetura.md`,
  para que o próximo agente acerte de primeira em vez de descobrir pelo gate.
- **Commit:** `b9e69d2`

## 3. Scripts quebrariam em pasta com espaço no caminho

- **O que aconteceu.** O agente escreveu `scripts/balcao.mjs`, `scripts/gates.mjs` e
  `scripts/gates/source-rules.mjs` achando a raiz do repositório com
  `new URL(import.meta.url).pathname`. Essa forma devolve o caminho com `%20` no lugar de espaço:
  num clone em `~/Meus Projetos/balcao`, a subida e os gates procurariam pastas que não existem.
- **Mudança no harness.** Os três scripts passaram a usar `fileURLToPath(import.meta.url)`, e a subida
  foi testada num clone limpo em uma pasta com espaço (`clone limpo/`), de onde também saem os
  caminhos citados pelo `npm run up`.
- **Commit:** `0bb7b35`

## 4. (herdado) CLAUDE.md antigo mandava o agente errar

- **O que aconteceu.** O `CLAUDE.md` deixado pelos agentes anteriores citava `npm run migrate` (não
  existe), pastas que não existem (`api/src/controllers/`, `api/tests/`, `web/src/store/`), mandava
  usar `any` quando o TypeScript reclamasse, `kill -9` em quem estivesse na porta, nunca mudar as
  portas 4000/5173/5432 e nunca rodar a seed duas vezes. Cada agente que o lia aprendia a fazer
  exatamente o que impede duas cópias de rodarem juntas.
- **Mudança no harness.** `CLAUDE.md` virou um ponteiro para o `AGENTS.md` (índice com menos de 60 linhas em que
  todo comando e caminho existe), com o detalhe em `docs/`. Portas fixas e `kill -9` deram lugar a
  `npm run up`/`npm run down`; `any` é barrado pelo G2; a seed ficou idempotente.
- **Commit:** `b9e69d2`

## 5. Sessão nova se perdeu no comando do contrato (e podia testar a cópia errada)

- **O que aconteceu.** Uma sessão nova do Claude Code (`claude -p`, sem nenhum contexto além do
  CLAUDE.md → AGENTS.md) recebeu uma tarefa pequena: testes para dois serviços e provar que nada
  quebrou. Ela fez a tarefa, mas o comando do contrato (`cd blackbox && npm ci && API_URL=<API> npm
  test`, com placeholder) falhou em quatro formas diferentes antes de ela achar uma que rodasse
  (`export API_URL=... && npm --prefix blackbox test`). A sessão também notou que, sem `API_URL`, a
  suíte usa `http://localhost:4000`: numa máquina com duas cópias, o agente que esquece a variável
  testa a API de outra cópia e vê tudo passar. Por último, ela não sabia como achar a URL da API sem
  rodar o `up` de novo (que reinicia tudo).
- **Mudança no harness.** Novo comando `npm run contract` (`scripts/balcao.mjs`): confere que a API
  desta cópia responde, instala `blackbox/` e roda a suíte com o `API_URL` tirado de
  `.balcao/state.json`, sem placeholder. O `AGENTS.md` agora manda usar esse comando, avisa do padrão
  `localhost:4000`, diz quando o contrato é obrigatório, como rodar só os testes unitários e que
  `npm run status` mostra os endereços sem reiniciar. A saída do `npm run up` sugere os dois comandos.
- **Commit:** `115ce7e`
