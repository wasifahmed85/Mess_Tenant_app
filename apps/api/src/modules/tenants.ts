import { z } from "zod";
import {
  appointSchema,
  billAssigneesSchema,
  createTenantSchema,
  joinSchema,
  mealTypeSchema,
  memberSchema,
  memberUpdateSchema,
  transferOwnerSchema,
  updateTenantSchema,
} from "@messmate/validation";
import { db, Tx, withTenantLock } from "../db";
import { getOpenPeriod, getPeriod, requireOwner, TenantContext, isManagerOf, requireManager } from "../lib/context";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { audit, notify, publish } from "../lib/events";
import { route } from "../lib/route";
import { dhakaDate, hashToken, joinCode, randomToken } from "../lib/tokens";
import { buildStatement } from "../services/statement";

const latestPeriod = (client: Tx, tenantId: string) =>
  client.accountingPeriod.findFirst({ where: { tenantId }, orderBy: [{ year: "desc" }, { month: "desc" }] });

/** Manager of any month that is still open may add and invite members. */
async function requireMemberAdmin(client: Tx, t: TenantContext) {
  if (t.isOwner) return;
  const open = await client.accountingPeriod.findMany({ where: { tenantId: t.tenantId, status: { not: "CLOSED" } } });
  if (!open.some((p) => isManagerOf(t, p))) throw forbidden("Only the owner or manager can manage members");
}

/** Puts a member into every month that is not closed yet. */
async function enrol(client: Tx, tenantId: string, membershipId: string, openingBalance = 0) {
  const open = await client.accountingPeriod.findMany({
    where: { tenantId, status: { not: "CLOSED" } },
    orderBy: [{ year: "asc" }, { month: "asc" }],
  });
  for (const [i, period] of open.entries()) {
    await client.periodMember.upsert({
      where: { periodId_membershipId: { periodId: period.id, membershipId } },
      create: { periodId: period.id, membershipId, tenantId, openingBalance: i === 0 ? openingBalance : 0 },
      update: {},
    });
  }
}

async function addMember(
  client: Tx,
  tenantId: string,
  data: { name: string; phone?: string; room?: string; userId?: string; role?: "OWNER" | "MEMBER" },
  openingBalance = 0,
) {
  const last = await client.membership.aggregate({ where: { tenantId }, _max: { code: true } });
  const member = await client.membership.create({ data: { ...data, tenantId, code: (last._max.code ?? 0) + 1 } });
  await enrol(client, tenantId, member.id, openingBalance);
  return member;
}

route(
  "post",
  "/tenants",
  {
    access: "user",
    summary: "Create a mess; the creator becomes owner and first manager",
    body: createTenantSchema.extend({ startMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() }),
  },
  async ({ user, body }) => {
    const [year, month] = (body.startMonth ?? dhakaDate().slice(0, 7)).split("-").map(Number) as [number, number];
    const profile = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    return db.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({ data: { name: body.name, address: body.address, joinCode: joinCode() } });
      await tx.mealType.create({ data: { tenantId: tenant.id, name: "Meal", weight: 100 } });
      const owner = await tx.membership.create({
        data: { tenantId: tenant.id, userId: user.id, name: user.name, phone: profile.phone, role: "OWNER", code: 1 },
      });
      const period = await tx.accountingPeriod.create({ data: { tenantId: tenant.id, year, month, managerId: owner.id } });
      await tx.periodMember.create({ data: { periodId: period.id, membershipId: owner.id, tenantId: tenant.id } });
      await tx.managerAssignment.create({
        data: { tenantId: tenant.id, periodId: period.id, membershipId: owner.id, assignedById: user.id },
      });
      await tx.auditLog.create({ data: { tenantId: tenant.id, userId: user.id, action: "tenant.create", entity: "Tenant", entityId: tenant.id } });
      return { id: tenant.id, name: tenant.name, membershipId: owner.id, periodId: period.id };
    });
  },
);

