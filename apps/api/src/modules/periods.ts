import ExcelJS from "exceljs";
import { nominateSchema, reopenSchema, respondSchema } from "@messmate/validation";
import { db, Tx, withTenantLock } from "../db";
import { getPeriod, isManagerOf, requireManager, TenantContext } from "../lib/context";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { audit, notify, publish } from "../lib/events";
import { route } from "../lib/route";
import { dhakaDate } from "../lib/tokens";
import type { Allocation } from "@messmate/calculation-engine";
import { billShares, buildStatement, periodStatement, PeriodStatement } from "../services/statement";

const day = (d: Date) => d.toISOString().slice(0, 10);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const nextMonth = (p: { year: number; month: number }) =>
  p.month === 12 ? { year: p.year + 1, month: 1 } : { year: p.year, month: p.month + 1 };

route("get", "/tenants/:tenantId/periods/:periodId/statement", { access: "tenant", summary: "Calculated balances of a month" }, async ({ t, params }) => {
  const period = await getPeriod(db, t, params.periodId!);
  return periodStatement(db, period);
});

route("get", "/tenants/:tenantId/periods/:periodId/dashboard", { access: "tenant", summary: "Everything the dashboard shows" }, async ({ t, params }) => {
  const period = await getPeriod(db, t, params.periodId!);
  const earlier = { OR: [{ year: { lt: period.year } }, { year: period.year, month: { lt: period.month } }] };
  const [statement, meals, bazar, transactions, bills, previous, members] = await Promise.all([
    periodStatement(db, period),
    db.mealEntry.findMany({ where: { periodId: period.id }, select: { date: true, quantity: true, weight: true } }),
    db.bazarEntry.findMany({ where: { periodId: period.id, status: "ACTIVE" }, include: { items: true }, orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }] }),
    db.transaction.findMany({ where: { periodId: period.id }, orderBy: { createdAt: "desc" } }),
    db.bill.findMany({ where: { periodId: period.id, status: "ACTIVE" }, include: { payments: true } }),
    db.accountingPeriod.findFirst({ where: { tenantId: t.tenantId, status: "CLOSED", ...earlier }, orderBy: [{ year: "desc" }, { month: "desc" }] }),
    db.membership.findMany({ where: { tenantId: t.tenantId } }),
  ]);

  const daily = new Map<string, { date: string; meals: number; deposits: number; expense: number }>();
  const row = (date: string) => {
    if (!daily.has(date)) daily.set(date, { date, meals: 0, deposits: 0, expense: 0 });
    return daily.get(date)!;
  };
  for (const m of meals) row(day(m.date)).meals += (m.quantity * m.weight) / 10000;
  for (const b of bazar) row(day(b.purchaseDate)).expense += b.total;
  for (const tx of transactions) if (tx.type === "DEPOSIT") row(day(tx.date)).deposits += tx.effect;

  const categories = new Map<string, number>();
  for (const entry of bazar) {
    for (const item of entry.items) categories.set(item.category, (categories.get(item.category) ?? 0) + item.total);
    if (entry.extraCost) categories.set("Other", (categories.get("Other") ?? 0) + entry.extraCost);
  }

  const name = new Map(members.map((m) => [m.id, m.name]));
  const activity = [
    ...transactions.map((x) => ({ at: x.createdAt, kind: x.type as string, who: name.get(x.membershipId) ?? "", amount: x.effect })),
    ...bazar.map((x) => ({ at: x.createdAt, kind: "BAZAR", who: name.get(x.shopperId) ?? "", amount: x.total })),
    ...bills.map((x) => ({ at: x.createdAt, kind: "BILL", who: x.category, amount: x.amount })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, 8);

  const today = dhakaDate();
  const prev = previous?.snapshot as unknown as PeriodStatement | undefined;
  const meId = t.membership?.id;
  const myBalance = meId ? statement.members.find((m) => m.id === meId)?.balance ?? 0 : 0;
  const owing = [...statement.members].filter((m) => m.balance < 0).sort((a, b) => a.balance - b.balance);
  const advances = [...statement.members].filter((m) => m.balance > 0).sort((a, b) => b.balance - a.balance);

  const periodMembers = await db.periodMember.findMany({ where: { periodId: period.id } });
  const allIds = periodMembers.map((m) => m.membershipId);
  const sharingIds = periodMembers.filter((m) => m.sharesBills).map((m) => m.membershipId);
  const unpaidBills = bills
    .map((b) => {
      const paid = b.payments.reduce((s, p) => s + p.amount, 0);
      const dueDate = b.dueDate ? day(b.dueDate) : null;
      const shares = billShares(b.amount, b.allocation as Allocation, sharingIds, allIds);
      const myShare = meId ? shares[meId] ?? 0 : 0;
      const myPersonal = meId
        ? b.payments.filter((p) => p.source === "PERSONAL" && p.payerId === meId).reduce((s, p) => s + p.amount, 0)
        : 0;
      const myPending = Math.max(0, myShare - myPersonal);
      return {
        id: b.id,
        kind: b.kind,
        category: b.category,
        due: b.amount - paid,
        dueDate,
        overdue: !!(dueDate && paid < b.amount && dueDate < today),
        myPending: paid >= b.amount ? 0 : myPending,
      };
    })
    .filter((b) => b.due > 0);

  const meRow = meId ? statement.members.find((m) => m.id === meId) : undefined;
  const billHref = (kind: string) =>
    kind === "RENT" ? "/app/rent" : kind === "BUA" ? "/app/bua" : kind === "UTILITY" ? "/app/utilities" : "/app/expenses";

  /** Why money is owed — each cost line separately, plus unpaid bill shares. */
  const dueReasons: { key: string; label: string; amount: number; note?: string; href?: string; overdue?: boolean }[] = [];
  if (meRow) {
    if (meRow.mealCost > 0) dueReasons.push({ key: "meals", label: "Meal cost", amount: meRow.mealCost, href: "/app/meals" });
    if (meRow.shares.RENT > 0) {
      const rentPending = unpaidBills.filter((b) => b.kind === "RENT" && b.myPending > 0);
      dueReasons.push({
        key: "rent",
        label: "House rent",
        amount: meRow.shares.RENT,
        note: rentPending.length ? `pending to mark done · last date 5th` : undefined,
        href: "/app/rent",
        overdue: rentPending.some((b) => b.overdue),
      });
    }
    if (meRow.shares.UTILITY > 0) dueReasons.push({ key: "utility", label: "Utilities", amount: meRow.shares.UTILITY, href: "/app/utilities" });
    if (meRow.shares.BUA > 0) {
      const buaPending = unpaidBills.filter((b) => b.kind === "BUA" && b.myPending > 0);
      dueReasons.push({
        key: "bua",
        label: "Bua bills",
        amount: meRow.shares.BUA,
        note: buaPending.length ? `pending to mark done · last date 10th` : undefined,
        href: "/app/bua",
        overdue: buaPending.some((b) => b.overdue),
      });
    }
    if (meRow.shares.OTHER > 0) dueReasons.push({ key: "other", label: "Other expenses", amount: meRow.shares.OTHER, href: "/app/expenses" });
    if (meRow.debits > 0) dueReasons.push({ key: "debits", label: "Refunds / withdrawals", amount: meRow.debits, href: "/app/transactions" });
  }

  const warnings: { level: "danger" | "warn"; message: string; href: string; reason?: string }[] = [];
  if (myBalance < 0) {
    warnings.push({
      level: "danger",
      message: `You owe ৳${(Math.abs(myBalance) / 100).toFixed(2)} this month`,
      reason: "Balance after meals, rent and other bills",
      href: "/app/account",
    });
  }
  for (const b of unpaidBills.filter((x) => x.overdue)) {
    const deadline = b.kind === "RENT" ? "5th" : b.kind === "BUA" ? "10th" : "due date";
    warnings.push({
      level: "warn",
      message: `${b.category}: ৳${(b.due / 100).toFixed(2)} overdue`,
      reason: `Last date was the ${deadline} · still pending`,
      href: billHref(b.kind),
    });
  }
  for (const b of unpaidBills.filter((x) => !x.overdue && x.myPending > 0)) {
    warnings.push({
      level: "warn",
      message: `${b.category}: mark your share done`,
      reason: `Your share ৳${(b.myPending / 100).toFixed(2)} is still pending`,
      href: "/app/account",
    });
  }

  return {
    period: { id: period.id, year: period.year, month: period.month, status: period.status },
    manager: { id: period.managerId, name: name.get(period.managerId) ?? "" },
    statement,
    activeMembers: members.filter((m) => !m.leftAt).length,
    todayMeals: daily.get(today)?.meals ?? 0,
    daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)),
    categories: [...categories].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total),
    recentBazar: bazar.slice(0, 5).map((b) => ({ id: b.id, date: day(b.purchaseDate), shopper: name.get(b.shopperId) ?? "", total: b.total, items: b.items.map((i) => i.name).join(", ") })),
    activity,
    unpaidBills,
    warnings,
    dueReasons,
    myMoneyIn: meRow
      ? {
          opening: meRow.opening,
          deposits: meRow.deposits,
          credits: meRow.credits,
          adjustments: meRow.adjustments,
          moneyIn: meRow.moneyIn,
          balance: meRow.balance,
        }
      : null,
    owingMembers: owing.map((m) => ({ id: m.id, name: m.name, balance: m.balance })),
    advanceMembers: advances.map((m) => ({ id: m.id, name: m.name, balance: m.balance })),
    previous: prev && previous ? { year: previous.year, month: previous.month, mealRate: prev.mealRate, mealExpense: prev.mealExpense, totalMeals: prev.totalMealUnits / 10000, totalBills: prev.totalBills } : null,
  };
});

