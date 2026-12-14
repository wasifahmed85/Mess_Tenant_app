/** Creates or promotes the platform super admin from SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD. */
import { hash } from "@node-rs/argon2";
import { db } from "../src/db";

const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.SUPER_ADMIN_PASSWORD;
if (!email) throw new Error("Set SUPER_ADMIN_EMAIL (and SUPER_ADMIN_PASSWORD for a new account) in apps/api/.env");

const existing = await db.user.findUnique({ where: { email } });
if (existing) {
  await db.user.update({ where: { email }, data: { isSuperAdmin: true, disabled: false } });
  console.log(`${email} is now a super admin (password unchanged).`);
} else {
  if (!password || password.length < 12) throw new Error("SUPER_ADMIN_PASSWORD must be at least 12 characters");
  await db.user.create({
    data: { email, name: "Super Admin", isSuperAdmin: true, emailVerifiedAt: new Date(), passwordHash: await hash(password) },
  });
  console.log(`Super admin ${email} created.`);
}
await db.$disconnect();