route("post", "/invitations/accept", { access: "user", summary: "Join with a join code or invitation token", body: joinSchema }, async ({ user, body }) => {
  const invite = await db.invitation.findUnique({ where: { tokenHash: hashToken(body.code) } });
  if (invite && (invite.usedAt || invite.expiresAt < new Date())) throw badRequest("This invitation has expired");
  const tenant = invite
    ? await db.tenant.findUnique({ where: { id: invite.tenantId } })
    : await db.tenant.findUnique({ where: { joinCode: body.code.toUpperCase() } });
  if (!tenant || tenant.suspended) throw badRequest("Invalid join code or invitation");

  const result = await withTenantLock(tenant.id, async (tx) => {
    const existing = await tx.membership.findFirst({ where: { tenantId: tenant.id, userId: user.id } });
    if (existing && !existing.leftAt) return existing;
    let member;
    if (invite) {
      const claimed = await tx.invitation.updateMany({ where: { id: invite.id, usedAt: null }, data: { usedAt: new Date() } });
      if (!claimed.count) throw badRequest("This invitation has already been used");
    }
    if (existing) {
      member = await tx.membership.update({ where: { id: existing.id }, data: { leftAt: null, role: "MEMBER" } });
      await enrol(tx, tenant.id, member.id);
    } else if (invite?.membershipId) {
      const claim = await tx.membership.updateMany({ where: { id: invite.membershipId, userId: null }, data: { userId: user.id } });
      if (!claim.count) throw conflict("This member profile already belongs to someone");
      member = await tx.membership.findUniqueOrThrow({ where: { id: invite.membershipId } });
    } else {
      member = await addMember(tx, tenant.id, { name: user.name, userId: user.id });
    }
    await tx.auditLog.create({ data: { tenantId: tenant.id, userId: user.id, action: "member.join", entity: "Membership", entityId: member.id } });
    const managers = await tx.membership.findMany({ where: { tenantId: tenant.id, role: "OWNER", userId: { not: null } } });
    await tx.notification.createMany({
      data: managers.filter((m) => m.userId !== user.id).map((m) => ({ tenantId: tenant.id, userId: m.userId!, type: "member.joined", message: `${user.name} joined the mess` })),
    });
    return member;
  });
  publish(tenant.id);
  return { id: tenant.id, name: tenant.name, membershipId: result.id };
});

route("get", "/tenants/:tenantId", { access: "tenant", summary: "Workspace, months, members, meal types" }, async ({ t }) => {
  const [periods, members, mealTypes] = await Promise.all([
    db.accountingPeriod.findMany({
      where: { tenantId: t.tenantId },
      orderBy: [{ year: "desc" }, { month: "desc" }],
      select: {
        id: true,
        year: true,
        month: true,
        status: true,
        managerId: true,
        rentAssigneeId: true,
        buaAssigneeId: true,
        closedAt: true,
      },
    }),
    db.membership.findMany({ where: { tenantId: t.tenantId }, orderBy: { code: "asc" } }),
    db.mealType.findMany({ where: { tenantId: t.tenantId }, orderBy: [{ sort: "asc" }, { name: "asc" }] }),
  ]);
  const seeCode = t.isOwner || periods.some((p) => p.status !== "CLOSED" && isManagerOf(t, p));
  return {
    id: t.tenantId,
    name: t.tenant.name,
    address: t.tenant.address,
    suspended: t.tenant.suspended,
    joinCode: seeCode ? t.tenant.joinCode : null,
    me: { membershipId: t.membership?.id ?? null, isOwner: t.isOwner, isSuperAdmin: t.isSuper },
    periods,
    mealTypes,
    members: members.map((m) => ({
      id: m.id,
      name: m.name,
      code: m.code,
      room: m.room,
      phone: m.phone,
      role: m.role,
      joinedAt: m.joinedAt,
      leftAt: m.leftAt,
      hasAccount: !!m.userId,
    })),
  };
});

route("patch", "/tenants/:tenantId", { access: "tenant", summary: "Workspace settings", body: updateTenantSchema }, async ({ t, body }) => {
  requireOwner(t);
  await db.$transaction(async (tx) => {
    await tx.tenant.update({
      where: { id: t.tenantId },
      data: { name: body.name, address: body.address, joinCode: body.regenerateJoinCode ? joinCode() : undefined },
    });
    await audit(tx, t, {
      action: "tenant.update",
      entity: "Tenant",
      entityId: t.tenantId,
      before: { name: t.tenant.name, address: t.tenant.address },
      after: body,
    });
  });
  publish(t.tenantId);
});

route("post", "/tenants/:tenantId/members", { access: "tenant", summary: "Add a boarder (account not required)", body: memberSchema }, async ({ t, body }) => {
  const member = await withTenantLock(t.tenantId, async (tx) => {
    await requireMemberAdmin(tx, t);
    const { openingBalance, ...data } = body;
    const created = await addMember(tx, t.tenantId, data, openingBalance);
    await audit(tx, t, { action: "member.create", entity: "Membership", entityId: created.id, after: body });
    await notify(tx, t, "member.joined", `${created.name} was added to the mess`);
    return created;
  });
  publish(t.tenantId);
  return { id: member.id };
});