/* ───── Month closing ───── */

async function reviewIssues(client: Tx, statement: PeriodStatement, period: { id: string; year: number; month: number }) {
  const issues: { level: "block" | "warn"; message: string }[] = [];
  if (statement.unallocatedMealExpense > 0) issues.push({ level: "block", message: "There is bazar cost but no meals, so it cannot be charged to anyone." });
  const enteredDays = new Set((await client.mealEntry.findMany({ where: { periodId: period.id }, select: { date: true } })).map((m) => day(m.date))).size;
  const days = new Date(Date.UTC(period.year, period.month, 0)).getUTCDate();
  if (enteredDays < days) issues.push({ level: "warn", message: `Meals are entered for ${enteredDays} of ${days} days.` });
  if (statement.cash < 0) issues.push({ level: "warn", message: "Mess cash is negative. Check deposits and payments." });
  return issues;
}

route("get", "/tenants/:tenantId/periods/:periodId/review", { access: "tenant", summary: "Figures and checks before closing or handover" }, async ({ t, params }) => {
  const period = await getPeriod(db, t, params.periodId!);
  const statement = period.status === "CLOSED" ? await periodStatement(db, period) : await buildStatement(db, period, "FINAL");
  const [nomination, assignments, bills, members] = await Promise.all([
    db.managerNomination.findFirst({ where: { periodId: period.id, status: { in: ["PENDING", "ACCEPTED", "DECLINED"] } }, orderBy: { createdAt: "desc" } }),
    db.managerAssignment.findMany({ where: { tenantId: t.tenantId }, include: { period: { select: { year: true, month: true } } }, orderBy: { startedAt: "desc" }, take: 36 }),
    db.bill.findMany({ where: { periodId: period.id, status: "ACTIVE" }, include: { payments: true } }),
    db.membership.findMany({ where: { tenantId: t.tenantId } }),
  ]);
  const name = new Map(members.map((m) => [m.id, m.name]));
  return {
    status: period.status,
    canClose: t.isSuper || isManagerOf(t, period),
    statement,
    issues: period.status === "CLOSED" ? [] : await reviewIssues(db, statement, period),
    next: nextMonth(period),
    unpaidBills: bills.reduce((s, b) => s + b.amount - b.payments.reduce((a, p) => a + p.amount, 0), 0),
    outstandingDues: statement.members.reduce((s, m) => s - Math.min(0, m.balance), 0),
    advances: statement.members.reduce((s, m) => s + Math.max(0, m.balance), 0),
    currentManager: { id: period.managerId, name: name.get(period.managerId) },
    nomination: nomination && { id: nomination.id, nomineeId: nomination.nomineeId, nomineeName: name.get(nomination.nomineeId), status: nomination.status, notes: nomination.notes, mine: nomination.nomineeId === t.membership?.id },
    history: assignments.map((a) => ({ year: a.period.year, month: a.period.month, name: name.get(a.membershipId), startedAt: a.startedAt, endedAt: a.endedAt })),
  };
});

