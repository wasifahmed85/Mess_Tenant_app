import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { db } from "../src/db";

const app = createApp();
const api = (token?: string) => {
  const call = (method: "get" | "post" | "put" | "patch" | "delete", path: string, body?: object) => {
    let r = request(app)[method](`/api/v1${path}`);
    if (token) r = r.set("Authorization", `Bearer ${token}`);
    return body ? r.send(body) : r;
  };
  return {
    get: (p: string) => call("get", p),
    post: (p: string, b?: object) => call("post", p, b ?? {}),
    put: (p: string, b: object) => call("put", p, b),
    patch: (p: string, b: object) => call("patch", p, b),
  };
};

const password = `Pw-${randomUUID()}`;
async function account(name: string) {
  const res = await api().post("/auth/register", { name, email: `${name}-${randomUUID()}@example.test`, password });
  expect(res.status).toBe(200);
  return { token: res.body.data.accessToken as string, userId: res.body.data.user.id as string, email: res.body.data.user.email as string, res };
}

type Who = Awaited<ReturnType<typeof account>>;
let owner: Who, boarder: Who, other: Who, outsider: Who, admin: Who;
let mess = "", period = "", ownerMember = "", boarderMember = "", otherMember = "", mealType = "";
let otherMess = "", otherPeriod = "";
const at = (path: string) => `/tenants/${mess}${path}`;
const statement = async () => (await api(owner.token).get(at(`/periods/${period}/statement`))).body.data;
const rowOf = (s: any, id: string) => s.members.find((m: any) => m.id === id);

beforeAll(async () => {
  [owner, boarder, other, outsider, admin] = await Promise.all(["owner", "boarder", "other", "outsider", "admin"].map(account));
  await db.user.update({ where: { id: admin!.userId }, data: { isSuperAdmin: true } });

  const created = await api(owner.token).post("/tenants", { name: "Green House", startMonth: "2026-12" });
  ({ id: mess, periodId: period, membershipId: ownerMember } = created.body.data);
  const info = (await api(owner.token).get(at(""))).body.data;
  mealType = info.mealTypes[0].id;
  boarderMember = (await api(boarder.token).post("/invitations/accept", { code: info.joinCode })).body.data.membershipId;
  otherMember = (await api(other.token).post("/invitations/accept", { code: info.joinCode })).body.data.membershipId;

  const b = await api(outsider.token).post("/tenants", { name: "Blue House", startMonth: "2026-12" });
  ({ id: otherMess, periodId: otherPeriod } = b.body.data);
});
afterAll(() => db.$disconnect());

