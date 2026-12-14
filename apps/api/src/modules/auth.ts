import { hash, verify } from "@node-rs/argon2";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { forgotSchema, loginSchema, profileSchema, registerSchema, resetSchema, verifySchema } from "@messmate/validation";
import { db } from "../db";
import { env } from "../env";
import { badRequest, conflict, forbidden, unauthorized } from "../lib/errors";
import { route } from "../lib/route";
import { hashToken, randomToken, signAccessToken } from "../lib/tokens";

const COOKIE = "mm_refresh";
const REFRESH_DAYS = 30;
const cookieOptions = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: env.NODE_ENV === "production",
  path: "/api/v1/auth",
};

/** Native apps keep the refresh token in SecureStore; browsers only ever get the cookie. */
const isNative = (req: Request) => req.headers["x-client"] === "mobile";
const publicUser = (u: { id: string; email: string; name: string; phone: string | null; isSuperAdmin: boolean; emailVerifiedAt: Date | null }) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  phone: u.phone,
  isSuperAdmin: u.isSuperAdmin,
  emailVerified: !!u.emailVerifiedAt,
});

async function startSession(req: Request, res: Response, userId: string, familyId: string = randomUUID()) {
  const token = randomToken();
  await db.session.create({
    data: {
      userId,
      familyId,
      tokenHash: hashToken(token),
      userAgent: req.headers["user-agent"]?.slice(0, 200),
      expiresAt: new Date(Date.now() + REFRESH_DAYS * 86_400_000),
    },
  });
  if (!isNative(req)) res.cookie(COOKIE, token, { ...cookieOptions, maxAge: REFRESH_DAYS * 86_400_000 });
  return { accessToken: signAccessToken(userId), ...(isNative(req) && { refreshToken: token }) };
}

/** Cookie requests must carry a custom header, which a cross-site form cannot send. */
function presentedToken(req: Request): string | undefined {
  if (isNative(req)) return (req.body as { refreshToken?: string })?.refreshToken;
  if (req.headers["x-requested-with"] !== "messmate") throw forbidden("Missing request header");
  return req.cookies?.[COOKIE];
}

/** No mail provider is configured yet; in development the link is printed to the server log. */
async function sendUserToken(userId: string, email: string, purpose: "VERIFY" | "RESET") {
  const token = randomToken();
  await db.userToken.create({
    data: { userId, purpose, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60 * 60_000) },
  });
  if (env.NODE_ENV === "development") {
    const path = purpose === "RESET" ? "reset-password" : "verify-email";
    console.log(`[mail] to ${email}: ${env.origins[0]}/${path}?token=${token}`);
  }
}

async function consumeUserToken(token: string, purpose: string) {
  const record = await db.userToken.findFirst({
    where: { tokenHash: hashToken(token), purpose, usedAt: null, expiresAt: { gt: new Date() } },
  });
  if (!record) throw badRequest("This link is invalid or has expired");
  const claimed = await db.userToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
  if (!claimed.count) throw badRequest("This link has already been used");
  return record.userId;
}

route("post", "/auth/register", { access: "public", summary: "Create an account", body: registerSchema }, async ({ req, res, body }) => {
  if (await db.user.findUnique({ where: { email: body.email } })) throw conflict("This email is already registered");
  const user = await db.user.create({
    data: { email: body.email, name: body.name, phone: body.phone, passwordHash: await hash(body.password) },
  });
  await sendUserToken(user.id, user.email, "VERIFY");
  return { user: publicUser(user), ...(await startSession(req, res, user.id)) };
});

let dummyHash: Promise<string> | undefined;
route("post", "/auth/login", { access: "public", summary: "Sign in", body: loginSchema }, async ({ req, res, body }) => {
  const user = await db.user.findUnique({ where: { email: body.email } });
  // Verify against a dummy hash for unknown emails so timing does not reveal who is registered.
  const ok = await verify(user?.passwordHash ?? (await (dummyHash ??= hash(randomToken()))), body.password);
  if (!user || !ok || user.disabled) throw unauthorized("Wrong email or password");
  return { user: publicUser(user), ...(await startSession(req, res, user.id)) };
});