async function findLater(tx: Tx, tenantId: string, period: { year: number; month: number }) {
  return tx.accountingPeriod.findUnique({ where: { tenantId_year_month: { tenantId, ...nextMonth(period) } } });
}

/**
 * Freezes the month and opens the next one. Safe to repeat: opening balances are
 * overwritten from the closing balances, never added to.
 */
export async function closePeriod(tx: Tx, t: TenantContext, periodId: string) {
  const period = await getPeriod(tx, t, periodId);
  requireManager(t, period);
  const target = nextMonth(period);
  let next = await findLater(tx, t.tenantId, period);
  if (period.status === "CLOSED") {
    if (!next) throw conflict("This month is already closed");
    return { nextPeriodId: next.id, alreadyClosed: true };
  }
  if (next?.status === "CLOSED") throw conflict("The following month is already closed");

  const statement = await buildStatement(tx, period, "FINAL");
  const blocking = (await reviewIssues(tx, statement, period)).find((i) => i.level === "block");
  if (blocking) throw conflict(blocking.message);

  await tx.accountingPeriod.update({
    where: { id: period.id },
    data: { status: "CLOSED", closedAt: new Date(), closedById: t.user.id, closingCash: statement.cash, snapshot: JSON.parse(JSON.stringify(statement)) },
  });

  const nomination = await tx.managerNomination.findFirst({ where: { periodId: period.id, status: "ACCEPTED" }, orderBy: { createdAt: "desc" } });
  const memberships = new Map((await tx.membership.findMany({ where: { tenantId: t.tenantId } })).map((m) => [m.id, m]));
  const nominee = nomination && !memberships.get(nomination.nomineeId)?.leftAt ? nomination.nomineeId : null;

  if (!next) {
    const managerId = nominee ?? period.managerId;
    next = await tx.accountingPeriod.create({ data: { tenantId: t.tenantId, ...target, managerId } });
    await tx.managerAssignment.create({ data: { tenantId: t.tenantId, periodId: next.id, membershipId: managerId, assignedById: nomination?.nominatedBy ?? t.user.id } });
  }
  await tx.accountingPeriod.update({ where: { id: next.id }, data: { openingCash: statement.cash } });
  await tx.managerAssignment.updateMany({ where: { periodId: period.id, endedAt: null }, data: { endedAt: new Date() } });

  for (const row of statement.members) {
    await tx.periodMember.update({ where: { periodId_membershipId: { periodId: period.id, membershipId: row.id } }, data: { closingBalance: row.balance } });
    const left = !!memberships.get(row.id)?.leftAt;
    if (left && row.balance === 0) continue;
    await tx.periodMember.upsert({
      where: { periodId_membershipId: { periodId: next.id, membershipId: row.id } },
      // Someone who left only carries their balance; they are not charged new bills.
      create: { periodId: next.id, membershipId: row.id, tenantId: t.tenantId, openingBalance: row.balance, sharesBills: !left && row.sharesBills },
      update: { openingBalance: row.balance },
    });
  }

  await audit(tx, t, { action: "period.close", entity: "AccountingPeriod", entityId: period.id, after: { closingCash: statement.cash, nextPeriodId: next.id } });
  await notify(tx, t, "period.closed", `${MONTHS[period.month - 1]} ${period.year} accounts are finalised`);
  return { nextPeriodId: next.id, alreadyClosed: false };
}

