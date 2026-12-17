# Brain

A Claude connector for an Obsidian vault kept in GitHub. Add
`https://brain.tombre.fr/api/mcp` as a custom connector in Claude, sign in with
GitHub, and Claude can capture ideas into the vault's inbox, search and read
notes, and file GitHub issues — by text or by voice.

## Develop

Needs Node 26, pnpm (the version in `package.json`), a Postgres (Docker, or
any local Postgres 18 on `POSTGRES_PORT`) and the
[Infisical CLI](https://infisical.com/docs/cli/overview), logged in once
(`infisical login --domain <instance>`; `.infisical.yaml` names the instance,
project and folder).

```sh
pnpm install
pnpm env:pull            # the root .env from Infisical's local environment
pnpm db:up && pnpm db:deploy
pnpm dev                 # or, without a .env: infisical run -- pnpm dev
```

The configuration lives in Infisical, never in the repo: the API's Zod schema
(`services/api/src/config/app-config.ts`) lists the variables. The app is on
the `CLIENT_PORT` (4691 unless set). `pnpm check` runs lint, typecheck and
tests.

| | |
| --- | --- |
| API | NestJS 12, Prisma 7, better-auth (GitHub, OAuth 2.1 provider for MCP), MCP TypeScript SDK 2, Zod 4 |
| Client | Vue 3.5, PrimeVue 4, Tailwind 4, vue-i18n |
| Tests | Vitest 5, Playwright |
| Deploy | Docker images on GHCR, Dokploy |

See [`CLAUDE.md`](CLAUDE.md) for how it fits together and how it is deployed.
