import { allocate, Allocation } from "@messmate/calculation-engine";
import {
  billPaymentSchema,
  billSchema,
  billUpdateSchema,
  transactionSchema,
  voidSchema,
} from "@messmate/validation";
import { db, Tx, withTenantLock } from "../db";
import { getManagedPeriod, getPeriod, TenantContext } from "../lib/context";
import { badRequest, conflict, notFound } from "../lib/errors";
import { audit, notify, publish } from "../lib/events";
import { route } from "../lib/route";
import { dhakaDate } from "../lib/tokens";
import { billShares } from "../services/statement";

const taka = (p: number) => `৳${(p / 100).toFixed(2)}`;
const day = (d: Date) => d.toISOString().slice(0, 10);

const periodMembers = (client: Tx, periodId: string) => client.periodMember.findMany({ where: { periodId } });

/* ───── Ledger ───── */

route("get", "/tenants/:tenantId/periods/:periodId/transactions", { access: "tenant", summary: "Ledger of a month" }, async ({ t, params }) => {
  const period = await getPeriod(db, t, params.periodId!);
  const rows = await db.transaction.findMany({
    where: { periodId: period.id },
    include: { reversedBy: { select: { id: true } } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });
  return rows.map(({ idempotencyKey, reversedBy, date, ...r }) => ({ ...r, date: day(date), reversed: !!reversedBy }));
});

route("post", "/tenants/:tenantId/transactions", { access: "tenant", summary: "Deposit, refund, withdrawal, reimbursement or adjustment", body: transactionSchema }, async ({ t, body }) => {
  const result = await withTenantLock(t.tenantId, async (tx) => {
    const period = await getManagedPeriod(tx, t, body.periodId);
    if (body.idempotencyKey) {
      const existing = await tx.transaction.findFirst({ where: { tenantId: t.tenantId, idempotencyKey: body.idempotencyKey } });
      if (existing) return { id: existing.id, duplicate: true };
    }
    if (!(await tx.periodMember.findFirst({ where: { periodId: period.id, membershipId: body.membershipId } })))
      throw badRequest("Member is not part of this month");

    const { type, amount, date, ...rest } = body;
    const effect = type === "DEPOSIT" || type === "ADJUSTMENT" ? amount : -amount;
    // Adjustments only correct a member's balance; no money changes hands.
    const cashEffect = type === "ADJUSTMENT" ? 0 : effect;
    const row = await tx.transaction.create({
      data: { ...rest, type, effect, cashEffect, date: new Date(date), tenantId: t.tenantId, createdById: t.user.id },
    });
    await audit(tx, t, { action: `transaction.${type.toLowerCase()}`, entity: "Transaction", entityId: row.id, after: row, reason: body.note });
    await notify(tx, t, "transaction.created", `${type === "DEPOSIT" ? "Deposit" : "Transaction"} of ${taka(Math.abs(amount))} recorded`, [body.membershipId]);
    return { id: row.id, duplicate: false };
  });
  if (!result.duplicate) publish(t.tenantId);
  return result;
});

route("post", "/tenants/:tenantId/transactions/:transactionId/reverse", { access: "tenant", summary: "Reverse a wrong entry", body: voidSchema }, async ({ t, params, body }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const original = await tx.transaction.findFirst({
      where: { id: params.transactionId, tenantId: t.tenantId },
      include: { reversedBy: true },
    });
    if (!original) throw notFound("Transaction");
    await getManagedPeriod(tx, t, original.periodId);
    if (original.reversedBy) throw conflict("This transaction is already reversed");
    if (original.type === "REVERSAL") throw conflict("A reversal cannot be reversed. Record a new entry instead.");
    const row = await tx.transaction.create({
      data: {
        tenantId: t.tenantId,
        periodId: original.periodId,
        membershipId: original.membershipId,
        type: "REVERSAL",
        fund: original.fund,
        effect: -original.effect,
        cashEffect: -original.cashEffect,
        method: original.method,
        note: body.reason,
        date: new Date(dhakaDate()),
        reversesId: original.id,
        createdById: t.user.id,
      },
    });
    await audit(tx, t, { action: "transaction.reverse", entity: "Transaction", entityId: original.id, before: original, after: row, reason: body.reason });
    await notify(tx, t, "transaction.reversed", `An entry of ${taka(Math.abs(original.effect))} was reversed`, [original.membershipId]);
  });
  publish(t.tenantId);
});

