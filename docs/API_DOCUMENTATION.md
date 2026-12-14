# API

Base path `/api/v1`. The exact request schemas are in the OpenAPI 3.1 document at `/api/openapi.json` (Swagger UI at `/api/docs` outside production).

## Conventions

- Success: `{ "data": ... }`. Failure: `{ "error": { "code", "message", "details?" } }`.
- Signed-in calls send `Authorization: Bearer <access token>`.
- Money is integer poisha, meals are integer hundredths.
- A mess you do not belong to answers 404.
- Rate limits per minute: 15 on sign-in, registration, password and invitation endpoints; 600 overall.

Below, `T` = `/tenants/{tenantId}` and `P` = `T/periods/{periodId}`.

## Accounts (no token needed for `/auth/*`)

| Method and path | Purpose |
|---|---|
| `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | session |
| `POST /auth/forgot-password`, `/auth/reset-password`, `/auth/verify-email` | recovery and verification |
| `GET`, `PATCH /users/me` | profile, password, workspaces |
| `GET /users/me/sessions`, `DELETE /users/me/sessions/{sessionId}` | devices |

## Mess and members

| Method and path | Purpose |
|---|---|
| `POST /tenants` | create a mess |
| `POST /invitations/accept` | join with code or invitation |
| `GET`, `PATCH T` | workspace and settings |
| `POST T/members`, `PATCH T/members/{membershipId}` | add, edit, deactivate, opening balance |
| `GET T/members/{membershipId}/history` | closed months |
| `POST T/leave`, `T/invitations`, `T/transfer-ownership`, `T/manager` | leave, invite, ownership, appoint manager |
| `POST T/meal-types`, `PATCH T/meal-types/{typeId}` | meal types |

## Daily records

| Method and path | Purpose |
|---|---|
| `GET P/meals`, `PUT T/meals` | meal grid |
| `GET P/bazar`, `POST T/bazar`, `PUT T/bazar/{entryId}`, `POST T/bazar/{entryId}/void` | bazar |
| `GET P/transactions`, `POST T/transactions`, `POST T/transactions/{transactionId}/reverse` | ledger |
| `GET P/bills`, `POST T/bills`, `PATCH T/bills/{billId}`, `POST T/bills/{billId}/void` | bills |
| `POST T/bills/{billId}/payments`, `DELETE T/bills/{billId}/payments/{paymentId}` | bill payments |

## Month

| Method and path | Purpose |
|---|---|
| `GET P/statement`, `/dashboard`, `/review` | calculated figures and pre-close checks |
| `GET P/export?format=csv` or `xlsx` | statement file |
| `POST P/close`, `P/reopen` | close, reopen (reason required) |
| `POST T/nominations`, `T/nominations/{nominationId}/respond` | next manager |
| `GET T/activity`, `T/notifications`, `POST T/notifications/read` | audit log, notifications |

## Super admin

| Method and path | Purpose |
|---|---|
| `GET /admin/overview`, `/admin/tenants`, `/admin/users`, `/admin/activity` | platform views |
| `PATCH /admin/tenants/{id}` | suspend or restore |
| `PATCH /admin/users/{id}` | disable, grant or remove super admin |

A super admin also uses every `T` endpoint on any mess.

## Live updates

Socket.IO on the same origin; clients join their mess's room and refetch when told something changed.
