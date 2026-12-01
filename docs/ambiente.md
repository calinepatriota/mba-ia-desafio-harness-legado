# Ambiente por cópia

Implementação: `scripts/balcao.mjs` (só Node, Git e Docker). `npm run up` / `npm run down` /
`npm run status` na raiz da cópia (clone ou worktree).

## O que o `npm run up` faz

1. Confere Node 22+, Docker e `docker compose`.
2. Ativa o hook (`git config core.hooksPath .githooks`).
3. `npm ci` na raiz, em `api/` e em `web/` — só se o `package-lock.json` mudou desde a última vez
   (marca em `node_modules/.balcao-lock-sha1`). `npm ci` respeita o lockfile como está.
4. Para os processos que esta cópia tinha subido (subida repetida = reinício limpo).
5. Escolhe portas livres para banco (15432–15931), API (4000–4499) e front (5200–5699), começando num
   ponto derivado do caminho da cópia e pulando portas ocupadas ou reservadas por outras worktrees.
   As portas ficam em `.balcao/state.json` e são reaproveitadas enquanto estiverem livres.
6. Grava os valores da cópia em `api/.env` (criado a partir de `api/.env.example`, preservando o que
   você mudou, como `AI_MODE`) e em `web/.env.local` (`VITE_API_URL`, `WEB_PORT`).
7. Sobe um Postgres só desta cópia: projeto compose `balcao-<cópia>`, porta própria, banco
   `balcao_<cópia>`, volume próprio.
8. `prisma generate`, `prisma migrate deploy` e a seed (idempotente: upsert das contas, chamados de
   exemplo só se faltarem).
9. Sobe API (`tsx watch`, recarrega sozinha), worker e front (Vite) em segundo plano, cada um no seu
   grupo de processos, com log em `.balcao/logs/`, e espera cada um responder.
10. Imprime API, front, banco, pasta de anexos (`.balcao/uploads`), pid do worker e logs.

## Isolamento entre cópias

| Recurso | Como é isolado |
|---|---|
| Portas | escolhidas livres por cópia; outras worktrees são consultadas |
| Banco | um container Postgres por cópia (`balcao-<cópia>`), banco `balcao_<cópia>` |
| Anexos | `<cópia>/.balcao/uploads` (`UPLOAD_DIR`) |
| Worker | um processo por cópia, ligado ao banco da cópia |
| Front ↔ API | `VITE_API_URL` da cópia; CORS da API aceita só o front da cópia |

## `npm run status` e `npm run contract`

- `status` mostra endereços e o que está no ar sem reiniciar nada (o `up` reinicia os processos).
- `contract` confere que a API desta cópia responde, instala `blackbox/` (`npm ci`, só se o lockfile
  mudou) e roda a suíte com o `API_URL` desta cópia. O aviso de vulnerabilidade do `npm ci` em
  `blackbox/` vem das dependências do repositório base e não afeta a suíte.

## `npm run down`

Para API, worker e front desta cópia (por grupo de processo, conferindo que o pid é desta cópia) e
derruba o container dela. Dados ficam no volume; `npm run down -- --purge` apaga banco e anexos.
Outras cópias não são tocadas.

## Problemas comuns

- **Algo não subiu:** a saída mostra o fim do log; o completo está em `.balcao/logs/<api|worker|web>.log`.
- **Docker parado:** inicie o Docker e rode `npm run up` de novo.
- **Testes de integração** (`cd api && npm run test:integration`) usam `DATABASE_URL_TEST`, gravado pelo
  `up` apontando para `balcao_<cópia>_test` no Postgres da cópia. Crie esse banco antes:
  `docker compose -p <projeto> exec db createdb -U balcao <banco>_test` (nomes na saída do `up`) e
  `cd api && DATABASE_URL=<url do _test> npx prisma migrate deploy`.
- **IA real:** `AI_MODE=openai` e `OPENAI_API_KEY` em `api/.env`; o `up` preserva esses valores.