/* ───── Bills: rent, utility, bua, other ───── */

async function checkAllocation(tx: Tx, periodId: string, amount: number, allocation: Allocation) {
  const members = await periodMembers(tx, periodId);
  const all = members.map((m) => m.membershipId);
  const sharing = members.filter((m) => m.sharesBills).map((m) => m.membershipId);
  const eligible = allocation.method === "EQUAL" && !allocation.memberIds?.length ? sharing : all;
  allocate({ amount, allocation }, eligible);
}

async function assertPayer(tx: Tx, periodId: string, source: string, payerId?: string) {
  if (source !== "PERSONAL") return null;
  if (!payerId || !(await tx.periodMember.findFirst({ where: { periodId, membershipId: payerId } })))
    throw badRequest("Choose who paid from their own pocket");
  return payerId;
}

route("get", "/tenants/:tenantId/periods/:periodId/bills", { access: "tenant", summary: "Bills with shares and payment status" }, async ({ t, params }) => {
  const period = await getPeriod(db, t, params.periodId!);
  const [bills, members] = await Promise.all([
    db.bill.findMany({ where: { periodId: period.id, status: "ACTIVE" }, include: { payments: { orderBy: { createdAt: "asc" } } }, orderBy: [{ billDate: "asc" }, { createdAt: "asc" }] }),
    periodMembers(db, period.id),
  ]);
  const all = members.map((m) => m.membershipId);
  const sharing = members.filter((m) => m.sharesBills).map((m) => m.membershipId);
  return bills.map((b) => {
    const paid = b.payments.reduce((s, p) => s + p.amount, 0);
    return {
      id: b.id,
      kind: b.kind,
      category: b.category,
      amount: b.amount,
      billDate: day(b.billDate),
      dueDate: b.dueDate && day(b.dueDate),
      note: b.note,
      allocation: b.allocation,
      shares: billShares(b.amount, b.allocation as Allocation, sharing, all),
      paid,
      status: paid >= b.amount ? "PAID" : paid > 0 ? "PARTIAL" : "UNPAID",
      payments: b.payments.map((p) => ({ id: p.id, amount: p.amount, source: p.source, payerId: p.payerId, date: day(p.date) })),
    };
  });
});

route("post", "/tenants/:tenantId/bills", { access: "tenant", summary: "Add a rent, utility, bua or other bill", body: billSchema }, async ({ t, body }) => {
  const result = await withTenantLock(t.tenantId, async (tx) => {
    const period = await getManagedPeriod(tx, t, body.periodId);
    if (body.idempotencyKey) {
      const existing = await tx.bill.findFirst({ where: { tenantId: t.tenantId, idempotencyKey: body.idempotencyKey } });
      if (existing) return { id: existing.id, duplicate: true };
    }
    await checkAllocation(tx, period.id, body.amount, body.allocation);
    const { paidNow, billDate, dueDate, periodId, ...data } = body;
    const bill = await tx.bill.create({
      data: {
        ...data,
        periodId,
        tenantId: t.tenantId,
        billDate: new Date(billDate),
        dueDate: dueDate ? new Date(dueDate) : null,
        createdById: t.user.id,
      },
    });
    if (paidNow) {
      await tx.billPayment.create({
        data: {
          tenantId: t.tenantId,
          billId: bill.id,
          amount: bill.amount,
          source: paidNow.source,
          payerId: await assertPayer(tx, period.id, paidNow.source, paidNow.payerId),
          date: new Date(billDate),
          createdById: t.user.id,
        },
      });
    }
    await audit(tx, t, { action: "bill.create", entity: "Bill", entityId: bill.id, after: body });
    await notify(tx, t, "bill.created", `New ${bill.category} bill of ${taka(bill.amount)}`);
    return { id: bill.id, duplicate: false };
  });
  if (!result.duplicate) publish(t.tenantId);
  return result;
});

