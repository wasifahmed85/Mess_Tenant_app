import { describe, expect, it } from "vitest";
import {
  AllocationError,
  BAZAR_EDIT_WINDOW_MS,
  computeStatement,
  isWithinBazarEditWindow,
  MemberInput,
  roundPreservingTotal,
  frac,
} from "../src";

const member = (id: string, o: Partial<MemberInput> = {}): MemberInput => ({
  id,
  opening: 0,
  deposits: 0,
  credits: 0,
  debits: 0,
  adjustments: 0,
  mealUnits: 0,
  sharesBills: true,
  ...o,
});

describe("meals", () => {
  it("keeps the rate pending with zero meals instead of dividing by zero", () => {
    const s = computeStatement({ members: [member("a")], mealExpense: 5000, charges: [], rounding: "PREVIEW" });
    expect(s.mealRate).toBeNull();
    expect(s.members[0]!.mealCost).toBe(0);
    expect(s.unallocatedMealExpense).toBe(5000);
    expect(s.totalBalance).toBe(-5000); // the cash is still spent, as in the sheet (L16)
  });

  it("charges half meals proportionally", () => {
    const s = computeStatement({
      members: [member("a", { mealUnits: 5000 }), member("b", { mealUnits: 15000 })],
      mealExpense: 20000,
      charges: [],
      rounding: "FINAL",
    });
    expect(s.members.map((m) => m.mealCost)).toEqual([5000, 15000]);
  });
});

describe("balances", () => {
  it("applies credits, debits and adjustments once", () => {
    const s = computeStatement({
      members: [member("a", { opening: -100, deposits: 1000, credits: 300, debits: 200, adjustments: -50 })],
      mealExpense: 0,
      charges: [],
      rounding: "PREVIEW",
    });
    expect(s.members[0]!.balance).toBe(950);
  });
});

describe("bill allocation", () => {
  const members = [member("a"), member("b"), member("c", { sharesBills: false })];
  const run = (allocation: any, amount = 1001) =>
    computeStatement({
      members,
      mealExpense: 0,
      charges: [{ id: "x", kind: "RENT", amount, allocation }],
      rounding: "FINAL",
    }).members.map((m) => m.shares.RENT);

  it("splits equally among members who share bills, remainder to the earlier member", () => {
    expect(run({ method: "EQUAL" })).toEqual([501, 500, 0]);
  });
  it("supports selected, custom, percentage and weighted splits", () => {
    expect(run({ method: "EQUAL", memberIds: ["c"] })).toEqual([0, 0, 1001]);
    expect(run({ method: "CUSTOM", amounts: { a: 1, b: 1000 } })).toEqual([1, 1000, 0]);
    expect(run({ method: "PERCENTAGE", basisPoints: { a: 2500, c: 7500 } })).toEqual([250, 0, 751]);
    expect(run({ method: "WEIGHTED", weights: { a: 1, b: 3 } }, 1000)).toEqual([250, 750, 0]);
  });
  it("rejects allocations that do not add up", () => {
    expect(() => run({ method: "CUSTOM", amounts: { a: 1 } })).toThrow(AllocationError);
    expect(() => run({ method: "PERCENTAGE", basisPoints: { a: 9999 } })).toThrow(AllocationError);
    expect(() => run({ method: "CUSTOM", amounts: { zz: 1001 } })).toThrow(AllocationError);
  });
  it("largest remainder always preserves the total", () => {
    const parts = roundPreservingTotal([frac(100, 3), frac(100, 3), frac(100, 3)]);
    expect(parts).toEqual([34, 33, 33]);
  });
});

describe("48 hour bazar window", () => {
  const created = new Date("2026-12-01T10:00:00Z");
  const after = (ms: number) => new Date(created.getTime() + ms);
  it("is open at exactly 48h and locked 1ms later", () => {
    expect(isWithinBazarEditWindow(created, after(BAZAR_EDIT_WINDOW_MS))).toBe(true);
    expect(isWithinBazarEditWindow(created, after(BAZAR_EDIT_WINDOW_MS + 1))).toBe(false);
  });
});
