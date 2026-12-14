import { mealSaveSchema } from "@messmate/validation";
import { db, withTenantLock } from "../db";
import { getManagedPeriod, getPeriod, inPeriodMonth } from "../lib/context";
import { badRequest } from "../lib/errors";
import { audit, publish } from "../lib/events";
import { route } from "../lib/route";

const day = (d: Date) => d.toISOString().slice(0, 10);

route("get", "/tenants/:tenantId/periods/:periodId/meals", { access: "tenant", summary: "Meal grid of a month" }, async ({ t, params }) => {
  const period = await getPeriod(db, t, params.periodId!);
  const [entries, members] = await Promise.all([
    db.mealEntry.findMany({ where: { periodId: period.id }, orderBy: { date: "asc" } }),
    db.periodMember.findMany({ where: { periodId: period.id }, include: { membership: true }, orderBy: { membership: { code: "asc" } } }),
  ]);
  return {
    members: members.map((m) => ({ id: m.membershipId, name: m.membership.name, active: !m.membership.leftAt })),
    entries: entries.map((e) => ({
      membershipId: e.membershipId,
      mealTypeId: e.mealTypeId,
      date: day(e.date),
      quantity: e.quantity,
      weight: e.weight,
    })),
  };
});

route("put", "/tenants/:tenantId/meals", { access: "tenant", summary: "Save one or many meal cells", body: mealSaveSchema }, async ({ t, body }) => {
  const changed = await withTenantLock(t.tenantId, async (tx) => {
    const period = await getManagedPeriod(tx, t, body.periodId);
    const members = new Set((await tx.periodMember.findMany({ where: { periodId: period.id } })).map((m) => m.membershipId));
    const types = new Map((await tx.mealType.findMany({ where: { tenantId: t.tenantId } })).map((m) => [m.id, m]));
    const before: unknown[] = [];
    const after: unknown[] = [];
    for (const e of body.entries) {
      if (!members.has(e.membershipId)) throw badRequest("Member is not part of this month");
      const type = types.get(e.mealTypeId);
      if (!type) throw badRequest("Unknown meal type");
      if (!inPeriodMonth(period, e.date)) throw badRequest(`Date ${e.date} is outside this month`);
      const where = {
        periodId_membershipId_date_mealTypeId: {
          periodId: period.id,
          membershipId: e.membershipId,
          date: new Date(e.date),
          mealTypeId: e.mealTypeId,
        },
      };
      const current = await tx.mealEntry.findUnique({ where });
      if (current?.quantity === e.quantity) continue;
      if (!current && !type.active) throw badRequest(`Meal type "${type.name}" is turned off`);
      await tx.mealEntry.upsert({
        where,
        create: { ...where.periodId_membershipId_date_mealTypeId, tenantId: t.tenantId, quantity: e.quantity, weight: type.weight },
        update: { quantity: e.quantity },
      });
      before.push(current && { membershipId: e.membershipId, date: e.date, quantity: current.quantity });
      after.push({ membershipId: e.membershipId, date: e.date, quantity: e.quantity });
    }
    if (after.length) await audit(tx, t, { action: "meal.save", entity: "MealEntry", entityId: period.id, before, after });
    return after.length;
  });
  if (changed) publish(t.tenantId);
  return { changed };
});
