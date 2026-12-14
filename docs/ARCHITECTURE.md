# Architecture

```mermaid
flowchart LR
  W[Web: React + Vite] -->|REST /api/v1| A[API: Express 5]
  W <-->|Socket.IO| A
  A --> P[(PostgreSQL)]
  A --> E[calculation-engine]
  W --> V[validation + api-client]
  A --> V
```

A pnpm + Turborepo monorepo. Workspace packages ship TypeScript source; the API build bundles them (`apps/api/tsup.config.ts`).

## API

- `lib/route.ts` registers each endpoint once, for Express and for the OpenAPI document. It applies the access level (`public`, `user`, `tenant`, `superadmin`) and parses the body with zod.
- `lib/context.ts` resolves the caller's place in a mess. Outsiders get 404, so ids cannot be probed.
- `modules/*` hold the endpoints; `services/statement.ts` turns stored rows into engine input.

## Money and correctness

- Integer poisha and hundredth meals; exact fractions inside the engine.
- Balances are never stored as editable fields. An open month is computed on request; closing stores a snapshot.
- Writes that change accounts run in a transaction holding a per-mess advisory lock (`pg_advisory_xact_lock`), so two managers or a double click cannot interleave.
- Ledger entries are corrected by reversal; bazar and bills are voided.
- Creation requests carry an `idempotencyKey`.

## Tenant isolation

Every tenant route checks membership. Child tables use composite `(id, tenantId)` foreign keys, so the database rejects cross-mess references. A super admin passes the check for any mess and the audit log marks those actions (`viaSuperAdmin`).

## Authentication

- Passwords: argon2.
- Access token: JWT, 15 minutes, held in memory.
- Refresh token: rotated on every use, stored hashed; browsers get an `HttpOnly`, `SameSite=Strict` cookie (`Secure` in production). The refresh call also requires the `X-Requested-With: messmate` header.
- A future native app keeps its refresh token in SecureStore.

## Time

Accounting dates use `Asia/Dhaka`. The 48-hour bazar window counts from the server's creation timestamp.

## Scaling notes

One API instance today. More than one needs a Socket.IO adapter and a shared rate-limit store (both usually Redis).
