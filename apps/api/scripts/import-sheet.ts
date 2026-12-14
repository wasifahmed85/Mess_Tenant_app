/**
 * Imports one month from the original spreadsheet layout (exported as .xlsx) into a new mess,
 * then compares every calculated balance with the spreadsheet's own cells.
 *
 *   pnpm import:sheet -- <file.xlsx> <owner-email> "<mess name>" [owner's name in the sheet]
 */
import ExcelJS from "exceljs";
import { db } from "../src/db";
import { joinCode } from "../src/lib/tokens";
import { buildStatement } from "../src/services/statement";

const [file, email, messName, myName] = process.argv.slice(2).filter((a) => a !== "--");
if (!file || !email || !messName) throw new Error('Usage: import:sheet -- <file.xlsx> <owner-email> "<mess name>" [your name in sheet]');

const owner = await db.user.findUnique({ where: { email: email.toLowerCase() } });
if (!owner) throw new Error(`No account for ${email}. Register in the app first.`);

const book = new ExcelJS.Workbook();
await book.xlsx.readFile(file);
const sheet = book.worksheets[0]!;

const value = (ref: string): unknown => {
  const v = sheet.getCell(ref).value as any;
  return v && typeof v === "object" && !(v instanceof Date) ? (v.result ?? v.richText?.map((r: any) => r.text).join("") ?? null) : v;
};
const num = (ref: string) => (typeof value(ref) === "number" ? (value(ref) as number) : null);
const str = (ref: string) => String(value(ref) ?? "").trim();
const date = (ref: string) => (value(ref) instanceof Date ? (value(ref) as Date) : null);
const poisha = (n: number) => Math.round(n * 100);

/* Members: names in F2 downwards until the TOTAL row; meal columns are matched by name. */
const members: { row: number; name: string; column: string }[] = [];
for (let row = 2; row <= 40 && str(`F${row}`) && str(`F${row}`).toUpperCase() !== "TOTAL"; row++) {
  const name = str(`F${row}`);
  const column = "BCDEFGHI".split("").find((c) => str(`${c}25`).toLowerCase() === name.toLowerCase());
  if (column) members.push({ row, name, column });
}
if (!members.length) throw new Error("This does not look like the meal sheet (no members found in F2 / row 25).");

const distance = (a: string, b: string) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
};
const warnings: string[] = [];
/** The sheet has spelling variants of names; accept one-letter differences and report them. */
const findMember = (name: string) => {
  const key = name.toLowerCase();
  const exact = members.findIndex((m) => m.name.toLowerCase() === key);
  if (exact >= 0) return exact;
  const close = members.map((m, i) => ({ i, d: distance(m.name.toLowerCase(), key) })).filter((x) => x.d <= 1);
  if (close.length !== 1) return -1;
  warnings.push(`"${name}" read as "${members[close[0]!.i]!.name}"`);
  return close[0]!.i;
};

const first = date("A26");
if (!first) throw new Error("No meal dates found at A26");
const year = first.getUTCFullYear();
const month = first.getUTCMonth() + 1;
const monthStart = new Date(Date.UTC(year, month - 1, 1));

