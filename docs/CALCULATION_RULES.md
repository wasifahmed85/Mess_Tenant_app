# Calculation Rules

Source of truth: Google Sheet "December Meal Managment Sheet", sheet `December 2026` (one sheet only, range A1:U59).
Implementation: `packages/calculation-engine`. Golden test: `packages/calculation-engine/test/golden.test.ts`.

## 1. Spreadsheet layout

| Area | Cells | Meaning |
|---|---|---|
| Shared bill list | A3:D22 | date, amount, who paid (label), details (Current, Gas, Room vara, Wifi bill, ...) |
| Member summary | F2:T9 | per member: total money in, available, cost, check, past-month balance, up to 9 deposits |
| Totals | F15:L17 | money received, bazar, shared bills, meals, meal rate, per-person share, cash available, checks |
| Meal grid | A25:I57 | one number per member per day (0, 0.5, 1, 1.5) |
| Bazar list | N26:Q41 (sum range O27:O100) | date, cost, who shopped, description |

## 2. Formulas

| Cell | Formula | Rule |
|---|---|---|
| B57..I57 | `SUM(B26:B56)` | member meals = sum of daily values |
| I16 | `SUM(B57:I57)` | total meals |
| G16 | `SUM(O27:O100)` | total bazar (all of it is a meal expense) |
| H16 (=B2) | `SUM(B3:B22)` | total shared bills (rent, utility, everything in the list) |
| J16 | `IF(I16>0, G16/I16, 0)` | meal rate |
| K16 | `IF(COUNTA(F2:F8)>0, H16/COUNTA(F2:F8), 0)` | shared bill per member — equal split, includes members with 0 meals |
| G2..G9 | `SUM(K:T)` | money in = past-month balance + all deposits (a deposit may be negative) |
| I2..I8 | `meals × $J$16 + $K$16` | member cost |
| H2..H9 | `G − I` | balance. Positive = member has credit, negative = owes |
| F16 | `SUM(G2:G9)` | total money in |
| L16 | `F16 − G16 − H16` | money left (equals the sum of all member balances) |
| L11 | `K2+K3+K4+K6+K7+K8+K9` | unlabelled helper: past-month balances except one member. Not used elsewhere |
| F17..L17, J2..J9, J26..L59 | `AND/IF` | self-checks, no effect on results |

Golden values (December 2026, 14 days entered): total meals 78, bazar 7,420.00, shared bills 5,520.00, meal rate 95.1282..., share 788.5714..., money left 1,271.24.

## 3. How the app applies these rules

- **Money** is stored as integer poisha. **Meals** are stored in hundredths. No floating point is used for either.
- **Exact arithmetic.** Meal cost and bill shares are kept as exact fractions (BigInt) and rounded once, so equal-split bills behave like the sheet's pooled `H16 / members`, however many bills there are.
- **Open month (preview):** round half-up, the same as the sheet's display.
- **Closed month (final):** largest-remainder rounding, so member meal costs add up to exactly the bazar total and shares add up to exactly the bill total. A member can differ from the preview by 1 poisha. Ties go to the earlier member.
- **Zero meals:** the app reports the rate as "pending" (`null`) and meal cost 0. The sheet shows 0; the money result is identical.
- **Carry forward:** closing balance of a month becomes the opening ("Past Month") balance of the next. Re-closing overwrites it, so it is never counted twice.

Member balance = opening + deposits + own-pocket purchases/bills + adjustments − refunds/withdrawals/reimbursements − meal cost − rent − utility − bua − other.

Mess cash = opening cash + cash received − cash paid out (bazar from mess cash, bill payments from mess cash, refunds, reimbursements). It equals the sum of member balances only when every bill is paid and nothing is outstanding.

## 4. Additions that the sheet does not have (opt-in, do not change sheet results)

- Bazar/bill **paid from own pocket** credits the payer automatically. Default is "mess cash", which is the sheet behaviour. Do not also record a deposit for the same money.
- Custom, percentage, selected-member and weighted (room) bill allocation. Default is equal split.
- Breakfast/lunch/dinner/guest meal types with weights. Default is one "Meal" type with weight 1.

## 5. Ambiguities found (please confirm)

1. `K8 = 368.06 − 173.08/7` with `L8 = −173`: a hand-made correction on one member's opening balance. The app records such things as an **adjustment with a reason**; the meaning of 173.08 is not stated in the sheet.
2. `L11` sums past-month balances but skips one member. Purpose unknown; not reproduced.
3. `K17` check divides by 8 rows (it counts the `UNknown` placeholder) and therefore shows FALSE. The calculation `K16` (7 members) is correct and is what the app uses.
4. `J26:J56` count only 6 of the 7 meal columns, and `L58`/`L59` check the wrong things. Checks only.
5. Some deposits equal a bill the same person paid (e.g. a 2,200 deposit and the 2,200 gas bill), others do not. The app assumes deposits are entered by hand, as in the sheet.
6. Amounts are formatted as `$` in the sheet; the app treats them as BDT (৳).
7. 48-hour bazar window: editable while `now − createdAt ≤ 48h`, locked after.
