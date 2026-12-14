# Database Schema

PostgreSQL via Prisma. Full definition: `apps/api/prisma/schema.prisma`.

```mermaid
erDiagram
  User ||--o{ Session : has
  User ||--o{ UserToken : has
  User ||--o{ Membership : "claims"
  Tenant ||--o{ Membership : has
  Tenant ||--o{ Invitation : issues
  Tenant ||--o{ MealType : defines
  Tenant ||--o{ AccountingPeriod : has
  AccountingPeriod ||--o{ PeriodMember : includes
  Membership ||--o{ PeriodMember : "in month"
  AccountingPeriod ||--o{ MealEntry : records
  Membership ||--o{ MealEntry : eats
  MealType ||--o{ MealEntry : typed
  AccountingPeriod ||--o{ BazarEntry : records
  Membership ||--o{ BazarEntry : shops
  BazarEntry ||--o{ BazarItem : contains
  AccountingPeriod ||--o{ Transaction : ledger
  Membership ||--o{ Transaction : owns
  Transaction |o--o| Transaction : reverses
  AccountingPeriod ||--o{ Bill : has
  Bill ||--o{ BillPayment : paid
  AccountingPeriod ||--o{ ManagerNomination : nominates
  AccountingPeriod ||--o{ ManagerAssignment : history
  User ||--o{ Notification : receives
  Tenant ||--o{ AuditLog : traces
```

## Rules

- **Tenant isolation in the database:** child rows reference `(id, tenantId)` pairs, so a row of one mess cannot point at a member, period or bill of another.
- **No stored editable balances.** Balances are computed; only closing snapshots are stored (`PeriodMember.closingBalance`, `AccountingPeriod.snapshot`).
- **Money** is `Int` poisha (limit about ৳2.1 crore per row). **Meals** are `Int` hundredths.
- **Ledger rows are never updated or deleted.** Corrections are `REVERSAL` rows (`reversesId` is unique, so a row is reversed once).
- **Bazar and bills** are voided, not deleted.
- **Retries:** `idempotencyKey` is unique per tenant on transactions, bazar entries and bills.
- **One open manager assignment per period:** partial unique index in the migration.

Tables from the original specification that are folded in: roles/permissions (code, see PERMISSION_MATRIX.md), rooms/seats (`Membership.room`, weighted allocation), rent/utility/bua bills (`Bill.kind`), ledger entries and financial accounts (`Transaction.fund`), statements and balances (computed + snapshot), attachments and import jobs (not built yet, see PROGRESS.md).
