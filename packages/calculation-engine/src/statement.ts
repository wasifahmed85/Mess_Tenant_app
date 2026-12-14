import { Fraction, ZERO, add, frac, roundHalfUp, roundPreservingTotal, sub } from "./fraction";

export const BILL_KINDS = ["RENT", "UTILITY", "BUA", "OTHER"] as const;
export type BillKind = (typeof BILL_KINDS)[number];

export type Allocation =
  /** Equal split among `memberIds`, or among every member who shares bills. */
  | { method: "EQUAL"; memberIds?: string[] }
  /** Exact poisha per member; must add up to the bill. */
  | { method: "CUSTOM"; amounts: Record<string, number> }
  /** Basis points per member; must add up to 10000. */
  | { method: "PERCENTAGE"; basisPoints: Record<string, number> }
  /** Proportional to positive integer weights (room / seat based). */
  | { method: "WEIGHTED"; weights: Record<string, number> };

export type ChargeInput = { id: string; kind: BillKind; amount: number; allocation: Allocation };

export type MemberInput = {
  id: string;
  /** All money values are integer poisha. */
  opening: number;
  deposits: number;
  /** Bazar or bills paid from the member's own pocket. */
  credits: number;
  /** Refunds, withdrawals, reimbursements (positive number). */
  debits: number;
  adjustments: number;
  /** Weighted meals in ten-thousandths (quantity in hundredths × weight in hundredths). */
  mealUnits: number;
  sharesBills: boolean;
};

export type StatementInput = {
  /** Order matters only for tie-breaking in FINAL rounding. */
  members: MemberInput[];
  /** Total meal-related expense (bazar), poisha. */
  mealExpense: number;
  charges: ChargeInput[];
  /** PREVIEW rounds like the spreadsheet; FINAL reconciles totals to the poisha. */
  rounding: "PREVIEW" | "FINAL";
};

export type MemberStatement = MemberInput & {
  moneyIn: number;
  mealCost: number;
  shares: Record<BillKind, number>;
  sharedCost: number;
  totalCost: number;
  balance: number;
};

export type Statement = {
  members: MemberStatement[];
  totalMealUnits: number;
  mealExpense: number;
  /** Poisha per one meal; null while there are no meals. */
  mealRate: number | null;
  billTotals: Record<BillKind, number>;
  totalBills: number;
  totalMoneyIn: number;
  totalBalance: number;
  /** Meal expense that could not be charged because nobody has a meal yet. */
  unallocatedMealExpense: number;
};

export class AllocationError extends Error {}

const sumValues = (o: Record<string, number>) => Object.values(o).reduce((s, v) => s + v, 0);

/** Exact share of one bill for every member who has one. */
export function allocate(charge: Pick<ChargeInput, "amount" | "allocation">, eligibleIds: string[]): Map<string, Fraction> {
  const { amount, allocation: a } = charge;
  if (!Number.isInteger(amount) || amount < 0) throw new AllocationError("Bill amount must be a non-negative integer");
  const known = new Set(eligibleIds);
  const assertKnown = (ids: string[]) => {
    for (const id of ids) if (!known.has(id)) throw new AllocationError(`Unknown member in allocation: ${id}`);
  };
  const assertValues = (o: Record<string, number>) => {
    assertKnown(Object.keys(o));
    if (Object.values(o).some((v) => !Number.isInteger(v) || v < 0))
      throw new AllocationError("Allocation values must be non-negative integers");
  };
  const result = new Map<string, Fraction>();
  if (a.method === "EQUAL") {
    const ids = a.memberIds?.length ? [...new Set(a.memberIds)] : eligibleIds;
    assertKnown(ids);
    if (!ids.length) {
      if (amount === 0) return result;
      throw new AllocationError("No members to share this bill");
    }
    for (const id of ids) result.set(id, frac(amount, ids.length));
  } else if (a.method === "CUSTOM") {
    assertValues(a.amounts);
    if (sumValues(a.amounts) !== amount) throw new AllocationError("Custom amounts must add up to the bill total");
    for (const [id, v] of Object.entries(a.amounts)) result.set(id, frac(v));
  } else if (a.method === "PERCENTAGE") {
    assertValues(a.basisPoints);
    if (sumValues(a.basisPoints) !== 10000) throw new AllocationError("Percentages must add up to 100");
    for (const [id, bp] of Object.entries(a.basisPoints)) result.set(id, frac(BigInt(amount) * BigInt(bp), 10000n));
  } else {
    assertValues(a.weights);
    const total = sumValues(a.weights);
    if (total <= 0) throw new AllocationError("Weights must add up to more than zero");
    for (const [id, w] of Object.entries(a.weights)) result.set(id, frac(BigInt(amount) * BigInt(w), total));
  }
  return result;
}

