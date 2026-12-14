# Spreadsheet → Application Mapping

| Spreadsheet | Application | Data |
|---|---|---|
| Sheet tab per month (`December 2026`) | Accounting period (month selector) | `AccountingPeriod` |
| Member names (F2:F8) | Members | `Membership`, `PeriodMember` |
| `UNknown` row | Not needed — members are added when they join | — |
| Past Month (K) | Opening balance, carried automatically at month close | `PeriodMember.openingBalance` |
| Add amount 1..9 (L:T) | Deposits, unlimited, each with date/method/author; reversal instead of editing | `Transaction` |
| Negative add amount | Refund / withdrawal / adjustment with reason | `Transaction` |
| Bill list (A3:D22) | Rent, Utility, Bua and Other bills | `Bill`, `BillPayment` |
| Utility per person (K16) | Equal allocation (default) | calculation engine |
| Meal grid (A25:H57) | Monthly meal grid + daily mobile entry | `MealEntry` |
| Set Meal Count / sum checks | Server-side validation; checks are no longer manual | — |
| Bazar list (N:Q) | Bazar entries with multiple items | `BazarEntry`, `BazarItem` |
| Total, Available, Cost (G, H, I) | Member balance table and member page | computed, never stored editable |
| Totals block (F15:L17) | Dashboard KPI cards | `/dashboard` |
| "TRUE means everything is correct" | Month review: cash reconciliation before closing | `/periods/:id/review` |
| Copying the sheet for a new month | Close month → next month is created with balances | `/periods/:id/close` |
