# Arquitetura e regras de camada

Detalhe das regras que o `AGENTS.md` resume. Todas são verificadas por `npm run gates`.

## API (`api/src/`)

```
main.ts ──► container.ts ──► services/ ──► repositories/ ──► @prisma/client
   │             │               │  ▲
   │             └─► integrations/ (IA: fake ou openai)
   └─► http/ (Express) ──► services/   (recebe os serviços prontos)
jobs/triage-worker.ts ──► services/triage-service ──► repositories/
config/env.ts: único leitor de process.env      domain/: tipos e AppError
```

| Pasta | Pode importar | Não pode importar |
|---|---|---|
| `http/` | `services/` (tipos), `domain/`, express, multer, jsonwebtoken | `repositories/`, `@prisma/client` (G4), `process.env` (G5) |
| `services/` | `domain/`, `repositories/` (de preferência `import type`), outros serviços | express, multer, `http/` — nem `import type` (G6); `@prisma/client` (G11) |
| `repositories/` | `@prisma/client`, `domain/`, `config/` | — |
| `integrations/` | `openai` (só aqui, G7), `config/`, `domain/` | — |
| `config/` | `process.env` (só aqui, G5) | — |
| `jobs/`, `main.ts`, `container.ts` | tudo acima, para montar as peças | `@prisma/client` direto (G11) |

Convenções que evitam violações comuns:

- **Composição em um lugar só.** `api/src/container.ts` instancia repositórios e serviços; `http/app.ts`
  recebe tudo pronto em `createApp(deps)`. Rota nova = função `xxxRoutes(servico, auth)` em
  `http/routes/` registrada em `http/app.ts`; a regra de negócio vai num serviço.
- **Tipos compartilhados da camada HTTP ficam em `http/types.ts`.** Rota que importa `app.ts` cria
  ciclo `app.ts → routes/x.ts → app.ts` (G9). Ver incidente 2 em `docs/incidentes.md`.
- **Erros de negócio:** `throw new AppError(status, codigo, mensagem)` (`domain/errors.ts`). O
  `errorHandler` de `http/errors.ts` devolve `{"error": codigo, "message": mensagem}`.
- **Usuário logado:** `currentUser(req)` (`http/middlewares/auth.ts`). Serviços recebem `CurrentUser`,
  nunca `Request`.
- **Arquivo enviado:** a rota passa `req.file` como `UploadedFile` (`domain/ticket.ts`) para o serviço.
- **Configuração:** variável nova entra no schema de `config/env.ts` (com padrão que preserve o
  comportamento) e é lida como `env.NOME`. Endereços e caminhos fixos só como padrão em `config/` (G12).
- **Testes unitários** ficam ao lado do código (`api/src/**/*.test.ts`), rodam sem banco e usam
  repositórios falsos que implementam as interfaces de `repositories/`.

## Front (`web/src/`)

- `import.meta.env` só em `web/src/config/env.ts` (G5); o resto importa `API_URL` de lá.
- Nada de `api/` (nem `import type`, G8): os tipos do contrato HTTP ficam em `web/src/api/tickets.ts`.
- Erro em `catch`: `errorMessage(err)` de `web/src/utils/errors.ts`, sem `any`.

## O contrato

A API HTTP (rotas, corpos, status, códigos de erro) não muda. A suíte `blackbox/` é o contrato:
`npm run contract` roda a suíte contra a API desta cópia (o `API_URL` vem de `.balcao/state.json`).
Sem `API_URL`, a suíte usa `localhost:4000`, que pode ser a API de outra cópia.
