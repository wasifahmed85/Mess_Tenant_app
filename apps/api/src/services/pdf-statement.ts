import PDFDocument from "pdfkit";
import type { PeriodStatement } from "./statement";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const taka = (p: number) => `BDT ${(p / 100).toFixed(2)}`;
const num = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

type Meta = {
  messName: string;
  year: number;
  month: number;
  managerName: string;
  status: string;
  generatedAt: string;
};

function bufferFromPdf(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: "A4" });
    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(c as Buffer));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    build(doc);
    doc.end();
  });
}

function header(doc: PDFKit.PDFDocument, meta: Meta, subtitle: string) {
  doc.fontSize(16).font("Helvetica-Bold").text("MessMate", { continued: false });
  doc.fontSize(12).font("Helvetica-Bold").text(meta.messName);
  doc.fontSize(11).font("Helvetica").fillColor("#333")
    .text(`${MONTHS[meta.month - 1]} ${meta.year} · ${subtitle}`)
    .text(`Manager: ${meta.managerName} · Status: ${meta.status.toLowerCase()}`)
    .text(`Generated: ${meta.generatedAt}`)
    .moveDown(0.8);
  doc.fillColor("#000");
}

function line(doc: PDFKit.PDFDocument, label: string, value: string, bold = false) {
  const y = doc.y;
  doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(10);
  doc.text(label, 48, y, { width: 280, continued: false });
  doc.text(value, 330, y, { width: 220, align: "right" });
  doc.moveDown(0.35);
}

/** Full mess statement PDF — every member's meals, spend and balance. */
export function buildMonthPdf(meta: Meta, s: PeriodStatement) {
  return bufferFromPdf((doc) => {
    header(doc, meta, "Full month statement");

    doc.fontSize(11).font("Helvetica-Bold").text("Month totals").moveDown(0.3);
    line(doc, "Total meals", num(s.totalMealUnits / 10000));
    line(doc, "Bazar / meal expense", taka(s.mealExpense));
    line(doc, "Meal rate", s.mealRate === null ? "Pending" : taka(Math.round(s.mealRate)));
    line(doc, "House rent + utility + bua + other", taka(s.totalBills));
    line(doc, "Mess cash", taka(s.cash));
    line(doc, "Total money in", taka(s.totalMoneyIn));
    doc.moveDown(0.6);

    doc.fontSize(11).font("Helvetica-Bold").text("Member breakdown").moveDown(0.4);
    for (const m of s.members) {
      if (doc.y > 700) doc.addPage();
      doc.fontSize(10).font("Helvetica-Bold").text(`${m.code}. ${m.name}${m.room ? ` (Room ${m.room})` : ""}`);
      doc.font("Helvetica").fontSize(9).fillColor("#333");
      doc.text(
        `Meals ${num(m.meals)} · Deposited ${taka(m.deposits)} · Meal cost ${taka(m.mealCost)} · ` +
          `Rent ${taka(m.shares.RENT)} · Utility ${taka(m.shares.UTILITY)} · Bua ${taka(m.shares.BUA)} · Other ${taka(m.shares.OTHER)}`,
      );
      doc.text(
        `Opening ${taka(m.opening)} · Own pocket ${taka(m.credits)} · Withdrawn ${taka(m.debits)} · ` +
          `Total cost ${taka(m.totalCost)} · Balance ${taka(m.balance)}${m.balance < 0 ? " (due)" : m.balance > 0 ? " (advance)" : ""}`,
      );
      doc.fillColor("#000").moveDown(0.45);
    }

    doc.moveDown(0.5);
    doc.fontSize(8).fillColor("#666").text("Balances: negative = member owes the mess; positive = advance / refundable.");
  });
}

/** One member's personal PDF — where their money went this month. */
export function buildMemberPdf(meta: Meta, s: PeriodStatement, membershipId: string) {
  const m = s.members.find((x) => x.id === membershipId);
  if (!m) throw new Error("Member not in this month");

  return bufferFromPdf((doc) => {
    header(doc, meta, `Personal statement · ${m.name}`);

    doc.fontSize(11).font("Helvetica-Bold").text("Your balance").moveDown(0.3);
    line(doc, m.balance < 0 ? "You owe" : m.balance > 0 ? "Your advance / credit" : "Settled", taka(Math.abs(m.balance)), true);
    doc.moveDown(0.5);

    doc.fontSize(11).font("Helvetica-Bold").text("Money you put in").moveDown(0.3);
    line(doc, "Opening / brought forward", taka(m.opening));
    line(doc, "Deposits this month", taka(m.deposits));
    line(doc, "Paid from own pocket (bazar/bills)", taka(m.credits));
    line(doc, "Adjustments", taka(m.adjustments));
    line(doc, "Refunds / withdrawals", taka(-m.debits));
    line(doc, "Total money in", taka(m.moneyIn), true);
    doc.moveDown(0.5);

    doc.fontSize(11).font("Helvetica-Bold").text("Where it was spent").moveDown(0.3);
    line(doc, `Meals eaten (${num(m.meals)} meals)`, taka(m.mealCost));
    if (s.mealRate !== null) {
      doc.fontSize(8).fillColor("#666").text(`Meal rate this month: ${taka(Math.round(s.mealRate))}`, 48).fillColor("#000");
      doc.moveDown(0.2);
    }
    line(doc, "House rent share", taka(m.shares.RENT));
    line(doc, "Utility share", taka(m.shares.UTILITY));
    line(doc, "Bua bill share", taka(m.shares.BUA));
    line(doc, "Other expenses share", taka(m.shares.OTHER));
    line(doc, "Total cost", taka(m.totalCost), true);
    doc.moveDown(0.5);

    doc.fontSize(11).font("Helvetica-Bold").text("Summary").moveDown(0.3);
    line(doc, "Money in", taka(m.moneyIn));
    line(doc, "Minus total cost", taka(-m.totalCost));
    line(doc, "Closing balance", taka(m.balance), true);

    if (m.bazarSpent > 0) {
      doc.moveDown(0.5);
      doc.fontSize(9).fillColor("#333").text(`You shopped bazar worth ${taka(m.bazarSpent)} this month (included in mess meal expense).`);
    }

    doc.moveDown(1);
    doc.fontSize(8).fillColor("#666").text(
      "This PDF is your personal share of the month. Meal cost = your meals × meal rate. " +
        "Rent / utility / bua / other are your share of those bills.",
    );
  });
}
