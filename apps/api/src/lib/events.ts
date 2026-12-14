import type { Server } from "socket.io";
import type { Tx } from "../db";
import type { TenantContext } from "./context";

let io: Server | null = null;
export const setSocketServer = (server: Server) => {
  io = server;
};

/** Tells connected members of one mess to refetch. Carries no data on purpose. */
export const publish = (tenantId: string) => {
  io?.to(`tenant:${tenantId}`).emit("changed", { tenantId });
};

const clean = (value: unknown) =>
  value === undefined || value === null ? undefined : JSON.parse(JSON.stringify(value));

export const audit = (
  client: Tx,
  t: TenantContext,
  entry: { action: string; entity: string; entityId?: string; before?: unknown; after?: unknown; reason?: string },
) =>
  client.auditLog.create({
    data: {
      tenantId: t.tenantId,
      userId: t.user.id,
      requestId: t.requestId,
      // Marks every change made by a platform super admin, so the mess can see it.
      viaSuperAdmin: t.isSuper,
      ...entry,
      before: clean(entry.before),
      after: clean(entry.after),
    },
  });

/** Creates an in-app notification for members with an account (all, or the listed memberships). */
export async function notify(
  client: Tx,
  t: TenantContext,
  type: string,
  message: string,
  membershipIds?: string[],
) {
  const members = await client.membership.findMany({
    where: { tenantId: t.tenantId, leftAt: null, userId: { not: null }, ...(membershipIds && { id: { in: membershipIds } }) },
    select: { userId: true },
  });
  const data = members
    .filter((m) => m.userId !== t.user.id)
    .map((m) => ({ tenantId: t.tenantId, userId: m.userId!, type, message }));
  if (data.length) await client.notification.createMany({ data });
}