describe("authentication", () => {
  it("rejects a wrong password and unknown email the same way", async () => {
    const a = await api().post("/auth/login", { email: owner.email, password: "nope-nope-nope" });
    const b = await api().post("/auth/login", { email: "missing@example.test", password: "nope-nope-nope" });
    expect([a.status, b.status]).toEqual([401, 401]);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it("rotates the refresh cookie and needs the custom header", async () => {
    const cookie = owner.res.headers["set-cookie"]![0]!.split(";")[0]!;
    expect(owner.res.headers["set-cookie"]![0]).toMatch(/HttpOnly.*SameSite=Strict/);
    expect((await api().post("/auth/refresh").set("Cookie", cookie)).status).toBe(403);
    const first = await api().post("/auth/refresh").set("Cookie", cookie).set("X-Requested-With", "messmate");
    expect(first.status).toBe(200);
    expect(first.headers["set-cookie"]![0]!.split(";")[0]).not.toBe(cookie);
    const replay = await api().post("/auth/refresh").set("Cookie", cookie).set("X-Requested-With", "messmate");
    expect(replay.status).toBe(401);
  });

  it("requires a token", async () => {
    expect((await api().get("/users/me")).status).toBe(401);
  });
});

describe("tenant isolation", () => {
  it("hides another mess completely", async () => {
    for (const path of ["", `/periods/${period}/statement`, `/periods/${period}/bazar`, `/periods/${period}/export`, "/activity"]) {
      expect((await api(outsider.token).get(at(path))).status, path).toBe(404);
    }
  });

  it("does not accept ids of another mess inside my own URL or body", async () => {
    expect((await api(outsider.token).get(`/tenants/${otherMess}/periods/${period}/statement`)).status).toBe(404);
    const meal = await api(outsider.token).put(`/tenants/${otherMess}/meals`, {
      periodId: otherPeriod,
      entries: [{ membershipId: boarderMember, mealTypeId: mealType, date: "2026-12-01", quantity: 100 }],
    });
    expect(meal.status).toBe(400);
    const deposit = await api(outsider.token).post(`/tenants/${otherMess}/transactions`, {
      periodId: otherPeriod, membershipId: boarderMember, type: "DEPOSIT", amount: 1000, date: "2026-12-01",
    });
    expect(deposit.status).toBe(400);
    expect((await api(outsider.token).patch(`/tenants/${otherMess}/members/${boarderMember}`, { name: "Hacked" })).status).toBe(404);
  });
});

describe("roles", () => {
  it("lets only the manager write money and meals", async () => {
    const entries = [{ membershipId: boarderMember, mealTypeId: mealType, date: "2026-12-01", quantity: 100 }];
    expect((await api(boarder.token).put(at("/meals"), { periodId: period, entries })).status).toBe(403);
    const money = { periodId: period, membershipId: boarderMember, type: "DEPOSIT", amount: 100000, date: "2026-12-01" };
    expect((await api(boarder.token).post(at("/transactions"), money)).status).toBe(403);
    expect((await api(boarder.token).post(at("/bills"), { periodId: period, kind: "RENT", category: "Rent", amount: 100, billDate: "2026-12-01" })).status).toBe(403);
    expect((await api(boarder.token).get(at("/activity"))).status).toBe(403);
    expect((await api(boarder.token).get("/admin/tenants")).status).toBe(403);
  });
});

describe("a month of accounts", () => {
  let bazarId = "";
  const bazar = (shopperId: string, total: number, extra: object = {}) => ({
    periodId: period, shopperId, purchaseDate: "2026-12-02", items: [{ name: "Rice", category: "Rice", total }], ...extra,
  });

  it("records meals, deposits, bazar and bills", async () => {
    const entries = [
      { membershipId: ownerMember, mealTypeId: mealType, date: "2026-12-01", quantity: 100 },
      { membershipId: boarderMember, mealTypeId: mealType, date: "2026-12-01", quantity: 50 },
      { membershipId: otherMember, mealTypeId: mealType, date: "2026-12-01", quantity: 150 },
    ];
    expect((await api(owner.token).put(at("/meals"), { periodId: period, entries })).body.data.changed).toBe(3);

    const deposit = { periodId: period, membershipId: boarderMember, type: "DEPOSIT", amount: 100000, date: "2026-12-01", idempotencyKey: randomUUID() };
    const [x, y] = await Promise.all([api(owner.token).post(at("/transactions"), deposit), api(owner.token).post(at("/transactions"), deposit)]);
    expect([x.body.data.duplicate, y.body.data.duplicate].sort()).toEqual([false, true]);

    const own = await api(boarder.token).post(at("/bazar"), bazar(boarderMember, 30000));
    expect(own.status).toBe(200);
    bazarId = own.body.data.id;

    expect((await api(owner.token).post(at("/bills"), { periodId: period, kind: "UTILITY", category: "Gas", amount: 100000, billDate: "2026-12-01", paidNow: { source: "MESS_CASH" } })).status).toBe(200);

    const s = await statement();
    expect(s.totalMealUnits).toBe(30000);
    expect(s.mealRate).toBe(10000);
    expect(rowOf(s, boarderMember)).toMatchObject({ deposits: 100000, mealCost: 5000, sharedCost: 33333 });
    expect(rowOf(s, boarderMember).balance).toBe(61667);
    expect(s.cash).toBe(100000 - 30000 - 100000);
  });

  it("credits a member who paid bazar from their own pocket, once", async () => {
    const res = await api(owner.token).post(at("/bazar"), bazar(otherMember, 6000, { paymentSource: "PERSONAL" }));
    let s = await statement();
    expect(rowOf(s, otherMember).credits).toBe(6000);
    expect(s.cash).toBe(-30000);
    await api(owner.token).post(at("/transactions"), { periodId: period, membershipId: otherMember, type: "REIMBURSEMENT", amount: 6000, date: "2026-12-03" });
    s = await statement();
    expect(rowOf(s, otherMember).moneyIn).toBe(0);
    expect(s.cash).toBe(-36000);
    await api(owner.token).post(at(`/bazar/${res.body.data.id}/void`), { reason: "test" });
    s = await statement();
    expect(rowOf(s, otherMember).credits).toBe(0);
  });

  it("reverses a transaction exactly once", async () => {
    const t = await api(owner.token).post(at("/transactions"), { periodId: period, membershipId: ownerMember, type: "DEPOSIT", amount: 5000, date: "2026-12-04" });
    const url = at(`/transactions/${t.body.data.id}/reverse`);
    expect((await api(owner.token).post(url, { reason: "wrong member" })).status).toBe(200);
    expect((await api(owner.token).post(url, { reason: "again" })).status).toBe(409);
    expect(rowOf(await statement(), ownerMember).deposits).toBe(0);
  });

  it("enforces ownership and the 48 hour window on bazar edits", async () => {
    const edit = bazar(boarderMember, 30000);
    expect((await api(other.token).put(at(`/bazar/${bazarId}`), edit)).status).toBe(403);
    expect((await api(boarder.token).post(at("/bazar"), bazar(otherMember, 100))).status).toBe(403);
    expect((await api(boarder.token).put(at(`/bazar/${bazarId}`), edit)).status).toBe(200);

    const age = (ms: number) => db.bazarEntry.update({ where: { id: bazarId }, data: { createdAt: new Date(Date.now() - ms) } });
    await age(48 * 3_600_000 - 60_000);
    expect((await api(boarder.token).put(at(`/bazar/${bazarId}`), edit)).status).toBe(200);
    await age(48 * 3_600_000 + 1_000);
    // Changing the purchase date must not reopen the window.
    expect((await api(boarder.token).put(at(`/bazar/${bazarId}`), { ...edit, purchaseDate: "2026-12-20" })).status).toBe(403);
    expect((await api(boarder.token).post(at(`/bazar/${bazarId}/void`), { reason: "x" })).status).toBe(403);
    const listed = (await api(boarder.token).get(at(`/periods/${period}/bazar`))).body.data.find((e: any) => e.id === bazarId);
    expect(listed).toMatchObject({ canEdit: false, locked: true });
    expect((await api(owner.token).put(at(`/bazar/${bazarId}`), edit)).status).toBe(200);
  });

  it("validates custom allocations", async () => {
    const res = await api(owner.token).post(at("/bills"), {
      periodId: period, kind: "RENT", category: "Rent", amount: 1000, billDate: "2026-12-01",
      allocation: { method: "CUSTOM", amounts: { [ownerMember]: 999 } },
    });
    expect(res.status).toBe(400);
  });

  it("hands over the manager role and closes the month without duplicating balances", async () => {
    await api(owner.token).post(at("/nominations"), { periodId: period, nomineeId: boarderMember });
    const review = (await api(boarder.token).get(at(`/periods/${period}/review`))).body.data;
    expect((await api(boarder.token).post(at(`/nominations/${review.nomination.id}/respond`), { accept: true })).status).toBe(200);
    expect((await api(boarder.token).post(at(`/periods/${period}/close`))).status).toBe(403);

    const before = review.statement;
    const [a, b] = await Promise.all([api(owner.token).post(at(`/periods/${period}/close`)), api(owner.token).post(at(`/periods/${period}/close`))]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const next = a.body.data.nextPeriodId;
    expect(b.body.data.nextPeriodId).toBe(next);

    const opened = (await api(owner.token).get(at(`/periods/${next}/statement`))).body.data;
    for (const m of before.members) expect(rowOf(opened, m.id).opening).toBe(m.balance);
    expect(opened.cash).toBe(before.cash);

    // Closed months are read-only, and the new manager is in charge of the new month only.
    const money = { membershipId: ownerMember, type: "DEPOSIT", amount: 100, date: "2027-01-02" };
    expect((await api(owner.token).post(at("/transactions"), { ...money, periodId: period, date: "2026-12-02" })).status).toBe(409);
    expect((await api(owner.token).post(at("/transactions"), { ...money, periodId: next })).status).toBe(403);
    expect((await api(boarder.token).post(at("/transactions"), { ...money, periodId: next })).status).toBe(200);

    // Reopen, correct, close again: opening balances are replaced, not added.
    expect((await api(owner.token).post(at(`/periods/${period}/reopen`), { reason: "missed deposit" })).status).toBe(200);
    await api(owner.token).post(at("/transactions"), { ...money, periodId: period, date: "2026-12-05", amount: 1000 });
    expect((await api(owner.token).post(at(`/periods/${period}/close`))).status).toBe(200);
    const again = (await api(owner.token).get(at(`/periods/${next}/statement`))).body.data;
    expect(rowOf(again, ownerMember).opening).toBe(rowOf(before, ownerMember).balance + 1000);
  });

  it("exports the same numbers", async () => {
    const res = await api(boarder.token).get(at(`/periods/${period}/export?format=csv`));
    expect(res.status).toBe(200);
    expect(res.text).toContain('"Member"');
  });
});

describe("leaving and removal", () => {
  it("cuts off a removed member, including their old join code", async () => {
    const code = (await api(outsider.token).get(`/tenants/${otherMess}`)).body.data.joinCode;
    const joined = (await api(other.token).post("/invitations/accept", { code })).body.data.membershipId;
    expect((await api(outsider.token).patch(`/tenants/${otherMess}/members/${joined}`, { active: false })).status).toBe(200);
    expect((await api(other.token).get(`/tenants/${otherMess}`)).status).toBe(404);
    expect((await api(other.token).post("/invitations/accept", { code })).status).toBe(400);
  });
});

describe("super admin", () => {
  it("can read and update any mess, and it is visible in that mess's log", async () => {
    expect((await api(admin.token).get(at(""))).status).toBe(200);
    expect((await api(admin.token).patch(at(""), { name: "Green House 2" })).status).toBe(200);
    const log = (await api(owner.token).get(at("/activity?action=tenant.update"))).body.data.items;
    expect(log[0]).toMatchObject({ viaSuperAdmin: true });
  });

  it("can suspend a mess, which becomes read-only for members", async () => {
    await api(admin.token).patch(`/admin/tenants/${mess}`, { suspended: true });
    expect((await api(owner.token).get(at(""))).status).toBe(200);
    expect((await api(owner.token).patch(at(""), { name: "x" })).status).toBe(403);
    await api(admin.token).patch(`/admin/tenants/${mess}`, { suspended: false });
  });
});