route("patch", "/tenants/:tenantId/members/:membershipId", { access: "tenant", summary: "Edit, deactivate or set opening balance", body: memberUpdateSchema }, async ({ t, params, body }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const member = await tx.membership.findFirst({ where: { id: params.membershipId, tenantId: t.tenantId } });
    if (!member) throw notFound("Member");
    const { active, openingBalance, sharesBills, periodId, ...profile } = body;
    const selfOnly = member.id === t.membership?.id && active === undefined && openingBalance === undefined && sharesBills === undefined;
    if (!selfOnly) await requireMemberAdmin(tx, t);

    if (openingBalance !== undefined || sharesBills !== undefined) {
      if (!periodId) throw badRequest("periodId is required");
      const period = await getOpenPeriod(tx, t, periodId);
      if (!t.isSuper && !isManagerOf(t, period)) throw forbidden("Only this month's manager can change this");
      if (openingBalance !== undefined) {
        const earlier = await tx.accountingPeriod.count({
          where: {
            tenantId: t.tenantId,
            status: "CLOSED",
            OR: [{ year: { lt: period.year } }, { year: period.year, month: { lt: period.month } }],
          },
        });
        if (earlier) throw conflict("Opening balances are carried from the previous month. Record an adjustment instead.");
      }
      const row = await tx.periodMember.update({
        where: { periodId_membershipId: { periodId, membershipId: member.id } },
        data: { openingBalance, sharesBills },
      });
      await audit(tx, t, { action: "member.period", entity: "PeriodMember", entityId: member.id, after: row });
    }

    if (active === false && member.role === "OWNER") throw conflict("Transfer ownership before removing the owner");
    if (active === false) {
      const managing = await tx.accountingPeriod.count({ where: { tenantId: t.tenantId, status: { not: "CLOSED" }, managerId: member.id } });
      if (managing) throw conflict("Appoint another manager before removing this member");
    }
    const updated = await tx.membership.update({
      where: { id: member.id },
      data: { ...profile, leftAt: active === undefined ? undefined : active ? null : new Date() },
    });
    if (active === true) await enrol(tx, t.tenantId, member.id);
    // A removed person may still know the join code, so it stops working.
    if (active === false) await tx.tenant.update({ where: { id: t.tenantId }, data: { joinCode: joinCode() } });
    await audit(tx, t, { action: active === false ? "member.remove" : "member.update", entity: "Membership", entityId: member.id, before: member, after: updated });
  });
  publish(t.tenantId);
});

route("post", "/tenants/:tenantId/leave", { access: "tenant", summary: "Leave the mess once dues are settled" }, async ({ t }) => {
  const me = t.membership;
  if (!me) throw badRequest("You are not a member of this mess");
  if (me.role === "OWNER") throw conflict("Transfer ownership before leaving");
  await withTenantLock(t.tenantId, async (tx) => {
    const open = await tx.accountingPeriod.findMany({ where: { tenantId: t.tenantId, status: { not: "CLOSED" } } });
    if (open.some((p) => p.managerId === me.id)) throw conflict("Hand over the manager role before leaving");
    for (const period of open) {
      const row = (await buildStatement(tx, period, "PREVIEW")).members.find((m) => m.id === me.id);
      if (row && row.balance < 0) throw conflict("Please clear your outstanding amount before leaving");
    }
    await tx.membership.update({ where: { id: me.id }, data: { leftAt: new Date() } });
    await audit(tx, t, { action: "member.leave", entity: "Membership", entityId: me.id });
  });
  publish(t.tenantId);
});

route("post", "/tenants/:tenantId/invitations", { access: "tenant", summary: "Create a single-use invitation", body: z.object({ membershipId: z.uuid().optional() }) }, async ({ t, body }) => {
  await requireMemberAdmin(db, t);
  if (body.membershipId) {
    const member = await db.membership.findFirst({ where: { id: body.membershipId, tenantId: t.tenantId, userId: null } });
    if (!member) throw notFound("Unclaimed member");
  }
  const token = randomToken();
  const expiresAt = new Date(Date.now() + 7 * 86_400_000);
  await db.invitation.create({
    data: { tenantId: t.tenantId, membershipId: body.membershipId, tokenHash: hashToken(token), expiresAt, createdById: t.user.id },
  });
  await audit(db, t, { action: "invitation.create", entity: "Invitation", after: { membershipId: body.membershipId } });
  return { token, expiresAt };
});

route("post", "/tenants/:tenantId/transfer-ownership", { access: "tenant", summary: "Give ownership to another member", body: transferOwnerSchema }, async ({ t, body }) => {
  requireOwner(t);
  await withTenantLock(t.tenantId, async (tx) => {
    const target = await tx.membership.findFirst({ where: { id: body.membershipId, tenantId: t.tenantId, leftAt: null, userId: { not: null } } });
    if (!target) throw badRequest("The new owner must be an active member with an account");
    await tx.membership.updateMany({ where: { tenantId: t.tenantId, role: "OWNER" }, data: { role: "MEMBER" } });
    await tx.membership.update({ where: { id: target.id }, data: { role: "OWNER" } });
    await audit(tx, t, { action: "tenant.transferOwnership", entity: "Membership", entityId: target.id });
  });
  publish(t.tenantId);
});

