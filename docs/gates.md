# Gates

`npm run gates` roda todas as verificações em paralelo, **sem parar na primeira falha**, e termina com
uma linha por violação: `<ID> <arquivo>[:linha] — <detalhe>` (dependência sem uso traz o nome:
`G10 api/package.json:22 left-pad — dependência sem uso: left-pad`). Sai com 1 se qualquer regra falhar.
Orquestrador: `scripts/gates.mjs`. Se uma ferramenta quebrar sem gerar violação legível, a quebra vira
violação do gate (nunca passa em silêncio).

Só algumas regras: `npm run gates -- --only G1,G2`.

| ID | Regra | Ferramenta / configuração |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/` | `tsc --noEmit` com `api/tsconfig.json` e `web/tsconfig.json` |
| G2 | Lint sem erro e sem warning (variável/import sem uso, `any` explícito, inclusive `as any`) | ESLint 10 + typescript-eslint, `eslint.config.mjs`, `--max-warnings 0`, diretivas de supressão sem uso viram erro |
| G3 | Testes unitários da API passam | Vitest (`api/vitest.config.mts`, `api/src/**/*.test.ts`), saída JSON |
| G4 | `api/src/http/` não importa `@prisma/client` nem `api/src/repositories/` | dependency-cruiser, `.dependency-cruiser.cjs` |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` | `scripts/gates/source-rules.mjs` (AST do TypeScript) |
| G6 | `api/src/services/` não importa express, multer nem `api/src/http/` (nem `import type`) | dependency-cruiser |
| G7 | `openai` só em `api/src/integrations/` | dependency-cruiser |
| G8 | `web/` não importa `api/` (nem `import type`) | dependency-cruiser |
| G9 | Sem import circular em `api/src/` e `web/src/` (inclusive ciclo só de tipos) | dependency-cruiser |
| G10 | Sem arquivo, export (inclusive tipo) ou dependência sem uso em `api/` e `web/` | Knip (`api/knip.json`, `web/knip.json`) |
| G11 | **Regra própria.** `@prisma/client` só em `api/src/repositories/` | dependency-cruiser |
| G12 | **Regra própria.** Sem endereço fixo (`localhost`, `127.0.0.1`, `0.0.0.0`, `/tmp/`) em `api/src/` e `web/src/` fora de `config/` | `scripts/gates/source-rules.mjs` (AST) |

## Detalhes que importam

- **Imports só de tipo (G6, G8).** O TypeScript apaga `import type` na compilação, e o
  dependency-cruiser, por padrão, analisa o código já sem eles. `tsPreCompilationDeps: true` em
  `.dependency-cruiser.cjs` faz ele ver esses imports. Sem essa opção, `import type { Request } from
  'express'` num serviço passaria.
- **Pacotes de `node_modules`.** As regras casam o caminho resolvido (`api/node_modules/express/...`) e o
  nome cru (pacote não instalado). Não coloque `node_modules` em `options.exclude`: isso apaga as
  dependências externas do grafo e desliga G6, G7 e G11 sem aviso (incidente 1).
- **G5 por AST, não por regex.** Pega `process.env.X`, `process['env']`, `const { env } = process`,
  `import { env } from 'node:process'`, `globalThis.process.env`, `import.meta.env`,
  `import.meta['env']` e `const { env } = import.meta`.
- **Sem supressões.** Não há `eslint-disable`/`@ts-ignore`/`@ts-expect-error`/`@ts-nocheck` em
  `api/src` e `web/src`, e nenhum arquivo dessas pastas está fora das ferramentas. Exceções que
  definem a regra: `api/src/config/` e `web/src/config/` em G5 e G12; `api/src/integrations/` em G7;
  `api/src/repositories/` em G11. `argsIgnorePattern: '^_'` (G2) só vale para parâmetros (ex.: o
  `_next` obrigatório do error handler do Express).

## Regras próprias

### G11 — `@prisma/client` só em `api/src/repositories/`

**Motivação.** O worker de triagem abria o próprio `new PrismaClient()` com `process.env.DATABASE_URL`,
fora dos repositórios: segunda conexão, segunda configuração, e um caminho para o banco que nenhuma
regra de camada via (G4 só olha `http/`). Serviços também usavam tipos do Prisma. Hoje todo acesso ao
banco passa pelos repositórios (`api/src/repositories/prisma.ts` é a única conexão) e o resto do
código usa os tipos de `api/src/domain/`.

**Exemplos de violação:** `kit-gates/violacoes/G11-a-worker-abre-prisma/` (job com `PrismaClient`) e
`kit-gates/violacoes/G11-b-servico-usa-tipo-prisma/` (serviço com `import type { User } from '@prisma/client'`).

### G12 — sem endereço fixo fora de `config/`

**Motivação.** O Balcão achava que era a única cópia no mundo: CORS fixo em `http://localhost:5173`,
URL da API fixa em `http://localhost:4000` em três lugares do front e anexos em `/tmp/balcao/uploads`,
compartilhados por todas as cópias. Com duas worktrees, o front da segunda falava com a API da
primeira e os anexos se misturavam. Endereço agora só como padrão em `config/`, e o `npm run up` grava
os valores de cada cópia.

**Exemplos de violação:** `kit-gates/violacoes/G12-a-url-fixa-no-front/` (URL da API no front) e
`kit-gates/violacoes/G12-b-pasta-tmp-fixa-na-api/` (pasta `/tmp/` num serviço).

### Como aplicar os exemplos

Os exemplos estão no formato do `kit-gates/`, então o próprio kit planta, roda os gates, confere a
linha e desfaz (precisa de `git status` limpo):

```bash
bash kit-gates/verificar.sh . "npm run gates" G11
bash kit-gates/verificar.sh . "npm run gates" G12
```

Para ver a falha na mão: copie o `.modelo` para o caminho dele sem a extensão, rode `npm run gates`
e apague o arquivo. Ex.:
`cp kit-gates/violacoes/G12-b-pasta-tmp-fixa-na-api/arquivos/api/src/services/pasta-temporaria.ts.modelo api/src/services/pasta-temporaria.ts`.

## Testando os gates

Depois de mexer em qualquer configuração de gate, rode o kit inteiro: uma opção errada pode desligar
uma regra e os gates continuam passando.

```bash
bash kit-gates/verificar.sh . "npm run gates"        # todas (G1 a G12)
bash kit-gates/verificar.sh . "npm run gates" G6     # só uma regra
```

## Hook de pre-commit

`.githooks/pre-commit` roda `node scripts/gates.mjs` (G1 tipos com tsc, G2 lint com ESLint e as demais
regras; leva poucos segundos) e bloqueia o commit se algo falhar. O `npm run up` ativa o hook com
`git config core.hooksPath .githooks`, o que vale para todas as worktrees do repositório.
