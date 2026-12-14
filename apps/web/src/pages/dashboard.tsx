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
  unpaidBills: {
    id: string;
    kind: string;
    category: string;
    due: number;
    dueDate: string | null;
    overdue: boolean;
    myPending: number;
  }[];
  warnings: { level: "danger" | "warn"; message: string; reason?: string; href: string }[];
  dueReasons: { key: string; label: string; amount: number; note?: string; href?: string; overdue?: boolean }[];
  myMoneyIn: { opening: number; deposits: number; credits: number; adjustments: number; moneyIn: number; balance: number } | null;
  owingMembers: { id: string; name: string; balance: number }[];
  advanceMembers: { id: string; name: string; balance: number }[];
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
      {!!data.warnings?.length && (
        <div className="space-y-2">
          {data.warnings.map((w, i) => (
            <Link
              key={`${w.href}-${i}`}
              to={w.href}
              className={`card flex flex-wrap items-start justify-between gap-2 border-l-4 px-4 py-3 no-underline ${
                w.level === "danger" ? "border-l-danger" : "border-l-warning"
              }`}
            >
              <div>
                <div className={`font-medium ${w.level === "danger" ? "text-danger" : "text-warning"}`}>{w.message}</div>
                {w.reason && <div className="mt-0.5 text-xs text-muted">{w.reason}</div>}
              </div>
              <span className="btn btn-sm">{t("View")}</span>
            </Link>
          ))}
        </div>
      )}

      {me && (
        <div className="card flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-primary px-4 py-3">
          <div>
            <div className="text-xs text-muted">{t("My account")}</div>
            <div className={`text-2xl font-semibold ${me.balance < 0 ? "text-danger" : ""}`}><Money value={me.balance} signed /></div>
          </div>
          <div className="num text-sm text-muted">
            {num(me.meals)} {t("Meals")} · {t("Meal cost")} {taka(me.mealCost)} · {t("Other bills")} {taka(me.sharedCost)}
          </div>
          <Link className="btn btn-sm" to="/app/account">{t("Details")}</Link>
        </div>
      )}

      {(data.dueReasons?.length > 0 || (data.myMoneyIn && data.myMoneyIn.balance !== 0)) && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Why you owe / what was charged" pad={false}>
            {data.dueReasons.length ? (
              <table className="table">
                <thead><tr><th>Reason</th><th>Note</th><th className="text-right!">{t("Amount")}</th></tr></thead>
                <tbody>
                  {data.dueReasons.map((r) => (
                    <tr key={r.key}>
                      <td>
                        {r.href ? <Link className="font-medium hover:text-primary" to={r.href}>{t(r.label)}</Link> : t(r.label)}
                        {r.overdue && <> <Badge tone="bad">overdue</Badge></>}
                      </td>
                      <td className="text-muted">{r.note ?? "—"}</td>
                      <td className="r font-medium">{taka(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <Empty>No charges this month.</Empty>}
          </Card>
          <Card title="Your money in" pad={false}>
            {data.myMoneyIn ? (
              <table className="table">
                <tbody>
                  <tr><td>Opening / advance</td><td className="r"><Money value={data.myMoneyIn.opening} signed /></td></tr>
                  <tr><td>{t("Deposited")}</td><td className="r">{taka(data.myMoneyIn.deposits)}</td></tr>
                  <tr><td>Own-pocket credit</td><td className="r">{taka(data.myMoneyIn.credits)}</td></tr>
                  <tr><td>Adjustments</td><td className="r"><Money value={data.myMoneyIn.adjustments} signed /></td></tr>
                  <tr><td className="font-medium">Total money in</td><td className="r font-semibold">{taka(data.myMoneyIn.moneyIn)}</td></tr>
                  <tr>
                    <td className="font-medium">{data.myMoneyIn.balance < 0 ? t("Due") : t("Credit")}</td>
                    <td className={`r font-semibold ${data.myMoneyIn.balance < 0 ? "text-danger" : "text-success"}`}>
                      <Money value={data.myMoneyIn.balance} signed />
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : <Empty>No account in this mess.</Empty>}
          </Card>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Members with dues" pad={false}>
          {data.owingMembers?.length ? (
            <table className="table">
              <thead><tr><th>{t("Member")}</th><th className="text-right!">{t("Due")}</th></tr></thead>
              <tbody>
                {data.owingMembers.map((m) => (
                  <tr key={m.id}>
                    <td><Link className="hover:text-primary" to={`/app/members/${m.id}`}>{m.name}</Link></td>
                    <td className="r font-medium text-danger">{taka(Math.abs(m.balance))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>Nobody owes money.</Empty>}
        </Card>
        <Card title={t("Unpaid bills")} pad={false}>
          {data.unpaidBills.length ? (
            <table className="table">
              <thead><tr><th>Bill</th><th>Why pending</th><th className="text-right!">{t("Amount")}</th></tr></thead>
              <tbody>
                {data.unpaidBills.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <Badge tone={b.kind === "RENT" || b.kind === "BUA" ? "warn" : "neutral"}>{b.kind.toLowerCase()}</Badge>{" "}
                      {b.category}
                      {b.overdue && <> <Badge tone="bad">overdue</Badge></>}
                    </td>
                    <td className="text-muted">
                      {b.overdue
                        ? `Past ${b.kind === "RENT" ? "5th" : b.kind === "BUA" ? "10th" : "due date"}`
                        : b.dueDate
                          ? `Due ${dateText(b.dueDate)}`
                          : "Awaiting payment / mark done"}
                      {b.myPending > 0 && ` · your share ${taka(b.myPending)}`}
                    </td>
                    <td className="r font-medium text-danger">{taka(b.due)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>All bills are paid.</Empty>}
        </Card>
      </div>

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
        <Card title="Member advances" pad={false}>
          {data.advanceMembers?.length ? (
            <table className="table">
              <tbody>
                {data.advanceMembers.slice(0, 8).map((m) => (
                  <tr key={m.id}>
                    <td>{m.name}</td>
                    <td className="r text-success">{taka(m.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No advances.</Empty>}
        </Card>
      </div>

      <Card title={t("Member balances")} pad={false} extra={<Link className="text-xs text-primary" to="/app/reports">Full statement</Link>}>
        <BalanceTable rows={[...s.members].sort((a, b) => a.balance - b.balance)} />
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
