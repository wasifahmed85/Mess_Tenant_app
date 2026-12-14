import type { Request } from "express";
import type { AccountingPeriod, Membership, Tenant } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { db, Tx } from "../db";
import { conflict, forbidden, notFound, unauthorized } from "./errors";
import { verifyAccessToken } from "./tokens";

export type AuthUser = { id: string; email: string; name: string; isSuperAdmin: boolean };

export type TenantContext = {
  tenantId: string;
  tenant: Tenant;
  user: AuthUser;
  /** Null only for a super admin who is not a member of this mess. */
  membership: Membership | null;
  isSuper: boolean;
  isOwner: boolean;
  requestId: string;
};

export async function requireUser(req: Request): Promise<AuthUser> {
  const header = req.headers.authorization;
  const userId = header?.startsWith("Bearer ") ? verifyAccessToken(header.slice(7)) : null;
  if (!userId) throw unauthorized();
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || user.disabled) throw unauthorized();
  return { id: user.id, email: user.email, name: user.name, isSuperAdmin: user.isSuperAdmin };
}

export async function requireTenant(user: AuthUser, tenantId: string, req: Request): Promise<TenantContext> {
  const tenant = /^[0-9a-f-]{36}$/i.test(tenantId) ? await db.tenant.findUnique({ where: { id: tenantId } }) : null;
  const membership = tenant
    ? await db.membership.findFirst({ where: { tenantId, userId: user.id, leftAt: null } })
    : null;
  // 404, not 403: outsiders must not learn that a mess exists.
  if (!tenant || (!membership && !user.isSuperAdmin)) throw notFound("Workspace");
  if (tenant.suspended && !user.isSuperAdmin && req.method !== "GET")
    throw forbidden("This workspace is suspended and read-only");
  return {
    tenantId,
    tenant,
    user,
    membership,
    isSuper: user.isSuperAdmin,
    isOwner: user.isSuperAdmin || membership?.role === "OWNER",
    requestId: randomUUID(),
  };
}

export const requireOwner = (t: TenantContext) => {
  if (!t.isOwner) throw forbidden("Only the owner can do this");
};

export const isManagerOf = (t: TenantContext, period: Pick<AccountingPeriod, "managerId">) =>
  !!t.membership && t.membership.id === period.managerId;

export type BillKind = "RENT" | "UTILITY" | "BUA" | "OTHER";

/** Manager, or the member assigned to collect that bill kind this month. */
export const canManageBillKind = (
  t: TenantContext,
  period: Pick<AccountingPeriod, "managerId" | "rentAssigneeId" | "buaAssigneeId">,
  kind: BillKind,
) => {
  if (t.isSuper || isManagerOf(t, period)) return true;
  const me = t.membership?.id;
  if (!me) return false;
  if (kind === "RENT") return period.rentAssigneeId === me;
  if (kind === "BUA") return period.buaAssigneeId === me;
  return false;
};

export const requireManager = (t: TenantContext, period: Pick<AccountingPeriod, "managerId">) => {
  if (!t.isSuper && !isManagerOf(t, period)) throw forbidden("Only this month's manager can do this");
};

export const requireBillManager = (
  t: TenantContext,
  period: Pick<AccountingPeriod, "managerId" | "rentAssigneeId" | "buaAssigneeId">,
  kind: BillKind,
) => {
  if (!canManageBillKind(t, period, kind)) {
    throw forbidden(
      kind === "RENT" || kind === "BUA"
        ? `Only this month's manager or the ${kind === "RENT" ? "room rent" : "bua"} collector can do this`
        : "Only this month's manager can do this",
    );
  }
};

/** Loads a period of this mess (and only this mess). */
export async function getPeriod(client: Tx, t: TenantContext, periodId: string) {
  const period = await client.accountingPeriod.findFirst({ where: { id: periodId, tenantId: t.tenantId } });
  if (!period) throw notFound("Accounting month");
  return period;
}

export async function getOpenPeriod(client: Tx, t: TenantContext, periodId: string) {
  const period = await getPeriod(client, t, periodId);
  if (period.status === "CLOSED") throw conflict("This month is closed. Reopen it before making changes.");
  return period;
}

/** Open period that the caller manages. */
export async function getManagedPeriod(client: Tx, t: TenantContext, periodId: string) {
  const period = await getOpenPeriod(client, t, periodId);
  requireManager(t, period);
  return period;
}

/** Open period where the caller may manage bills of this kind. */
export async function getBillManagedPeriod(client: Tx, t: TenantContext, periodId: string, kind: BillKind) {
  const period = await getOpenPeriod(client, t, periodId);
  requireBillManager(t, period, kind);
  return period;
}

export const inPeriodMonth = (period: { year: number; month: number }, date: string) =>
  date.startsWith(`${period.year}-${String(period.month).padStart(2, "0")}-`);