route("post", "/tenants/:tenantId/manager", { access: "tenant", summary: "Owner or current manager appoints this month's manager", body: appointSchema }, async ({ t, body }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const period = await getOpenPeriod(tx, t, body.periodId);
    if (!t.isOwner && !t.isSuper) requireManager(t, period);
    const member = await tx.periodMember.findFirst({
      where: { periodId: period.id, membershipId: body.membershipId, membership: { leftAt: null, userId: { not: null } } },
      include: { membership: true },
    });
    if (!member) throw badRequest("Choose an active member with an account");
    await assignManager(tx, t, period.id, member.membershipId);
    await audit(tx, t, { action: "manager.appoint", entity: "AccountingPeriod", entityId: period.id, before: { managerId: period.managerId }, after: { managerId: member.membershipId } });
    await notify(tx, t, "manager.changed", `${member.membership.name} is now the manager`);
  });
  publish(t.tenantId);
});

route("post", "/tenants/:tenantId/bill-assignees", { access: "tenant", summary: "Assign room-rent / bua collectors for a month", body: billAssigneesSchema }, async ({ t, body }) => {
  await withTenantLock(t.tenantId, async (tx) => {
    const period = await getOpenPeriod(tx, t, body.periodId);
    if (!t.isOwner && !t.isSuper) requireManager(t, period);
    const active = await tx.periodMember.findMany({
      where: { periodId: period.id, membership: { leftAt: null } },
      select: { membershipId: true },
    });
    const allowed = new Set(active.map((m) => m.membershipId));
    const check = (id: string | null | undefined, label: string) => {
      if (id === undefined) return;
      if (id === null) return;
      if (!allowed.has(id)) throw badRequest(`${label} must be an active member of this month`);
    };
    check(body.rentAssigneeId, "Room rent collector");
    check(body.buaAssigneeId, "Bua bill collector");
    const before = { rentAssigneeId: period.rentAssigneeId, buaAssigneeId: period.buaAssigneeId };
    const updated = await tx.accountingPeriod.update({
      where: { id: period.id },
      data: {
        ...(body.rentAssigneeId !== undefined && { rentAssigneeId: body.rentAssigneeId }),
        ...(body.buaAssigneeId !== undefined && { buaAssigneeId: body.buaAssigneeId }),
      },
    });
    await audit(tx, t, {
      action: "bill.assignees",
      entity: "AccountingPeriod",
      entityId: period.id,
      before,
      after: { rentAssigneeId: updated.rentAssigneeId, buaAssigneeId: updated.buaAssigneeId },
    });
    const notifyIds = [updated.rentAssigneeId, updated.buaAssigneeId].filter(Boolean) as string[];
    if (notifyIds.length) {
      await notify(tx, t, "bill.assignees", "You were assigned to collect room rent and/or bua bills this month", notifyIds);
    }
  });
  publish(t.tenantId);
});

/** Single place that changes who manages a month; keeps the history consistent. */
export async function assignManager(tx: Tx, t: TenantContext, periodId: string, membershipId: string) {
  await tx.managerAssignment.updateMany({ where: { periodId, endedAt: null }, data: { endedAt: new Date() } });
  await tx.managerAssignment.create({ data: { tenantId: t.tenantId, periodId, membershipId, assignedById: t.user.id } });
  await tx.accountingPeriod.update({ where: { id: periodId }, data: { managerId: membershipId } });
}

route("post", "/tenants/:tenantId/meal-types", { access: "tenant", summary: "Add a meal type", body: mealTypeSchema }, async ({ t, body }) => {
  requireOwner(t);
  if (await db.mealType.findFirst({ where: { tenantId: t.tenantId, name: body.name } })) throw conflict("That meal type already exists");
  const type = await db.mealType.create({ data: { ...body, tenantId: t.tenantId, sort: await db.mealType.count({ where: { tenantId: t.tenantId } }) } });
  await audit(db, t, { action: "mealType.create", entity: "MealType", entityId: type.id, after: type });
  publish(t.tenantId);
  return type;
});

route("patch", "/tenants/:tenantId/meal-types/:typeId", { access: "tenant", summary: "Edit a meal type (affects new entries only)", body: mealTypeSchema.partial() }, async ({ t, params, body }) => {
  requireOwner(t);
  const type = await db.mealType.findFirst({ where: { id: params.typeId, tenantId: t.tenantId } });
  if (!type) throw notFound("Meal type");
  const updated = await db.mealType.update({ where: { id: type.id }, data: body });
  await audit(db, t, { action: "mealType.update", entity: "MealType", entityId: type.id, before: type, after: updated });
  publish(t.tenantId);
});

export { latestPeriod };
