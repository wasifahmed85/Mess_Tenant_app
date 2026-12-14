# Implementation Plan

| Phase | Content | State |
|---|---|---|
| 1 | Sheet analysis, calculation rules, schema, permissions | done |
| 2 | Calculation engine with golden tests | done |
| 3 | API: auth, mess, meals, bazar, money, bills, handover, closing, audit | done |
| 4 | Web app | main screens done; translation incomplete |
| 5 | Production readiness: email (SMTP), run the Docker setup, CI on GitHub, backups, Playwright tests for the main flows | next |
| 6 | Uploads (receipts, photos), import screen, server PDF, remaining reports | |
| 7 | Reminders with Redis and BullMQ, notification preferences | |
| 8 | Expo mobile app using `packages/api-client` and `packages/validation`, push notifications | |

Phase 5 comes first because real users need password reset and a tested deployment.

Each phase ends with: tests run, the feature tried by hand, [PROGRESS.md](PROGRESS.md) updated.
