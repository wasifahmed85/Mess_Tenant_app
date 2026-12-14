/** Seeds a verified manager login + demo mess for local development. */
import { hash } from "@node-rs/argon2";
import { db } from "../src/db";
import { dhakaDate, joinCode } from "../src/lib/tokens";

const email = (process.env.MANAGER_EMAIL ?? process.env.DEV_TEST_EMAIL)?.trim().toLowerCase();
const password = process.env.MANAGER_PASSWORD ?? process.env.DEV_TEST_PASSWORD;
const messName = process.env.MANAGER_MESS_NAME?.trim() || "Demo Mess";

if (!email) throw new Error("Set MANAGER_EMAIL (or DEV_TEST_EMAIL) in apps/api/.env");
if (!password || password.length < 12) throw new Error("MANAGER_PASSWORD (or DEV_TEST_PASSWORD) must be at least 12 characters");

const passwordHash = await hash(password);
let user = await db.user.findUnique({ where: { email } });
if (user) {
  user = await db.user.update({
    where: { email },
    data: { passwordHash, disabled: false, emailVerifiedAt: user.emailVerifiedAt ?? new Date(), name: user.name || "Demo Manager" },
  });
  console.log(`Manager account updated: ${email}`);
} else {
  user = await db.user.create({
    data: {
      email,
      name: "Demo Manager",
      passwordHash,
      emailVerifiedAt: new Date(),
    },
  });
  console.log(`Manager account created: ${email}`);
}

const owned = await db.membership.findFirst({
  where: { userId: user.id, role: "OWNER", leftAt: null },
  include: { tenant: true },
});

if (owned) {
  const period = await db.accountingPeriod.findFirst({
    where: { tenantId: owned.tenantId, status: { not: "CLOSED" } },
    orderBy: [{ year: "desc" }, { month: "desc" }],
  });
  if (period && period.managerId !== owned.id) {
    await db.$transaction(async (tx) => {
      await tx.managerAssignment.updateMany({ where: { periodId: period.id, endedAt: null }, data: { endedAt: new Date() } });
      await tx.managerAssignment.create({
        data: { tenantId: owned.tenantId, periodId: period.id, membershipId: owned.id, assignedById: user.id },
      });
      await tx.accountingPeriod.update({ where: { id: period.id }, data: { managerId: owned.id } });
    });
    console.log(`Appointed manager of open month in “${owned.tenant.name}”.`);
  } else {
    console.log(`Already owner/manager of “${owned.tenant.name}”.`);
  }
} else {
  const [year, month] = dhakaDate().slice(0, 7).split("-").map(Number) as [number, number];
  const created = await db.$transaction(async (tx) => {
    const tenant = await tx.tenant.create({ data: { name: messName, joinCode: joinCode() } });
    await tx.mealType.create({ data: { tenantId: tenant.id, name: "Meal", weight: 100 } });
    const owner = await tx.membership.create({
      data: { tenantId: tenant.id, userId: user.id, name: user.name, role: "OWNER", code: 1 },
    });
    const period = await tx.accountingPeriod.create({
      data: { tenantId: tenant.id, year, month, managerId: owner.id },
    });
    await tx.periodMember.create({ data: { periodId: period.id, membershipId: owner.id, tenantId: tenant.id } });
    await tx.managerAssignment.create({
      data: { tenantId: tenant.id, periodId: period.id, membershipId: owner.id, assignedById: user.id },
    });
    return { tenant, period, owner };
  });
  console.log(`Demo mess “${created.tenant.name}” created (${created.period.year}-${String(created.period.month).padStart(2, "0")}).`);
}

console.log(`Login: ${email} / (password from .env)`);
await db.$disconnect();
