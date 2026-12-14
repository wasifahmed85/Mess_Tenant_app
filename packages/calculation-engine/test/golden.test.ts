import { describe, expect, it } from "vitest";
import { computeStatement, MemberInput, ChargeInput } from "../src";

/**
 * Anonymised copy of the "December 2026" sheet (first 14 days).
 * Expected values are the spreadsheet's own computed cells.
 */
const tk = (n: number) => Math.round(n * 100);
const meals = [11.5, 13, 13, 13, 15, 0, 12.5]; // B57:H57
const past = [125.86, -169.72, 687.22, -592.96, -213.01, 83.52, 343.33]; // K2:K8
const adds = [[2000, 250], [1500, 240, 1000], [2200], [500, 80, 500], [2000, 350], [], [-173, 500, 1000, 2000]]; // L:T
const bills = [1500, 2200, 100, 170, 500, 1050]; // B3:B22
const bazar = [100, 490, 290, 450, 660, 1450, 170, 1025, 120, 255, 540, 230, 650, 110, 880]; // O27:O100

const members: MemberInput[] = meals.map((m, i) => ({
  id: "ABCDEFG"[i]!,
  opening: tk(past[i]!),
  deposits: adds[i]!.reduce((s, v) => s + tk(v), 0),
  credits: 0,
  debits: 0,
  adjustments: 0,
  mealUnits: m * 10000,
  sharesBills: true,
}));
const charges: ChargeInput[] = bills.map((b, i) => ({
  id: `bill${i}`,
  kind: "UTILITY",
  amount: tk(b),
  allocation: { method: "EQUAL" },
}));
const mealExpense = bazar.reduce((s, v) => s + tk(v), 0);
const run = (rounding: "PREVIEW" | "FINAL") => computeStatement({ members, mealExpense, charges, rounding });

describe("December 2026 spreadsheet", () => {
  const s = run("PREVIEW");

  it("matches the totals block (F16:L16)", () => {
    expect(s.totalMealUnits / 10000).toBe(78);
    expect(s.mealExpense).toBe(tk(7420));
    expect(s.totalBills).toBe(tk(5520));
    expect(s.mealRate! / 100).toBeCloseTo(95.12820513, 8);
    expect(s.totalMoneyIn).toBe(tk(14211.24));
    expect(s.totalBalance).toBe(tk(1271.24));
  });

  it("matches every member's money in (G), cost (I) and balance (H)", () => {
    expect(s.members.map((m) => m.moneyIn)).toEqual(
      [2375.86, 2570.28, 2887.22, 487.04, 2136.99, 83.52, 3670.33].map(tk),
    );
    expect(s.members.map((m) => m.totalCost)).toEqual(
      [1882.55, 2025.24, 2025.24, 2025.24, 2215.49, 788.57, 1977.67].map(tk),
    );
    expect(s.members.map((m) => m.balance)).toEqual(
      [493.31, 545.04, 861.98, -1538.2, -78.5, -705.05, 1692.66].map(tk),
    );
  });

  it("FINAL rounding reconciles to the poisha and stays within 1 poisha of the sheet", () => {
    const f = run("FINAL");
    expect(f.members.reduce((a, m) => a + m.mealCost, 0)).toBe(mealExpense);
    expect(f.members.reduce((a, m) => a + m.shares.UTILITY, 0)).toBe(tk(5520));
    expect(f.members.reduce((a, m) => a + m.balance, 0)).toBe(f.totalBalance);
    f.members.forEach((m, i) => expect(Math.abs(m.balance - s.members[i]!.balance)).toBeLessThanOrEqual(1));
  });
});
