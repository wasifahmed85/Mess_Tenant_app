import type { AccountingPeriod } from "@prisma/client";
import { allocate, Allocation, ChargeInput, computeStatement, MemberInput, roundHalfUp } from "@messmate/calculation-engine";
import type { Tx } from "../db";

export type StatementRow = ReturnType<typeof computeStatement>["members"][number] & {
  name: string;
  code: number;
  room: string | null;
  meals: number;
  bazarSpent: number;
};

/** Reads everything a month's calculation needs and runs the engine. */
export async function buildStatement(client: Tx, period: AccountingPeriod, rounding: "PREVIEW" | "FINAL") {
  const periodId = period.id;
  const [periodMembers, meals, bazar, bills, transactions] = await Promise.all([
    client.periodMember.findMany({
      where: { periodId },
      include: { membership: true },
      orderBy: { membership: { code: "asc" } },
    }),
    client.mealEntry.findMany({ where: { periodId }, select: { membershipId: true, quantity: true, weight: true } }),
    client.bazarEntry.findMany({
      where: { periodId, status: "ACTIVE" },
      select: { shopperId: true, total: true, paymentSource: true },
    }),
    client.bill.findMany({ where: { periodId, status: "ACTIVE" }, include: { payments: true } }),
    client.transaction.findMany({
      where: { periodId },
      select: { membershipId: true, type: true, effect: true, cashEffect: true, reverses: { select: { type: true } } },
    }),
  ]);

  const members = new Map<string, MemberInput & { bazarSpent: number }>(
    periodMembers.map((p) => [
      p.membershipId,
      {
        id: p.membershipId,
        opening: p.openingBalance,
        deposits: 0,
        credits: 0,
        debits: 0,
        adjustments: 0,
        mealUnits: 0,
        sharesBills: p.sharesBills,
        bazarSpent: 0,
      },
    ]),
  );

  for (const meal of meals) {
    const m = members.get(meal.membershipId);
    if (m) m.mealUnits += meal.quantity * meal.weight;
  }

  let cash = period.openingCash;
  for (const t of transactions) {
    cash += t.cashEffect;
    const m = members.get(t.membershipId);
    if (!m) continue;
    // A reversal belongs in the same column as the row it cancels.
    const type = t.type === "REVERSAL" ? t.reverses!.type : t.type;
    if (type === "DEPOSIT") m.deposits += t.effect;
    else if (type === "ADJUSTMENT") m.adjustments += t.effect;
    else m.debits -= t.effect;
  }

  let mealExpense = 0;
  for (const entry of bazar) {
    mealExpense += entry.total;
    const m = members.get(entry.shopperId);
    if (m) m.bazarSpent += entry.total;
    if (entry.paymentSource === "MESS_CASH") cash -= entry.total;
    else if (m) m.credits += entry.total;
  }

  for (const bill of bills) {
    for (const p of bill.payments) {
      if (p.source === "MESS_CASH") cash -= p.amount;
      else {
        const payer = p.payerId ? members.get(p.payerId) : undefined;
        if (payer) payer.credits += p.amount;
      }
    }
  }

  const charges: ChargeInput[] = bills.map((b) => ({
    id: b.id,
    kind: b.kind,
    amount: b.amount,
    allocation: b.allocation as Allocation,
  }));
  const statement = computeStatement({ members: [...members.values()], mealExpense, charges, rounding });

  const info = new Map(periodMembers.map((p) => [p.membershipId, p.membership]));
  const rows: StatementRow[] = statement.members.map((row) => {
    const m = info.get(row.id)!;
    return {
      ...row,
      name: m.name,
      code: m.code,
      room: m.room,
      meals: row.mealUnits / 10000,
      bazarSpent: members.get(row.id)!.bazarSpent,
    };
  });

  return { ...statement, members: rows, cash };
}

export type PeriodStatement = Awaited<ReturnType<typeof buildStatement>>;

/** A closed month is served from its snapshot, so history never changes by itself. */
export const periodStatement = async (client: Tx, period: AccountingPeriod): Promise<PeriodStatement> =>
  period.status === "CLOSED" && period.snapshot
    ? (period.snapshot as unknown as PeriodStatement)
    : buildStatement(client, period, "PREVIEW");

/** Each member's share of one bill, rounded for display. */
export function billShares(amount: number, allocation: Allocation, sharing: string[], all: string[]) {
  const eligible = allocation.method === "EQUAL" && !allocation.memberIds?.length ? sharing : all;
  return Object.fromEntries([...allocate({ amount, allocation }, eligible)].map(([id, f]) => [id, roundHalfUp(f)]));
}
