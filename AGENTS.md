# AGENTS.md — Balcão

Central de chamados: API Express + Prisma + Postgres (`api/`), worker de triagem (`api/src/jobs/triage-worker.ts`,
IA fake por padrão) e front React + Vite (`web/`). Este arquivo é o índice; o detalhe está em `docs/`.

## Ambiente (cada clone/worktree é uma cópia isolada)

- Subir tudo: `npm run up` (deps, Postgres próprio, migrations, seed, API, worker e front).
  Rodar de novo sem derrubar reinicia API, worker e front. A saída traz API, front, banco e anexos.
- Ver endereços e o que está no ar, sem reiniciar nada: `npm run status`
- Derrubar esta cópia: `npm run down` (`npm run down -- --purge` apaga banco e anexos)
- Logs: `.balcao/logs/`. Portas e banco: nunca fixe; use os da saída do `up`. Ao terminar: `npm run down`.
- Detalhes e problemas comuns: `docs/ambiente.md`

## Provar que não quebrou nada

- Gates (G1 a G12, ~5 s): `npm run gates` — última parte da saída = uma linha por violação.
  Só algumas regras: `npm run gates -- --only G1,G2`. Só testes unitários: `npm --prefix api test`
- Contrato da API (obrigatório se mudou código de produção em `api/`, não só `*.test.ts`):
  `npm run contract` — roda `blackbox/`
  contra a API desta cópia. Não rode `blackbox/` sem `API_URL`: o padrão `localhost:4000` pode ser
  outra cópia. Rotas, corpos, status e códigos de erro não mudam.
- Mexeu em config de gate (`eslint.config.mjs`, `.dependency-cruiser.cjs`, `*/knip.json`,
  `scripts/gates*`)? Rode o kit: `bash kit-gates/verificar.sh . "npm run gates"`
- O hook `.githooks/pre-commit` roda os gates e bloqueia commit com violação. Commit:
  `tipo: descrição` (`feat`, `fix`, `test`, `docs`, `harness`, `refactor`), sem linha Co-Authored-By.
- Corrija a causa. Proibido `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`,
  `any` e excluir arquivo das ferramentas.

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Regras de camada (detalhe e exemplos: `docs/arquitetura.md`)

- `api/src/http/`: só Express + serviços. Nada de `@prisma/client` nem `api/src/repositories/` (G4).
- `api/src/services/`: regra de negócio. Nada de express, multer ou `api/src/http/`, nem via `import type`
  (G6); dos repositórios, prefira `import type` das interfaces.
  Erro de negócio: `AppError` de `api/src/domain/errors.ts`.
- `@prisma/client` só em `api/src/repositories/` (G11); `openai` só em `api/src/integrations/` (G7).
- `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/` (G5).
- Endereço fixo (`localhost`, portas, `/tmp/`) só como padrão em `api/src/config/` e `web/src/config/` (G12).
- `web/` não importa nada de `api/` (G8). Sem import circular (G9); tipos compartilhados da
  camada HTTP ficam em `api/src/http/types.ts`, nunca importe `api/src/http/app.ts` numa rota.
- Sem código morto: arquivo, export ou dependência sem uso falha (G10).
- Serviços e rotas são montados em `api/src/container.ts`; testes unitários ficam ao lado do
  código (`api/src/**/*.test.ts`) e não usam banco.

## Onde está o detalhe

- `docs/gates.md` — cada regra, ferramenta, regras próprias e como testá-las
- `docs/arquitetura.md` — camadas, convenções, onde pôr código novo
- `docs/ambiente.md` — como o `up`/`down` isola cada cópia
- `docs/incidentes.md` — erros de agentes e o que mudou no harness por causa deles
