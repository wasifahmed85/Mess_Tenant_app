# Project Specification

A summary of the agreed requirements. Build status is in [PROGRESS.md](PROGRESS.md).

## Product

A SaaS for messes and bachelor houses in Bangladesh, replacing a shared spreadsheet. Temporary name: MessMate. Each mess is a separate tenant. Currency BDT, timezone `Asia/Dhaka`, English and Bangla, light and dark.

## Clients

Web (desktop and mobile widths), REST API, and later a React Native (Expo) app.

## Roles

Platform super admin (may view and change everything), house owner, monthly manager, member.

## Features

1. Accounts: register, sign in, password reset, email verification, devices.
2. Mess: create, join by code or invitation, members with or without accounts, rooms.
3. Meals: daily entry and month grid; optional breakfast, lunch, dinner and guest types.
4. Bazar: entries with items; a member may edit their own for 48 hours after creating it, enforced by the server.
5. Money: deposits, refunds, reimbursements, adjustments; corrections by reversal, never deletion.
6. Bills: rent, utilities, bua and other, kept out of the meal rate; equal, custom, percentage, weighted or selected-member split; partial payment.
7. Month: review, close, carry balances forward once, reopen with a reason; manager rotation with nomination and acceptance.
8. Reports and export (PDF, Excel, CSV), import (XLSX, CSV), notifications, audit log.

## Rules that must not change silently

The spreadsheet's formulas, as recorded in [CALCULATION_RULES.md](CALCULATION_RULES.md). Any difference is listed there and covered by tests.

## Non-functional

Tenant isolation, hashed passwords, rotating refresh tokens, rate limits, idempotent money operations, automated tests, documented deployment with health check and backups. Private spreadsheet data never enters the repository.