route("post", "/tenants/:tenantId/periods/:periodId/close", { access: "tenant", summary: "Finalise a month and carry balances forward" }, async ({ t, params }) => {
  const result = await withTenantLock(t.tenantId, (tx) => closePeriod(tx, t, params.periodId!));
  publish(t.tenantId);
  return result;
});

route("post", "/tenants/:tenantId/periods/:periodId/reopen", { access: "tenant", summary: "Reopen a closed month for correction", body: reopenSchema }, async ({ t, params, body }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const period = await getPeriod(tx, t, params.periodId!);
    if (!t.isOwner && !isManagerOf(t, period)) throw forbidden();
    if (period.status !== "CLOSED") throw conflict("This month is not closed");
    const next = await findLater(tx, t.tenantId, period);
    if (next?.status === "CLOSED") throw conflict("Reopen the later month first");
    await tx.accountingPeriod.update({ where: { id: period.id }, data: { status: "OPEN", closedAt: null, closedById: null, closingCash: null } });
    await audit(tx, t, { action: "period.reopen", entity: "AccountingPeriod", entityId: period.id, before: { snapshot: period.snapshot }, reason: body.reason });
    await notify(tx, t, "period.reopened", `${MONTHS[period.month - 1]} ${period.year} was reopened: ${body.reason}`);
  });
  publish(t.tenantId);
});

/* ───── Manager nomination ───── */

