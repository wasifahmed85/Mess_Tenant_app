import { useStore } from "./store";

const locale = () => (useStore.getState().lang === "bn" ? "bn-BD" : "en-IN"); // en-IN gives lakh grouping

export const num = (v: number, digits = 2) => new Intl.NumberFormat(locale(), { maximumFractionDigits: digits }).format(v);

/** Integer poisha to "৳1,234.50". */
export const taka = (poisha: number) =>
  `${poisha < 0 ? "−" : ""}৳${new Intl.NumberFormat(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(poisha) / 100)}`;

export const rate = (poishaPerMeal: number | null) => (poishaPerMeal === null ? "Pending" : taka(Math.round(poishaPerMeal)));

export const toPoisha = (input: unknown) => Math.round(Number(input) * 100);

export const dateText = (iso: string) =>
  new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", timeZone: "Asia/Dhaka" }).format(new Date(iso));

export const dateTimeText = (iso: string) =>
  new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" }).format(new Date(iso));

export const monthName = (p: { year: number; month: number }, month: "long" | "short" = "long") =>
  new Intl.DateTimeFormat(locale(), { month, year: "numeric", timeZone: "UTC" }).format(Date.UTC(p.year, p.month - 1, 1));

export const todayDhaka = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

/** Today if it falls inside the month, otherwise the month's last day (or first day if it is in the future). */
export const defaultDate = (p: { year: number; month: number }) => {
  const prefix = `${p.year}-${String(p.month).padStart(2, "0")}`;
  const today = todayDhaka();
  if (today.startsWith(prefix)) return today;
  const last = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();
  return today > prefix ? `${prefix}-${last}` : `${prefix}-01`;
};

export const monthDates = (p: { year: number; month: number }) =>
  Array.from(
    { length: new Date(Date.UTC(p.year, p.month, 0)).getUTCDate() },
    (_, i) => `${p.year}-${String(p.month).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`,
  );
