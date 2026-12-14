import { z } from "zod";
import { db } from "../db";
import { isManagerOf } from "../lib/context";
import { badRequest, forbidden, notFound } from "../lib/errors";
import { route } from "../lib/route";

const PAGE = 30;

async function auditPage(where: object, cursor?: string) {
  const rows = await db.auditLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE + 1,
    ...(cursor && { cursor: { id: cursor }, skip: 1 }),
  });
  const users = await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, name: true } });
  const name = new Map(users.map((u) => [u.id, u.name]));
  return {
    items: rows.slice(0, PAGE).map((r) => ({ ...r, userName: name.get(r.userId) ?? "Unknown" })),
    nextCursor: rows.length > PAGE ? rows[PAGE - 1]!.id : null,
  };
}

route("get", "/tenants/:tenantId/activity", { access: "tenant", summary: "Audit log (owner and managers), ?action=&cursor=" }, async ({ t, query }) => {
  if (!t.isOwner) {
    const open = await db.accountingPeriod.findMany({ where: { tenantId: t.tenantId, status: { not: "CLOSED" } } });
    if (!open.some((p) => isManagerOf(t, p))) throw forbidden("Only the owner or manager can see the activity log");
  }
  return auditPage({ tenantId: t.tenantId, ...(query.action && { action: { startsWith: String(query.action) } }) }, query.cursor && String(query.cursor));
});

/* ───── Notifications ───── */

route("get", "/tenants/:tenantId/notifications", { access: "tenant", summary: "My notifications" }, async ({ t }) => {
  const [items, unread] = await Promise.all([
    db.notification.findMany({ where: { tenantId: t.tenantId, userId: t.user.id }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.notification.count({ where: { tenantId: t.tenantId, userId: t.user.id, readAt: null } }),
  ]);
  return { items, unread };
});

route("post", "/tenants/:tenantId/notifications/read", { access: "tenant", summary: "Mark all read" }, async ({ t }) => {
  await db.notification.updateMany({ where: { tenantId: t.tenantId, userId: t.user.id, readAt: null }, data: { readAt: new Date() } });
});

/* ───── Platform administration ───── */

route("get", "/admin/overview", { access: "superadmin", summary: "Platform totals" }, async () => {
  const [tenants, suspended, users, members, openPeriods] = await Promise.all([
    db.tenant.count(),
    db.tenant.count({ where: { suspended: true } }),
    db.user.count(),
    db.membership.count({ where: { leftAt: null } }),
    db.accountingPeriod.count({ where: { status: { not: "CLOSED" } } }),
  ]);
  return { tenants, suspended, users, members, openPeriods, uptimeSeconds: Math.round(process.uptime()) };
});

route("get", "/admin/tenants", { access: "superadmin", summary: "All messes (?q=)" }, async ({ query }) => {
  const rows = await db.tenant.findMany({
    where: query.q ? { name: { contains: String(query.q), mode: "insensitive" } } : undefined,
    include: { _count: { select: { memberships: true, periods: true } }, memberships: { where: { role: "OWNER" }, include: { user: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    suspended: r.suspended,
    createdAt: r.createdAt,
    members: r._count.memberships,
    months: r._count.periods,
    owner: r.memberships[0]?.user?.email ?? null,
  }));
});

route("patch", "/admin/tenants/:id", { access: "superadmin", summary: "Suspend or restore a mess", body: z.object({ suspended: z.boolean() }) }, async ({ user, params, body }) => {
  if (!(await db.tenant.findUnique({ where: { id: params.id } }))) throw notFound("Workspace");
  await db.tenant.update({ where: { id: params.id }, data: body });
  await db.auditLog.create({ data: { tenantId: params.id, userId: user.id, action: body.suspended ? "tenant.suspend" : "tenant.restore", entity: "Tenant", entityId: params.id, viaSuperAdmin: true } });
});

route("get", "/admin/users", { access: "superadmin", summary: "All accounts (?q=)" }, async ({ query }) => {
  const q = query.q ? String(query.q) : undefined;
  return db.user.findMany({
    where: q ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }] } : undefined,
    select: { id: true, name: true, email: true, phone: true, isSuperAdmin: true, disabled: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
});

route("patch", "/admin/users/:id", { access: "superadmin", summary: "Disable an account or grant super admin", body: z.object({ disabled: z.boolean().optional(), isSuperAdmin: z.boolean().optional() }) }, async ({ user, params, body }) => {
  if (params.id === user.id) throw badRequest("You cannot change your own admin access");
  if (!(await db.user.findUnique({ where: { id: params.id } }))) throw notFound("User");
  await db.user.update({ where: { id: params.id }, data: body });
  if (body.disabled) await db.session.updateMany({ where: { userId: params.id }, data: { revokedAt: new Date() } });
  await db.auditLog.create({ data: { userId: user.id, action: "admin.user", entity: "User", entityId: params.id, after: body, viaSuperAdmin: true } });
});

route("get", "/admin/activity", { access: "superadmin", summary: "Activity across the platform" }, async ({ query }) =>
  auditPage({}, query.cursor ? String(query.cursor) : undefined),
);
