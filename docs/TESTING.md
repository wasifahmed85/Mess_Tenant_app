# Testing

```powershell
pnpm test
```

```powershell
pnpm typecheck
```

## What is covered

**`packages/calculation-engine`** (11 tests)
- `golden.test.ts`: December data from the sheet with member names replaced by letters. Meal rate, shares, costs and balances must match the sheet's values.
- `rules.test.ts`: allocation methods, rounding that adds up exactly, zero meals, the 48-hour boundary.

**`apps/api/test/api.test.ts`** (16 tests)
Starts its own embedded PostgreSQL on port 54330, applies the migrations and drives the HTTP API: refresh token rotation, access to another mess, role limits, meal entry, idempotent deposits, own-pocket bazar credit, one-time reversal, the 48-hour edit window, custom allocation, manager handover, close and reopen without double carry-forward, export, removed member losing access, super admin and suspended mess.

The API tests cannot run as the `root` user on Linux (PostgreSQL refuses).

## Not covered

- No web component tests and no Playwright tests.
- No load tests or security scan.
- Socket.IO live updates and rate limits are not tested automatically (rate limits are off in tests).

## Manual check before a release

1. Sign in as manager, save a meal, add a bazar, add a deposit; the dashboard changes.
2. Sign in as a member; another member's bazar has no edit button and manager actions are absent.
3. Nominate and accept a manager, close the month, compare each closing balance with the next month's opening balance.
4. Switch language and theme; open on a phone-width screen.
