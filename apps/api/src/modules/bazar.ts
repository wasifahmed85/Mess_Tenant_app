import type { BazarEntry, BazarItem } from "@prisma/client";
import { bazarEditTimeLeft } from "@messmate/calculation-engine";
import { bazarSchema, voidSchema } from "@messmate/validation";
import { db, Tx, withTenantLock } from "../db";
import { getOpenPeriod, getPeriod, inPeriodMonth, isManagerOf, TenantContext } from "../lib/context";
import { badRequest, forbidden, notFound } from "../lib/errors";
import { audit, notify, publish } from "../lib/events";
import { route } from "../lib/route";

type Entry = BazarEntry & { items: BazarItem[] };

/** Server time against the original creation time; editing never restarts the window. */
function editState(t: TenantContext, managerId: string, entry: BazarEntry) {
  const privileged = t.isSuper || isManagerOf(t, { managerId });
  const mine = entry.submittedById === t.user.id;
  const timeLeft = Math.max(0, bazarEditTimeLeft(entry.createdAt, new Date()));
  const open = bazarEditTimeLeft(entry.createdAt, new Date()) >= 0;
  return {
    canEdit: privileged || (mine && open),
    locked: !open,
    editTimeLeftMs: mine ? timeLeft : 0,
  };
}

const view = (t: TenantContext, managerId: string, e: Entry) => ({
  id: e.id,
  shopperId: e.shopperId,
  purchaseDate: e.purchaseDate.toISOString().slice(0, 10),
  purchaseTime: e.purchaseTime,
  paymentSource: e.paymentSource,
  extraCost: e.extraCost,
  total: e.total,
  note: e.note,
  status: e.status,
  voidReason: e.voidReason,
  createdAt: e.createdAt,
  updatedAt: e.updatedAt,
  items: e.items.map((i) => ({
    name: i.name,
    category: i.category,
    quantity: Number(i.quantity),
    unit: i.unit,
    unitPrice: i.unitPrice,
    total: i.total,
  })),
  ...editState(t, managerId, e),
});

const totalOf = (items: { total: number }[], extra: number) => items.reduce((s, i) => s + i.total, extra);

async function assertShopper(client: Tx, periodId: string, shopperId: string) {
  if (!(await client.periodMember.findFirst({ where: { periodId, membershipId: shopperId } })))
    throw badRequest("Shopper is not part of this month");
}

route("get", "/tenants/:tenantId/periods/:periodId/bazar", { access: "tenant", summary: "Bazar entries of a month" }, async ({ t, params }) => {
  const period = await getPeriod(db, t, params.periodId!);
  const entries = await db.bazarEntry.findMany({
    where: { periodId: period.id },
    include: { items: true },
    orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
  });
  const closed = period.status === "CLOSED";
  return entries.map((e) => ({ ...view(t, period.managerId, e), ...(closed && { canEdit: false, editTimeLeftMs: 0 }) }));
});

route("post", "/tenants/:tenantId/bazar", { access: "tenant", summary: "Add a bazar entry", body: bazarSchema }, async ({ t, body }) => {
  const result = await withTenantLock(t.tenantId, async (tx) => {
    const period = await getOpenPeriod(tx, t, body.periodId);
    const privileged = t.isSuper || isManagerOf(t, period);
    if (!privileged && body.shopperId !== t.membership?.id) throw forbidden("You can only add your own bazar");
    if (body.idempotencyKey) {
      const existing = await tx.bazarEntry.findFirst({ where: { tenantId: t.tenantId, idempotencyKey: body.idempotencyKey } });
      if (existing) {
        if (existing.submittedById !== t.user.id) throw badRequest("Duplicate request key");
        return { id: existing.id, duplicate: true };
      }
    }
    await assertShopper(tx, period.id, body.shopperId);
    if (!inPeriodMonth(period, body.purchaseDate)) throw badRequest("Purchase date is outside this month");
    const { items, periodId, purchaseDate, ...data } = body;
    const entry = await tx.bazarEntry.create({
      data: {
        ...data,
        tenantId: t.tenantId,
        periodId,
        purchaseDate: new Date(purchaseDate),
        submittedById: t.user.id,
        total: totalOf(items, body.extraCost),
        items: { create: items },
      },
    });
    await audit(tx, t, { action: "bazar.create", entity: "BazarEntry", entityId: entry.id, after: body });
    await notify(tx, t, "bazar.created", `New bazar entry of ৳${(entry.total / 100).toFixed(2)}`);
    return { id: entry.id, duplicate: false };
  });
  if (!result.duplicate) publish(t.tenantId);
  return result;
});

/** Finds the entry and checks the caller may still change it. */
async function editable(tx: Tx, t: TenantContext, entryId: string) {
  const entry = await tx.bazarEntry.findFirst({ where: { id: entryId, tenantId: t.tenantId }, include: { items: true } });
  if (!entry) throw notFound("Bazar entry");
  const period = await getOpenPeriod(tx, t, entry.periodId);
  const state = editState(t, period.managerId, entry);
  if (!state.canEdit)
    throw forbidden(
      entry.submittedById === t.user.id
        ? "The 48 hour edit window has passed. Ask the manager to change it."
        : "You can only change your own bazar entries",
    );
  if (entry.status === "VOIDED") throw badRequest("This entry was cancelled");
  return { entry, period, privileged: t.isSuper || isManagerOf(t, period) };
}

route("put", "/tenants/:tenantId/bazar/:entryId", { access: "tenant", summary: "Edit a bazar entry", body: bazarSchema }, async ({ t, params, body }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const { entry, period, privileged } = await editable(tx, t, params.entryId!);
    if (body.periodId !== period.id) throw badRequest("An entry cannot move to another month");
    if (!privileged && body.shopperId !== t.membership?.id) throw forbidden("You can only add your own bazar");
    await assertShopper(tx, period.id, body.shopperId);
    if (!inPeriodMonth(period, body.purchaseDate)) throw badRequest("Purchase date is outside this month");
    const { items, periodId, purchaseDate, idempotencyKey, ...data } = body;
    const updated = await tx.bazarEntry.update({
      where: { id: entry.id },
      data: {
        ...data,
        note: data.note ?? null,
        purchaseTime: data.purchaseTime ?? null,
        purchaseDate: new Date(purchaseDate),
        total: totalOf(items, body.extraCost),
        items: { deleteMany: {}, create: items },
      },
      include: { items: true },
    });
    await audit(tx, t, { action: "bazar.update", entity: "BazarEntry", entityId: entry.id, before: entry, after: updated });
    await notify(tx, t, "bazar.updated", "A bazar entry was updated", [updated.shopperId]);
  });
  publish(t.tenantId);
});

route("post", "/tenants/:tenantId/bazar/:entryId/void", { access: "tenant", summary: "Cancel a bazar entry", body: voidSchema }, async ({ t, params, body }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const { entry } = await editable(tx, t, params.entryId!);
    await tx.bazarEntry.update({ where: { id: entry.id }, data: { status: "VOIDED", voidReason: body.reason } });
    await audit(tx, t, { action: "bazar.void", entity: "BazarEntry", entityId: entry.id, before: entry, reason: body.reason });
  });
  publish(t.tenantId);
});