export function computeStatement(input: StatementInput): Statement {
  const { members, mealExpense, charges, rounding } = input;
  const totalMealUnits = members.reduce((s, m) => s + m.mealUnits, 0);
  const sharing = members.filter((m) => m.sharesBills).map((m) => m.id);
  const allIds = members.map((m) => m.id);

  const mealExact = members.map((m) =>
    totalMealUnits > 0 ? frac(BigInt(mealExpense) * BigInt(m.mealUnits), totalMealUnits) : ZERO,
  );

  const shareExact = Object.fromEntries(
    BILL_KINDS.map((k) => [k, members.map(() => ZERO as Fraction)]),
  ) as Record<BillKind, Fraction[]>;
  const billTotals: Record<BillKind, number> = { RENT: 0, UTILITY: 0, BUA: 0, OTHER: 0 };
  const index = new Map(allIds.map((id, i) => [id, i]));

  for (const charge of charges) {
    // Default equal split covers members who share bills; explicit lists may name anyone in the period.
    const a = charge.allocation;
    const eligible = a.method === "EQUAL" && !a.memberIds?.length ? sharing : allIds;
    for (const [id, share] of allocate(charge, eligible)) {
      const i = index.get(id)!;
      shareExact[charge.kind][i] = add(shareExact[charge.kind][i]!, share);
    }
    billTotals[charge.kind] += charge.amount;
  }

  const roundColumn = (col: Fraction[]) => (rounding === "FINAL" ? roundPreservingTotal(col) : col.map(roundHalfUp));
  const mealRounded = roundColumn(mealExact);
  const shareRounded = Object.fromEntries(BILL_KINDS.map((k) => [k, roundColumn(shareExact[k])])) as Record<
    BillKind,
    number[]
  >;

  const results: MemberStatement[] = members.map((m, i) => {
    const moneyIn = m.opening + m.deposits + m.credits + m.adjustments - m.debits;
    const shares = Object.fromEntries(BILL_KINDS.map((k) => [k, shareRounded[k][i]!])) as Record<BillKind, number>;
    const exactCost = BILL_KINDS.reduce((s, k) => add(s, shareExact[k][i]!), mealExact[i]!);
    const sharedCost =
      rounding === "FINAL"
        ? BILL_KINDS.reduce((s, k) => s + shares[k], 0)
        : roundHalfUp(sub(exactCost, mealExact[i]!));
    const totalCost = rounding === "FINAL" ? mealRounded[i]! + sharedCost : roundHalfUp(exactCost);
    const balance = rounding === "FINAL" ? moneyIn - totalCost : roundHalfUp(sub(frac(moneyIn), exactCost));
    return { ...m, moneyIn, mealCost: mealRounded[i]!, shares, sharedCost, totalCost, balance };
  });

  const totalMoneyIn = results.reduce((s, m) => s + m.moneyIn, 0);
  const totalBills = BILL_KINDS.reduce((s, k) => s + billTotals[k], 0);
  const unallocatedMealExpense = totalMealUnits > 0 ? 0 : mealExpense;

  return {
    members: results,
    totalMealUnits,
    mealExpense,
    mealRate: totalMealUnits > 0 ? (mealExpense * 10000) / totalMealUnits : null,
    billTotals,
    totalBills,
    totalMoneyIn,
    // Spreadsheet L16: money in − bazar − shared bills (independent of per-member rounding).
    totalBalance: totalMoneyIn - mealExpense - totalBills,
    unallocatedMealExpense,
  };
}