const result = await db.$transaction(
  async (tx) => {
    const tenant = await tx.tenant.create({ data: { name: messName, joinCode: joinCode() } });
    const mealType = await tx.mealType.create({ data: { tenantId: tenant.id, name: "Meal", weight: 100 } });
    const mine = myName ? findMember(myName) : -1;

    const ids: string[] = [];
    let code = 1;
    for (const [i, m] of members.entries()) {
      const record = await tx.membership.create({
        data: { tenantId: tenant.id, name: m.name, code: code++, ...(i === mine && { userId: owner.id, role: "OWNER" as const }) },
      });
      ids.push(record.id);
    }
    const ownerId =
      mine >= 0
        ? ids[mine]!
        : (await tx.membership.create({ data: { tenantId: tenant.id, name: owner.name, code, userId: owner.id, role: "OWNER" } })).id;

    const openings = members.map((m) => poisha(num(`K${m.row}`) ?? 0));
    const period = await tx.accountingPeriod.create({
      data: { tenantId: tenant.id, year, month, managerId: ownerId, openingCash: openings.reduce((a, b) => a + b, 0) },
    });
    await tx.managerAssignment.create({ data: { tenantId: tenant.id, periodId: period.id, membershipId: ownerId, assignedById: owner.id } });
    for (const [i, membershipId] of ids.entries())
      await tx.periodMember.create({ data: { periodId: period.id, membershipId, tenantId: tenant.id, openingBalance: openings[i]! } });
    if (mine < 0)
      await tx.periodMember.create({ data: { periodId: period.id, membershipId: ownerId, tenantId: tenant.id, sharesBills: false } });

    const base = { tenantId: tenant.id, periodId: period.id };
    for (let row = 26; row <= 56; row++) {
      const day = date(`A${row}`);
      if (!day || day.getUTCMonth() + 1 !== month) continue;
      for (const [i, m] of members.entries()) {
        const quantity = num(`${m.column}${row}`);
        if (quantity === null) continue;
        await tx.mealEntry.create({
          data: { ...base, membershipId: ids[i]!, mealTypeId: mealType.id, date: day, quantity: Math.round(quantity * 100), weight: 100 },
        });
      }
    }

    for (const [i, m] of members.entries()) {
      for (const column of "LMNOPQRST") {
        const amount = num(`${column}${m.row}`);
        if (!amount) continue;
        const effect = poisha(amount);
        await tx.transaction.create({
          data: {
            ...base,
            membershipId: ids[i]!,
            type: effect > 0 ? "DEPOSIT" : "WITHDRAWAL",
            effect,
            cashEffect: effect,
            date: monthStart,
            note: `Imported from sheet cell ${column}${m.row}`,
            createdById: owner.id,
          },
        });
      }
    }

    for (let row = 3; row <= 22; row++) {
      const amount = num(`B${row}`);
      if (!amount) continue;
      const details = str(`D${row}`) || "Bill";
      const billDate = date(`A${row}`) ?? monthStart;
      const bill = await tx.bill.create({
        data: {
          ...base,
          kind: /vara|rent/i.test(details) ? "RENT" : "UTILITY",
          category: details,
          amount: poisha(amount),
          billDate,
          allocation: { method: "EQUAL", memberIds: ids },
          note: str(`C${row}`) ? `Paid by ${str(`C${row}`)} (from sheet)` : undefined,
          createdById: owner.id,
        },
      });
      await tx.billPayment.create({ data: { tenantId: tenant.id, billId: bill.id, amount: poisha(amount), date: billDate, createdById: owner.id } });
    }

    for (let row = 27; row <= 100; row++) {
      const cost = num(`O${row}`);
      if (!cost) continue;
      const who = str(`P${row}`);
      const shopper = findMember(who);
      if (shopper < 0) warnings.push(`Row ${row}: unknown shopper "${who}", recorded under the owner`);
      const purchaseDate = date(`N${row}`) ?? monthStart;
      await tx.bazarEntry.create({
        data: {
          ...base,
          shopperId: shopper < 0 ? ownerId : ids[shopper]!,
          submittedById: owner.id,
          purchaseDate,
          total: poisha(cost),
          items: { create: [{ name: str(`Q${row}`) || "Bazar", total: poisha(cost) }] },
        },
      });
    }

    await tx.auditLog.create({ data: { tenantId: tenant.id, userId: owner.id, action: "tenant.import", entity: "Tenant", entityId: tenant.id } });
    return { tenantId: tenant.id, period, ids };
  },
  { timeout: 60_000 },
);

const statement = await buildStatement(db, result.period, "PREVIEW");
let mismatches = 0;
const compare = (label: string, sheetValue: number | null, appPoisha: number) => {
  if (sheetValue === null) return;
  // The sheet keeps fractions of a poisha; allow one poisha of difference.
  const ok = Math.abs(poisha(sheetValue) - appPoisha) <= 1;
  if (!ok) mismatches++;
  console.log(`${ok ? "OK  " : "DIFF"} ${label.padEnd(22)} sheet ${sheetValue.toFixed(2).padStart(12)}   app ${(appPoisha / 100).toFixed(2).padStart(12)}`);
};
console.log(`\nComparison for ${year}-${String(month).padStart(2, "0")}`);
compare("Total bazar (G16)", num("G16"), statement.mealExpense);
compare("Total bills (H16)", num("H16"), statement.totalBills);
compare("Money left (L16)", num("L16"), statement.totalBalance);
compare("Mess cash", num("L16"), statement.cash);
for (const [i, m] of members.entries()) {
  const row = statement.members.find((r) => r.id === result.ids[i])!;
  compare(`${m.name} cost`, num(`I${m.row}`), row.totalCost);
  compare(`${m.name} balance`, num(`H${m.row}`), row.balance);
}
console.log(`\nMeals: sheet ${num("I16")}, app ${statement.totalMealUnits / 10000}`);
for (const w of new Set(warnings)) console.log(`Note: ${w}`);
console.log(mismatches ? `\n${mismatches} value(s) differ.` : "\nEvery value matches the spreadsheet.");
console.log(`Mess "${messName}" created (id ${result.tenantId}).`);
await db.$disconnect();
