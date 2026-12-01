# Registro de incidentes

Cada erro de agente vira uma mudança no harness (gate, hook, script ou documento) para não se
repetir. Os três primeiros foram cometidos pelo agente (Claude Code) que instalou este harness; o
quarto veio dos agentes que construíram o Balcão antes. Confira cada mudança com `git show --stat <hash>`.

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