async function managedBill(tx: Tx, t: TenantContext, billId: string) {
  const bill = await tx.bill.findFirst({ where: { id: billId, tenantId: t.tenantId, status: "ACTIVE" }, include: { payments: true } });
  if (!bill) throw notFound("Bill");
  await getManagedPeriod(tx, t, bill.periodId);
  return bill;
}

route("patch", "/tenants/:tenantId/bills/:billId", { access: "tenant", summary: "Edit a bill", body: billUpdateSchema }, async ({ t, params, body, req }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const bill = await managedBill(tx, t, params.billId!);
    // Only fields that were actually sent may change; schema defaults must not reset the split.
    const sent = req.body as Record<string, unknown>;
    const allocation = (sent.allocation ? body.allocation : bill.allocation) as Allocation;
    const amount = body.amount ?? bill.amount;
    if (amount < bill.payments.reduce((s, p) => s + p.amount, 0)) throw conflict("The amount is less than what was already paid");
    await checkAllocation(tx, bill.periodId, amount, allocation);
    const updated = await tx.bill.update({
      where: { id: bill.id },
      data: {
        kind: body.kind,
        category: body.category,
        note: body.note,
        amount,
        allocation,
        billDate: body.billDate ? new Date(body.billDate) : undefined,
        dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
      },
    });
    await audit(tx, t, { action: "bill.update", entity: "Bill", entityId: bill.id, before: bill, after: updated });
  });
  publish(t.tenantId);
});

route("post", "/tenants/:tenantId/bills/:billId/void", { access: "tenant", summary: "Cancel a bill and its payments", body: voidSchema }, async ({ t, params, body }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const bill = await managedBill(tx, t, params.billId!);
    await tx.bill.update({ where: { id: bill.id }, data: { status: "VOIDED" } });
    await audit(tx, t, { action: "bill.void", entity: "Bill", entityId: bill.id, before: bill, reason: body.reason });
  });
  publish(t.tenantId);
});

route("post", "/tenants/:tenantId/bills/:billId/payments", { access: "tenant", summary: "Record a full or partial payment", body: billPaymentSchema }, async ({ t, params, body }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const bill = await managedBill(tx, t, params.billId!);
    const due = bill.amount - bill.payments.reduce((s, p) => s + p.amount, 0);
    if (body.amount > due) throw badRequest(`Only ${taka(due)} is left to pay`);
    const payment = await tx.billPayment.create({
      data: {
        tenantId: t.tenantId,
        billId: bill.id,
        amount: body.amount,
        source: body.source,
        payerId: await assertPayer(tx, bill.periodId, body.source, body.payerId),
        date: new Date(body.date),
        createdById: t.user.id,
      },
    });
    await audit(tx, t, { action: "bill.payment", entity: "Bill", entityId: bill.id, after: payment });
  });
  publish(t.tenantId);
});

route("delete", "/tenants/:tenantId/bills/:billId/payments/:paymentId", { access: "tenant", summary: "Remove a wrong payment (open month only)" }, async ({ t, params }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const bill = await managedBill(tx, t, params.billId!);
    const payment = bill.payments.find((p) => p.id === params.paymentId);
    if (!payment) throw notFound("Payment");
    await tx.billPayment.delete({ where: { id: payment.id } });
    await audit(tx, t, { action: "bill.paymentRemove", entity: "Bill", entityId: bill.id, before: payment });
  });
  publish(t.tenantId);
});
