# Progress

Last updated: 14 December 2026.

## Built and checked

| Area | How it was checked |
|---|---|
| Calculation engine (sheet formulas, rounding, 48-hour rule) | 11 unit and golden tests |
| API: auth, tenant isolation, roles, meals, deposits, bazar, bills, handover, close and reopen, export, super admin, suspension | 16 integration tests on a real PostgreSQL |
| Sheet import (CLI) | run on the December sheet: bazar, bills, meals, money left and every member's cost and balance matched; one member name is spelled differently in two places of the sheet |
| Web: sign in, dashboard, meal grid save, add bazar, members, platform admin, open a mess as super admin | clicked through in a browser |
| Web: Bangla, dark theme, 375 px width | looked at dashboard, meals and members |
| Production build of API and web | `pnpm build`; the built API answered `/health` |
| CI on GitHub (install, typecheck, test, build) | first run on `main` passed on 14 December 2026 |

Web pages that exist but were not clicked through: register, password reset, deposits and transactions, the bill pages, reports, monthly accounts, manager handover, settings, profile, notifications, activity log.

## Written but not run

- Dockerfiles and compose file (`docker compose config` passes; images never built, Docker was not running).

## Not built

- Mobile app (Expo)
- Receipt and profile image uploads, object storage
- Email delivery (SMTP). **Password reset does not work in production until this exists.**
- Push notifications; reminders for rent, dues and an expiring bazar window; notification preferences
- Redis and BullMQ (no background jobs yet)
- Import screen in the app (XLSX, CSV, Google Sheets); only the CLI script
- Server-side PDF (the web uses browser print)
- Annual report and some of the dedicated report types
- Rooms and seats as their own records (a member has a room name and a weighted split)
- Playwright end-to-end tests
- `design-tokens`, `types` and `config` packages
- shadcn/ui, Radix and Motion (components are hand-written)
- Full Bangla translation: menus and main labels only; many buttons, hints and table headings are English
- Privacy and terms pages are drafts

## Open questions about the sheet

See section 5 of [CALCULATION_RULES.md](CALCULATION_RULES.md): the `173.08` correction in `K8`/`L8`, the unlabelled cell `L11`, and two wrong self-check formulas.

## Known limits

- One money column holds up to about ৳2.1 crore per row.
- Notifications and live refresh assume a single API instance (no Socket.IO adapter).
- Rate limits are kept in memory.
