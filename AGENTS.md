# AGENTS.md — Balcão

Central de chamados: API Express + Prisma + Postgres (`api/`), worker de triagem com IA
(`api/src/jobs/triage-worker.ts`, IA fake por padrão), front React + Vite (`web/`).
Este arquivo é o índice; o detalhe está em `docs/`.

## Ambiente (cada clone/worktree é uma cópia isolada)

- Subir tudo: `npm run up` (deps, Postgres próprio, migrations, seed, API, worker e front).
  Pode rodar de novo sem derrubar. A saída informa API, front, banco e pasta de anexos.
- Ver o que está no ar: `npm run status`
- Derrubar esta cópia: `npm run down` (`npm run down -- --purge` apaga banco e anexos)
- Logs: `.balcao/logs/`. Portas e banco: nunca fixe; use os da saída do `up`.
- Detalhes e problemas comuns: `docs/ambiente.md`

## Provar que não quebrou nada

- Gates (G1 a G12, ~5 s): `npm run gates` — última parte da saída = uma linha por violação.
- Só algumas regras: `npm run gates -- --only G1,G2`
- Contrato da API: `cd blackbox && npm ci && API_URL=<API> npm test`
  (`<API>` = linha "API:" da saída de `npm run up`). Rotas, corpos, status e códigos não mudam.
- Mexeu em config de gate (`eslint.config.mjs`, `.dependency-cruiser.cjs`, `*/knip.json`,
  `scripts/gates*`)? Rode o kit: `bash kit-gates/verificar.sh . "npm run gates"`
- O hook `.githooks/pre-commit` roda os gates e bloqueia commit com violação.
- Corrija a causa. Proibido `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`,
  `any` e excluir arquivo das ferramentas.

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Regras de camada (detalhe e exemplos: `docs/arquitetura.md`)

- `api/src/http/`: só Express + serviços. Nada de `@prisma/client` nem `repositories/` (G4).
- `api/src/services/`: regra de negócio. Nada de express, multer ou `http/`, nem `import type` (G6).
  Erro de negócio: `AppError` de `api/src/domain/errors.ts`.
- `@prisma/client` só em `api/src/repositories/` (G11); `openai` só em `api/src/integrations/` (G7).
- `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` (G5).
- Endereço fixo (`localhost`, portas, `/tmp/`) só como padrão em `config/` (G12).
- `web/` não importa nada de `api/` (G8). Sem import circular (G9); tipos compartilhados da
  camada HTTP ficam em `api/src/http/types.ts`, nunca importe `app.ts` numa rota.
- Sem código morto: arquivo, export ou dependência sem uso falha (G10).
- Serviços e rotas são montados em `api/src/container.ts`; testes unitários ficam ao lado do
  código (`api/src/**/*.test.ts`) e não usam banco.

## Onde está o detalhe

- `docs/gates.md` — cada regra, ferramenta, regras próprias e como testá-las
- `docs/arquitetura.md` — camadas, convenções, onde pôr código novo
- `docs/ambiente.md` — como o `up`/`down` isola cada cópia
- `docs/incidentes.md` — erros de agentes e o que mudou no harness por causa deles