route("post", "/tenants/:tenantId/nominations", { access: "tenant", summary: "Nominate next month's manager", body: nominateSchema }, async ({ t, body }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const period = await getPeriod(tx, t, body.periodId);
    if (!t.isOwner && !isManagerOf(t, period)) throw forbidden();
    if (period.status === "CLOSED") throw conflict("This month is closed");
    const nominee = await tx.periodMember.findFirst({
      where: { periodId: period.id, membershipId: body.nomineeId, membership: { leftAt: null, userId: { not: null } } },
    });
    if (!nominee) throw badRequest("The next manager must be an active member with an account");
    await tx.managerNomination.updateMany({ where: { periodId: period.id, status: { in: ["PENDING", "ACCEPTED"] } }, data: { status: "CANCELLED" } });
    // Nominating yourself needs no second confirmation.
    const self = body.nomineeId === t.membership?.id;
    const nomination = await tx.managerNomination.create({
      data: { tenantId: t.tenantId, periodId: period.id, nomineeId: body.nomineeId, nominatedBy: t.user.id, notes: body.notes, status: self ? "ACCEPTED" : "PENDING" },
    });
    await audit(tx, t, { action: "manager.nominate", entity: "ManagerNomination", entityId: nomination.id, after: nomination });
    await notify(tx, t, "manager.nominated", "You have been nominated as next month's manager", [body.nomineeId]);
  });
  publish(t.tenantId);
});

route("post", "/tenants/:tenantId/nominations/:nominationId/respond", { access: "tenant", summary: "Accept or decline", body: respondSchema }, async ({ t, params, body }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const nomination = await tx.managerNomination.findFirst({ where: { id: params.nominationId, tenantId: t.tenantId, status: "PENDING" } });
    if (!nomination) throw notFound("Nomination");
    if (nomination.nomineeId !== t.membership?.id && !t.isSuper) throw forbidden("Only the nominated member can answer");
    const period = await getPeriod(tx, t, nomination.periodId);
    if (period.status === "CLOSED") throw conflict("This month is already closed");
    await tx.managerNomination.update({ where: { id: nomination.id }, data: { status: body.accept ? "ACCEPTED" : "DECLINED", respondedAt: new Date() } });
    await audit(tx, t, { action: body.accept ? "manager.accept" : "manager.decline", entity: "ManagerNomination", entityId: nomination.id });
    await notify(tx, t, "manager.response", body.accept ? "The next manager accepted" : "The nomination was declined", [period.managerId]);
  });
  publish(t.tenantId);
});

/* ───── Export ───── */

/** Text starting with = + - @ would run as a formula when the file is opened. */
const safeText = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

route("get", "/tenants/:tenantId/periods/:periodId/export", { access: "tenant", summary: "Monthly statement as CSV, XLSX or PDF (?format=)" }, async ({ t, params, query, res }) => {
  const period = await getPeriod(db, t, params.periodId!);
  const s = await periodStatement(db, period);
  const taka = (p: number) => p / 100;
  const header = ["ID", "Member", "Meals", "Opening", "Deposits", "Own-pocket", "Adjustments", "Withdrawn", "Meal cost", "Rent", "Utility", "Bua", "Other", "Total cost", "Balance"];
  const rows = s.members.map((m) => [
    m.code, safeText(m.name), m.meals, taka(m.opening), taka(m.deposits), taka(m.credits), taka(m.adjustments), taka(m.debits),
    taka(m.mealCost), taka(m.shares.RENT), taka(m.shares.UTILITY), taka(m.shares.BUA), taka(m.shares.OTHER), taka(m.totalCost), taka(m.balance),
  ]);
  const title = `${t.tenant.name} - ${MONTHS[period.month - 1]} ${period.year}`;
  const file = `statement-${period.year}-${String(period.month).padStart(2, "0")}`;
  const manager = await db.membership.findFirst({ where: { id: period.managerId, tenantId: t.tenantId } });

  if (query.format === "pdf") {
    const { buildMonthPdf } = await import("../services/pdf-statement");
    const pdf = await buildMonthPdf(
      {
        messName: t.tenant.name,
        year: period.year,
        month: period.month,
        managerName: manager?.name ?? "",
        status: period.status,
        generatedAt: dhakaDate(),
      },
      s,
    );
    res.type("application/pdf").attachment(`${file}.pdf`);
    res.send(pdf);
    return;
  }

  if (query.format === "xlsx") {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Statement");
    sheet.addRow([safeText(title)]).font = { bold: true, size: 14 };
    sheet.addRow([`Manager: ${manager?.name ?? ""}`, "", `Generated: ${dhakaDate()}`]);
    sheet.addRow(["Total bazar", taka(s.mealExpense), "Total meals", s.totalMealUnits / 10000, "Meal rate", s.mealRate === null ? "pending" : s.mealRate / 100, "Total bills", taka(s.totalBills)]);
    sheet.addRow([]);
    sheet.addRow(header).font = { bold: true };
    sheet.addRows(rows);
    sheet.columns.forEach((c, i) => (c.width = i === 1 ? 24 : 13));
    res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").attachment(`${file}.xlsx`);
    res.send(Buffer.from(await book.xlsx.writeBuffer()));
    return;
  }
  const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
  res.type("text/csv; charset=utf-8").attachment(`${file}.csv`);
  res.send("﻿" + csv);
});

