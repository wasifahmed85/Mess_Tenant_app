import { Plus, ShoppingBasket, Utensils, Wallet } from "lucide-react";
import { Link } from "react-router";
import { Breakdown, CashFlowChart, MealsChart } from "../components/charts";
import { Badge, Card, Empty, ErrorText, Money, Page, Skeleton, Stat, StatGrid } from "../components/ui";
import { Statement, useTenantQuery, useWorkspace } from "../lib/api";
import { dateText, dateTimeText, monthName, num, rate, taka } from "../lib/format";
import { useT } from "../lib/i18n";
import { BalanceTable } from "./members";

type Data = {
  manager: { id: string; name: string };
  statement: Statement;
  activeMembers: number;
  todayMeals: number;
  daily: { date: string; meals: number; deposits: number; expense: number }[];
  categories: { category: string; total: number }[];
  recentBazar: { id: string; date: string; shopper: string; total: number; items: string }[];
  activity: { at: string; kind: string; who: string; amount: number }[];
  unpaidBills: { id: string; category: string; due: number; dueDate: string | null }[];
  previous: { year: number; month: number; mealRate: number | null; mealExpense: number; totalMeals: number; totalBills: number } | null;
};

export function Dashboard() {
  const t = useT();
  const { ws, period, canWrite } = useWorkspace();
  const { data, error } = useTenantQuery<Data>(period && `/periods/${period.id}/dashboard`);
  if (error) return <ErrorText error={error} />;
  if (!data || !ws || !period) return <Skeleton />;

  const s = data.statement;
  const me = s.members.find((m) => m.id === ws.me.membershipId);
  const meals = s.totalMealUnits / 10000;
  const dues = s.members.reduce((a, m) => a - Math.min(0, m.balance), 0);
  const advances = s.members.reduce((a, m) => a + Math.max(0, m.balance), 0);
  const deposits = s.members.reduce((a, m) => a + m.deposits, 0);
  const prev = data.previous;
  const change = (now: number, before: number | null | undefined) =>
    prev && before ? `${now >= before ? "+" : "−"}${num(Math.abs(((now - before) / before) * 100), 1)}% from ${monthName(prev)}` : undefined;
  // Read from the statement, not total / members: custom, percentage and room splits give different shares.
  const perPerson = (kind: keyof Statement["billTotals"]) => {
    const paying = s.members.map((m) => m.shares[kind]).filter(Boolean);
    const count = paying.length || s.members.filter((m) => m.sharesBills).length;
    const low = paying.length ? Math.min(...paying) : 0;
    const high = paying.length ? Math.max(...paying) : 0;
    const amount = high - low > 1 ? `${taka(low)} – ${taka(high)}` : taka(high);
    return `${t("Per person")}: ${amount} · ${num(count)} ${t(count === 1 ? "member" : "members")}`;
  };

  return (
    <Page
      title={`${t("Dashboard")} · ${monthName(period)}`}
      hint={`${t("Manager")}: ${data.manager.name} · ${period.status === "CLOSED" ? t("Closed") : t("Open")}`}
      actions={
        <>
          {canWrite && <Link className="btn" to="/app/meals"><Utensils size={15} />{t("Enter meals")}</Link>}
          {canWrite && <Link className="btn" to="/app/deposits"><Wallet size={15} />{t("Add deposit")}</Link>}
          {period.status !== "CLOSED" && <Link className="btn btn-primary" to="/app/bazar?new=1"><ShoppingBasket size={15} />{t("Add bazar")}</Link>}
          {ws.me.isOwner && ws.members.length === 1 && <Link className="btn" to="/app/members"><Plus size={15} />{t("Add member")}</Link>}
        </>
      }
    >
      {me && (
        <div className="card flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-primary px-4 py-3">
          <div>
            <div className="text-xs text-muted">{t("My account")}</div>
            <div className="text-2xl font-semibold"><Money value={me.balance} signed /></div>
          </div>
          <div className="num text-sm text-muted">
            {num(me.meals)} {t("Meals")} · {t("Meal cost")} {taka(me.mealCost)} · {t("Other bills")} {taka(me.sharedCost)}
          </div>
          <Link className="btn btn-sm" to="/app/account">{t("Details")}</Link>
        </div>
      )}

      <StatGrid>
        <Stat label={t("Meal rate")} value={rate(s.mealRate)} note={change(s.mealRate ?? 0, prev?.mealRate)} />
        <Stat label={t("Total meals")} value={num(meals)} note={`${t("Today's meals")}: ${num(data.todayMeals)}`} />
        <Stat label={t("Mess cash")} value={<Money value={s.cash} />} />
        <Stat label={t("Active members")} value={num(data.activeMembers)} />
        <Stat label={t("Meal deposits")} value={taka(deposits)} />
        <Stat label={t("Bazar expenses")} value={taka(s.mealExpense)} note={change(s.mealExpense, prev?.mealExpense)} />
        <Stat label={t("Outstanding dues")} value={<span className={dues ? "text-danger" : ""}>{taka(dues)}</span>} />
        <Stat label={t("Member advances")} value={taka(advances)} />
        <Stat label={t("House rent")} value={taka(s.billTotals.RENT)} note={perPerson("RENT")} />
        <Stat label={t("Utilities")} value={taka(s.billTotals.UTILITY)} note={perPerson("UTILITY")} />
        <Stat label={t("Bua bills")} value={taka(s.billTotals.BUA)} note={perPerson("BUA")} />
        <Stat label={t("Other expenses")} value={taka(s.billTotals.OTHER)} note={perPerson("OTHER")} />
      </StatGrid>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Deposits and bazar by day" className="xl:col-span-2">
          {data.daily.length ? <CashFlowChart data={data.daily} /> : <Empty>Nothing recorded yet this month.</Empty>}
        </Card>
        <Card title="Bazar by category">
          {data.categories.length ? <Breakdown data={data.categories} /> : <Empty>No bazar yet.</Empty>}
        </Card>
        <Card title="Meals by day" className="xl:col-span-2">
          {meals ? <MealsChart data={data.daily.filter((d) => d.meals)} /> : <Empty>No meals entered yet.</Empty>}
        </Card>
        <Card title={t("Unpaid bills")} pad={false}>
          {data.unpaidBills.length ? (
            <table className="table">
              <tbody>
                {data.unpaidBills.map((b) => (
                  <tr key={b.id}><td>{b.category}</td><td className="text-muted">{b.dueDate ? `due ${dateText(b.dueDate)}` : ""}</td><td className="r">{taka(b.due)}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>All bills are paid.</Empty>}
        </Card>
      </div>

      <Card title={t("Member balances")} pad={false} extra={<Link className="text-xs text-primary" to="/app/reports">Full statement</Link>}>
        <BalanceTable rows={s.members} />
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t("Recent bazar")} pad={false}>
          {data.recentBazar.length ? (
            <table className="table">
              <tbody>
                {data.recentBazar.map((b) => (
                  <tr key={b.id}>
                    <td className="text-muted">{dateText(b.date)}</td>
                    <td>{b.shopper}</td>
                    <td className="max-w-40 truncate text-muted">{b.items}</td>
                    <td className="r">{taka(b.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No bazar yet.</Empty>}
        </Card>
        <Card title={t("Recent activity")} pad={false}>
          {data.activity.length ? (
            <table className="table">
              <tbody>
                {data.activity.map((a, i) => (
                  <tr key={i}>
                    <td><Badge>{a.kind.toLowerCase()}</Badge></td>
                    <td>{a.who}</td>
                    <td className="text-muted">{dateTimeText(a.at)}</td>
                    <td className="r">{taka(a.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No activity yet.</Empty>}
        </Card>
      </div>
    </Page>
  );
}
