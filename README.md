# MessMate

Multi-tenant mess and bachelor house management for Bangladesh: meals, bazar, deposits, rent and utility bills, monthly closing and manager handover. The calculations follow an existing Google Sheet (see [docs/CALCULATION_RULES.md](docs/CALCULATION_RULES.md)).

**Status:** the web app and API work. The mobile app and several items from the specification are not built yet; [docs/PROGRESS.md](docs/PROGRESS.md) lists them.

## Requirements

- Node 22.13 or newer
- pnpm 11

No local PostgreSQL is needed for development: `pnpm db:dev` runs an embedded one on port 54329.

## Run it locally

```powershell
pnpm install
```

```powershell
Copy-Item apps/api/.env.example apps/api/.env
```

Fill in `JWT_SECRET` (32+ characters), and `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` (12+ characters).

Start the database and leave it running in its own terminal:

```powershell
pnpm db:dev
```

Then, in another terminal:

```powershell
pnpm --filter @messmate/api db:generate
```

```powershell
pnpm db:migrate
```

```powershell
pnpm seed:admin
```

```powershell
pnpm seed:demo
```

Creates a verified manager login from `MANAGER_EMAIL` / `MANAGER_PASSWORD` in `apps/api/.env`, plus a demo mess if that user does not already own one.

```powershell
pnpm dev
```

- Web: http://localhost:5173
- API: http://localhost:4000 (Swagger UI at `/api/docs`, not in production)

Email is not set up. In development, verification and password reset links are printed in the API log.

## Import an existing sheet

Download the Google Sheet as `.xlsx`, register an account in the app, then:

```powershell
pnpm import:sheet -- C:\path\to\sheet.xlsx you@example.com "My Mess" YOUR_NAME_IN_SHEET
```

It creates a new mess and compares the calculated values with the sheet's cells. It only understands the layout described in the calculation rules. Keep the file out of the repository (`*.xlsx` is ignored).

## Roles

| Role            | Can                                                                              |
| --------------- | -------------------------------------------------------------------------------- |
| Super admin     | open and change every mess; suspend messes; manage accounts. Changes are audited |
| House owner     | settings, members, appoint the manager                                           |
| Monthly manager | meals, money, bills, close the month                                             |
| Member          | read, and add or edit their own bazar (edit window: 48 hours)                    |

Full table: [docs/PERMISSION_MATRIX.md](docs/PERMISSION_MATRIX.md).

## Repository

```
apps/api                    Express 5, Prisma, PostgreSQL, Socket.IO
apps/web                    React, Vite, Tailwind
packages/calculation-engine money and meal arithmetic (pure TypeScript)
packages/validation         zod schemas shared by API and web
packages/api-client         typed fetch client
infrastructure/docker       Dockerfiles and compose file
docs                        specification and design documents
```

## Checks

```powershell
pnpm typecheck
```

```powershell
pnpm test
```

```powershell
pnpm build
```

## Documents

[Specification](docs/PROJECT_SPEC.md) · [Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE_SCHEMA.md) · [Calculations](docs/CALCULATION_RULES.md) · [Sheet feature mapping](docs/FEATURE_MAPPING.md) · [Permissions](docs/PERMISSION_MATRIX.md) · [API](docs/API_DOCUMENTATION.md) · [Design system](docs/DESIGN_SYSTEM.md) · [Testing](docs/TESTING.md) · [Deployment](docs/DEPLOYMENT.md) · [Plan](docs/IMPLEMENTATION_PLAN.md) · [Progress](docs/PROGRESS.md)