route("post", "/auth/refresh", { access: "public", summary: "Rotate the refresh token" }, async ({ req, res }) => {
  const token = presentedToken(req);
  const session = token ? await db.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } }) : null;
  if (!session || session.revokedAt || session.expiresAt < new Date() || session.user.disabled) throw unauthorized();
  const claimed = await db.session.updateMany({ where: { id: session.id, rotatedAt: null }, data: { rotatedAt: new Date() } });
  if (!claimed.count) {
    // Two tabs refreshing at once is normal; an old token coming back later means it was copied.
    const rotatedAt = session.rotatedAt?.getTime() ?? Date.now();
    if (Date.now() - rotatedAt > 10_000)
      await db.session.updateMany({ where: { familyId: session.familyId }, data: { revokedAt: new Date() } });
    throw unauthorized();
  }
  return { user: publicUser(session.user), ...(await startSession(req, res, session.userId, session.familyId)) };
});

route("post", "/auth/logout", { access: "public", summary: "Sign out this device" }, async ({ req, res }) => {
  const token = presentedToken(req);
  const session = token ? await db.session.findUnique({ where: { tokenHash: hashToken(token) } }) : null;
  if (session) await db.session.updateMany({ where: { familyId: session.familyId }, data: { revokedAt: new Date() } });
  res.clearCookie(COOKIE, cookieOptions);
});

route("post", "/auth/forgot-password", { access: "public", summary: "Email a reset link", body: forgotSchema }, async ({ body }) => {
  const user = await db.user.findUnique({ where: { email: body.email } });
  if (user && !user.disabled) await sendUserToken(user.id, user.email, "RESET");
  return { message: "If that email is registered, a reset link has been sent" };
});

route("post", "/auth/reset-password", { access: "public", summary: "Set a new password", body: resetSchema }, async ({ body }) => {
  const userId = await consumeUserToken(body.token, "RESET");
  await db.user.update({ where: { id: userId }, data: { passwordHash: await hash(body.password) } });
  await db.session.updateMany({ where: { userId }, data: { revokedAt: new Date() } });
});

route("post", "/auth/verify-email", { access: "public", summary: "Verify email", body: verifySchema }, async ({ body }) => {
  const userId = await consumeUserToken(body.token, "VERIFY");
  await db.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
});

route("get", "/users/me", { access: "user", summary: "Profile and workspaces" }, async ({ user }) => {
  const record = await db.user.findUniqueOrThrow({
    where: { id: user.id },
    include: { memberships: { where: { leftAt: null }, include: { tenant: true }, orderBy: { joinedAt: "asc" } } },
  });
  return {
    user: publicUser(record),
    workspaces: record.memberships.map((m) => ({ id: m.tenantId, name: m.tenant.name, membershipId: m.id, role: m.role })),
  };
});

route("patch", "/users/me", { access: "user", summary: "Update profile or password", body: profileSchema }, async ({ user, body }) => {
  const record = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  let passwordHash: string | undefined;
  if (body.newPassword) {
    if (!body.currentPassword || !(await verify(record.passwordHash, body.currentPassword)))
      throw badRequest("Current password is wrong");
    passwordHash = await hash(body.newPassword);
  }
  const updated = await db.user.update({ where: { id: user.id }, data: { name: body.name, phone: body.phone, passwordHash } });
  return publicUser(updated);
});

route("get", "/users/me/sessions", { access: "user", summary: "Signed-in devices" }, async ({ user }) =>
  db.session.findMany({
    where: { userId: user.id, rotatedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, userAgent: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  }),
);

route("delete", "/users/me/sessions/:sessionId", { access: "user", summary: "Sign out a device" }, async ({ user, params }) => {
  await db.session.updateMany({ where: { id: params.sessionId, userId: user.id }, data: { revokedAt: new Date() } });
});