route("get", "/tenants/:tenantId/periods/:periodId/members/:membershipId/export.pdf", { access: "tenant", summary: "Personal month statement as PDF" }, async ({ t, params, res }) => {
  const period = await getPeriod(db, t, params.periodId!);
  const membershipId = params.membershipId!;
  // Members may download only their own PDF; manager/owner/super can download any.
  const privileged = t.isSuper || t.isOwner || isManagerOf(t, period);
  if (!privileged && t.membership?.id !== membershipId) throw forbidden("You can only download your own statement");
  const member = await db.membership.findFirst({ where: { id: membershipId, tenantId: t.tenantId } });
  if (!member) throw notFound("Member");
  const s = await periodStatement(db, period);
  if (!s.members.some((m) => m.id === membershipId)) throw notFound("Member not in this month");
  const manager = await db.membership.findFirst({ where: { id: period.managerId, tenantId: t.tenantId } });
  const { buildMemberPdf } = await import("../services/pdf-statement");
  const pdf = await buildMemberPdf(
    {
      messName: t.tenant.name,
      year: period.year,
      month: period.month,
      managerName: manager?.name ?? "",
      status: period.status,
      generatedAt: dhakaDate(),
    },
    s,
    membershipId,
  );
  const file = `my-statement-${period.year}-${String(period.month).padStart(2, "0")}-${member.code}`;
  res.type("application/pdf").attachment(`${file}.pdf`);
  res.send(pdf);
});

route("get", "/tenants/:tenantId/members/:membershipId/history", { access: "tenant", summary: "A member's months with cost breakdown" }, async ({ t, params }) => {
  const membershipId = params.membershipId!;
  const rows = await db.periodMember.findMany({
    where: { tenantId: t.tenantId, membershipId },
    include: { period: true },
    orderBy: [{ period: { year: "desc" } }, { period: { month: "desc" } }],
  });
  const out = [];
  for (const r of rows) {
    const [statement, periodMembers, rentBills] = await Promise.all([
      periodStatement(db, r.period),
      db.periodMember.findMany({ where: { periodId: r.periodId } }),
      db.bill.findMany({
        where: { periodId: r.periodId, kind: "RENT", status: "ACTIVE" },
        include: { payments: true },
      }),
    ]);
    const m = statement.members.find((x) => x.id === membershipId);
    const allIds = periodMembers.map((pm) => pm.membershipId);
    const sharingIds = periodMembers.filter((pm) => pm.sharesBills).map((pm) => pm.membershipId);
    let rentPaid = 0;
    let rentPending = 0;
    for (const b of rentBills) {
      const shares = billShares(b.amount, b.allocation as Allocation, sharingIds, allIds);
      const share = shares[membershipId] ?? 0;
      if (share <= 0) continue;
      const personal = b.payments
        .filter((p) => p.source === "PERSONAL" && p.payerId === membershipId)
        .reduce((s, p) => s + p.amount, 0);
      const paid = Math.min(share, personal);
      rentPaid += paid;
      rentPending += Math.max(0, share - paid);
    }
    out.push({
      periodId: r.periodId,
      year: r.period.year,
      month: r.period.month,
      status: r.period.status,
      openingBalance: r.openingBalance,
      closingBalance: r.closingBalance ?? m?.balance ?? null,
      deposits: m?.deposits ?? 0,
      mealCost: m?.mealCost ?? 0,
      rent: m?.shares.RENT ?? 0,
      rentPaid,
      rentPending,
      utility: m?.shares.UTILITY ?? 0,
      bua: m?.shares.BUA ?? 0,
      other: m?.shares.OTHER ?? 0,
      balance: m?.balance ?? r.closingBalance ?? 0,
      advance: Math.max(0, m?.balance ?? 0),
      due: Math.max(0, -(m?.balance ?? 0)),
    });
  }
  return out;
});
