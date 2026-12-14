import { ArrowDown, ArrowUp, UserPlus } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Badge, Card, Dialog, Empty, ErrorText, FormDialog, Money, Page, Skeleton, Stat, StatGrid } from "../components/ui";
import { api, Member, Row, Statement, useAction, useTenantQuery, useWorkspace } from "../lib/api";
import { dateText, defaultDate, monthName, num, rate, taka, toPoisha } from "../lib/format";
import { useT } from "../lib/i18n";

const PAGE = 15;
type SortKey = "code" | "name" | "meals" | "moneyIn" | "mealCost" | "sharedCost" | "balance";

/** Sortable, paginated balance table used on the dashboard, members page and reports. */
export function BalanceTable({ rows, extra }: { rows: Row[]; extra?: (row: Row) => React.ReactNode }) {
  const t = useT();
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "code", dir: 1 });
  const [page, setPage] = useState(0);
  const sorted = [...rows].sort((a, b) => (a[sort.key] > b[sort.key] ? 1 : a[sort.key] < b[sort.key] ? -1 : 0) * sort.dir);
  const pages = Math.ceil(sorted.length / PAGE);
  const current = Math.min(page, Math.max(0, pages - 1));
  const head = (key: SortKey, label: string, right = true) => (
    <th className={right ? "text-right!" : ""} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
      <button className="inline-flex cursor-pointer items-center gap-1" onClick={() => setSort({ key, dir: sort.key === key ? (-sort.dir as 1 | -1) : 1 })}>
        {t(label)}
        {sort.key === key && (sort.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
      </button>
    </th>
  );

  if (!rows.length) return <Empty>No members in this month.</Empty>;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              {head("name", "Member", false)}
              {head("meals", "Meals")}
              {head("moneyIn", "Deposited")}
              {head("mealCost", "Meal cost")}
              {head("sharedCost", "Other bills")}
              {head("balance", "Balance")}
              {extra && <th />}
            </tr>
          </thead>
          <tbody>
            {sorted.slice(current * PAGE, (current + 1) * PAGE).map((m) => (
              <tr key={m.id}>
                <td><Link className="font-medium hover:text-primary" to={`/app/members/${m.id}`}>{m.name}</Link></td>
                <td className="r">{num(m.meals)}</td>
                <td className="r">{taka(m.moneyIn)}</td>
                <td className="r">{taka(m.mealCost)}</td>
                <td className="r">{taka(m.sharedCost)}</td>
                <td className="r font-semibold"><Money value={m.balance} signed /></td>
                {extra && <td className="text-right">{extra(m)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="no-print flex items-center justify-end gap-2 px-3 py-2 text-xs text-muted">
          Page {current + 1} of {pages}
          <button className="btn btn-sm" disabled={!current} onClick={() => setPage(current - 1)}>Previous</button>
          <button className="btn btn-sm" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
        </div>
      )}
    </>
  );
}

function InviteDialog({ member, onClose }: { member: Member; onClose: () => void }) {
  const { base } = useWorkspace();
  const create = useAction(() => api.post<{ token: string }>(`${base}/invitations`, { membershipId: member.id }));
  return (
    <Dialog title={`Invite ${member.name}`} onClose={onClose}>
      <p className="mb-3 text-sm text-muted">Creates a one-time code, valid for 7 days. {member.name} registers, then enters it under “Join a mess” to take over this profile.</p>
      {create.data ? (
        <>
          <input className="input font-mono" readOnly value={create.data.token} onFocus={(e) => e.target.select()} />
          <button className="btn mt-2" onClick={() => void navigator.clipboard.writeText(create.data!.token)}>Copy code</button>
        </>
      ) : (
        <button className="btn btn-primary" onClick={() => create.mutate()} disabled={create.isPending}>Create invitation code</button>
      )}
      <ErrorText error={create.error} />
    </Dialog>
  );
}

export function Members() {
  const t = useT();
  const { ws, period, base, manages } = useWorkspace();
  const { data } = useTenantQuery<Statement>(period && `/periods/${period.id}/statement`);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"active" | "left">("active");
  const [adding, setAdding] = useState(false);
  const [inviting, setInviting] = useState<Member | null>(null);
  if (!ws || !period || !data) return <Skeleton />;

  const canAdmin = ws.me.isOwner || manages;
  const rows = new Map(data.members.map((m) => [m.id, m]));
  const list = ws.members.filter(
    (m) => !!m.leftAt === (status === "left") && `${m.name} ${m.room ?? ""} ${m.phone ?? ""}`.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <Page
      title={t("Members")}
      hint={`${ws.members.filter((m) => !m.leftAt).length} active · ${monthName(period)}`}
      actions={canAdmin && <button className="btn btn-primary" onClick={() => setAdding(true)}><UserPlus size={15} />{t("Add member")}</button>}
    >
      {ws.joinCode && (
        <p className="text-sm text-muted">
          Join code for housemates: <code className="rounded bg-surface-2 px-2 py-0.5 font-semibold tracking-widest text-ink">{ws.joinCode}</code>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="Search name, room or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value as "active" | "left")} aria-label="Status">
          <option value="active">Active</option>
          <option value="left">Left</option>
        </select>
      </div>

      <Card pad={false}>
        <BalanceTable
          rows={list.map((m) => rows.get(m.id)).filter(Boolean) as Row[]}
          extra={(row) => {
            const m = ws.members.find((x) => x.id === row.id)!;
            return canAdmin && !m.hasAccount ? <button className="btn btn-sm" onClick={() => setInviting(m)}>Invite</button> : null;
          }}
        />
      </Card>

      <Card title="Directory" pad={false}>
        <table className="table">
          <thead><tr><th>ID</th><th>Name</th><th>Room / seat</th><th>Phone</th><th>Joined</th><th>Role</th></tr></thead>
          <tbody>
            {list.map((m) => (
              <tr key={m.id}>
                <td className="num text-muted">{m.code}</td>
                <td>
                  <Link className="flex items-center gap-2 hover:text-primary" to={`/app/members/${m.id}`}>
                    <span className="grid size-7 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-primary">{m.name.slice(0, 1).toUpperCase()}</span>
                    {m.name}
                  </Link>
                </td>
                <td>{m.room ?? "—"}</td>
                <td className="num">{m.phone ?? "—"}</td>
                <td>{dateText(m.joinedAt)}</td>
                <td className="space-x-1">
                  {m.id === period.managerId && <Badge tone="good">{t("Manager")}</Badge>}
                  <Badge>{m.role.toLowerCase()}</Badge>
                  {!m.hasAccount && <Badge tone="warn">no account</Badge>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <Empty>No members match.</Empty>}
      </Card>

      {adding && (
        <FormDialog
          title={t("Add member")}
          fields={[
            { name: "name", label: "Full name", required: true },
            { name: "phone", label: "Mobile number" },
            { name: "room", label: "Room or seat" },
            { name: "openingBalance", label: "Opening balance (৳)", type: "number", step: "0.01", hint: "Negative if they already owe money" },
          ]}
          onSubmit={(v) => api.post(`${base}/members`, { ...v, openingBalance: v.openingBalance ? toPoisha(v.openingBalance) : undefined })}
          onClose={() => setAdding(false)}
        />
      )}
      {inviting && <InviteDialog member={inviting} onClose={() => setInviting(null)} />}
    </Page>
  );
}

type Tx = { id: string; membershipId: string; type: string; fund: string; effect: number; method: string; note: string | null; date: string; reversed: boolean };
type Entry = { id: string; shopperId: string; purchaseDate: string; total: number; status: string; paymentSource: string; items: { name: string }[] };
type Bill = { id: string; kind: string; category: string; amount: number; billDate: string; shares: Record<string, number> };
type Grid = { entries: { membershipId: string; mealTypeId: string; date: string; quantity: number; weight: number }[] };
type History = { periodId: string; year: number; month: number; status: string; openingBalance: number; closingBalance: number | null }[];

const TABS = ["Overview", "Meal History", "Deposit History", "Bazar History", "Bills", "Transactions", "Monthly Reports"] as const;

export function MyAccount() {
  const { ws } = useWorkspace();
  if (!ws) return <Skeleton />;
  if (!ws.me.membershipId) return <Empty>You are viewing this mess as platform admin and have no account in it.</Empty>;
  return <MemberView id={ws.me.membershipId} />;
}

export function MemberDetail() {
  const { id } = useParams();
  return <MemberView key={id} id={id!} />;
}

function MemberView({ id }: { id: string }) {
  const t = useT();
  const { ws, period, base, manages, canWrite } = useWorkspace();
  const [tab, setTab] = useState<(typeof TABS)[number]>("Overview");
  const [dialog, setDialog] = useState<"tx" | "profile" | null>(null);
  const [txType, setTxType] = useState("DEPOSIT");
  const p = period?.id;
  const statement = useTenantQuery<Statement>(p ? `/periods/${p}/statement` : null);
  const txs = useTenantQuery<Tx[]>(p ? `/periods/${p}/transactions` : null);
  const bazar = useTenantQuery<Entry[]>(p ? `/periods/${p}/bazar` : null);
  const bills = useTenantQuery<Bill[]>(p ? `/periods/${p}/bills` : null);
  const grid = useTenantQuery<Grid>(p ? `/periods/${p}/meals` : null);
  const history = useTenantQuery<History>(`/members/${id}/history`);
  const active = useAction((v: boolean) => api.patch(`${base}/members/${id}`, { active: v }));

  const member = ws?.members.find((m) => m.id === id);
  if (!ws || !period || !statement.data) return <Skeleton />;
  if (!member) return <Empty>Member not found.</Empty>;
  const row = statement.data.members.find((m) => m.id === id);
  const mine = (txs.data ?? []).filter((x) => x.membershipId === id);
  const meals = (grid.data?.entries ?? []).filter((e) => e.membershipId === id);
  const byType = ws.mealTypes.map((type) => ({ type, total: meals.filter((e) => e.mealTypeId === type.id).reduce((s, e) => s + e.quantity / 100, 0) })).filter((x) => x.total || x.type.active);
  const canAdmin = ws.me.isOwner || manages;

  const txTable = (list: Tx[]) =>
    list.length ? (
      <table className="table">
        <thead><tr><th>Date</th><th>Type</th><th>Method</th><th>Note</th><th className="text-right!">Amount</th></tr></thead>
        <tbody>
          {list.map((x) => (
            <tr key={x.id} className={x.reversed ? "line-through opacity-60" : ""}>
              <td>{dateText(x.date)}</td><td><Badge>{x.type.toLowerCase()}</Badge></td><td>{x.method.toLowerCase()}</td>
              <td className="text-muted">{x.note ?? "—"}</td><td className="r"><Money value={x.effect} signed /></td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : <Empty>Nothing recorded.</Empty>;

  return (
    <Page
      title={member.name}
      hint={`ID ${member.code}${member.room ? ` · Room ${member.room}` : ""}${member.phone ? ` · ${member.phone}` : ""} · joined ${dateText(member.joinedAt)} · ${monthName(period)}`}
      actions={
        <>
          {canWrite && <button className="btn btn-primary" onClick={() => { setTxType("DEPOSIT"); setDialog("tx"); }}>{t("Add deposit")}</button>}
          {canWrite && <button className="btn" onClick={() => { setTxType("REFUND"); setDialog("tx"); }}>Refund / withdraw</button>}
          {canWrite && <button className="btn" onClick={() => { setTxType("ADJUSTMENT"); setDialog("tx"); }}>Adjustment</button>}
          {(canAdmin || id === ws.me.membershipId) && <button className="btn" onClick={() => setDialog("profile")}>Edit profile</button>}
          {canAdmin && member.role !== "OWNER" && (
            <button className="btn btn-danger" onClick={() => confirm(member.leftAt ? `Reactivate ${member.name}?` : `Deactivate ${member.name}? They lose access; their records stay.`) && active.mutate(!!member.leftAt)}>
              {member.leftAt ? "Reactivate" : "Deactivate"}
            </button>
          )}
        </>
      }
    >
      <ErrorText error={active.error} />
      <div className="no-print flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {TABS.map((name) => (
          <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name)}
            className={`cursor-pointer border-b-2 px-3 py-2 text-sm whitespace-nowrap ${tab === name ? "border-primary font-medium text-ink" : "border-transparent text-muted"}`}>
            {name}
          </button>
        ))}
      </div>

      {tab === "Overview" && !row && <Empty>This member is not part of {monthName(period)}.</Empty>}
      {tab === "Overview" && row && (
        <>
          <div className="card flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <span className="text-sm text-muted">{row.balance < 0 ? "Has to pay" : "Can be refunded / carried forward"}</span>
            <span className={`num text-2xl font-semibold ${row.balance < 0 ? "text-danger" : "text-success"}`}>{taka(Math.abs(row.balance))}</span>
          </div>
          <StatGrid>
            {byType.map((x) => <Stat key={x.type.id} label={x.type.name === "Meal" ? "Meals entered" : x.type.name} value={num(x.total)} />)}
            <Stat label="Weighted meals" value={num(row.meals)} />
            <Stat label={t("Meal rate")} value={rate(statement.data.mealRate)} />
            <Stat label={t("Meal cost")} value={taka(row.mealCost)} />
            <Stat label="Previous balance" value={<Money value={row.opening} signed />} />
            <Stat label="Deposited" value={taka(row.deposits)} />
            <Stat label="Paid from own pocket" value={taka(row.credits)} />
            <Stat label="Refunds / withdrawals" value={taka(row.debits)} />
            <Stat label="Adjustments" value={<Money value={row.adjustments} signed />} />
            <Stat label="Bazar shopped" value={taka(row.bazarSpent)} note="Value of bazar trips" />
            <Stat label={t("House rent")} value={taka(row.shares.RENT)} />
            <Stat label={t("Utilities")} value={taka(row.shares.UTILITY)} />
            <Stat label={t("Bua bills")} value={taka(row.shares.BUA)} />
            <Stat label={t("Other expenses")} value={taka(row.shares.OTHER)} />
          </StatGrid>
        </>
      )}
      {tab === "Meal History" && (
        <Card pad={false}>
          {meals.length ? (
            <table className="table">
              <thead><tr><th>Date</th><th>Type</th><th className="text-right!">Meals</th></tr></thead>
              <tbody>
                {meals.map((e) => (
                  <tr key={e.date + e.mealTypeId}><td>{dateText(e.date)}</td><td>{ws.mealTypes.find((x) => x.id === e.mealTypeId)?.name}</td><td className="r">{num(e.quantity / 100)}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No meals entered.</Empty>}
        </Card>
      )}
      {tab === "Deposit History" && <Card pad={false}>{txTable(mine.filter((x) => x.type === "DEPOSIT"))}</Card>}
      {tab === "Transactions" && <Card pad={false}>{txTable(mine)}</Card>}
      {tab === "Bazar History" && (
        <Card pad={false}>
          <table className="table">
            <thead><tr><th>Date</th><th>Items</th><th>Paid from</th><th className="text-right!">Total</th></tr></thead>
            <tbody>
              {(bazar.data ?? []).filter((e) => e.shopperId === id && e.status === "ACTIVE").map((e) => (
                <tr key={e.id}><td>{dateText(e.purchaseDate)}</td><td>{e.items.map((i) => i.name).join(", ")}</td><td>{e.paymentSource === "PERSONAL" ? "own pocket" : "mess cash"}</td><td className="r">{taka(e.total)}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {tab === "Bills" && (
        <Card pad={false}>
          <table className="table">
            <thead><tr><th>Date</th><th>Bill</th><th className="text-right!">Bill total</th><th className="text-right!">Share</th></tr></thead>
            <tbody>
              {(bills.data ?? []).filter((b) => b.shares[id]).map((b) => (
                <tr key={b.id}><td>{dateText(b.billDate)}</td><td>{b.category} <Badge>{b.kind.toLowerCase()}</Badge></td><td className="r">{taka(b.amount)}</td><td className="r">{taka(b.shares[id]!)}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {tab === "Monthly Reports" && (
        <Card pad={false}>
          <table className="table">
            <thead><tr><th>Month</th><th>Status</th><th className="text-right!">Opening</th><th className="text-right!">Closing</th></tr></thead>
            <tbody>
              {(history.data ?? []).map((h) => (
                <tr key={h.periodId}>
                  <td>{monthName(h)}</td><td><Badge>{h.status.toLowerCase()}</Badge></td>
                  <td className="r"><Money value={h.openingBalance} /></td>
                  <td className="r">{h.status === "CLOSED" && h.closingBalance !== null ? <Money value={h.closingBalance} signed /> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {dialog === "tx" && (
        <FormDialog
          title={txType === "DEPOSIT" ? t("Add deposit") : txType === "ADJUSTMENT" ? "Adjustment" : "Refund or withdrawal"}
          fields={[
            ...(txType === "REFUND" ? [{ name: "type", label: "Type", type: "select" as const, value: "REFUND", options: [{ value: "REFUND", label: "Refund" }, { value: "WITHDRAWAL", label: "Withdrawal" }, { value: "REIMBURSEMENT", label: "Reimbursement" }] }] : []),
            { name: "amount", label: "Amount (৳)", type: "number", step: "0.01", required: true, hint: txType === "ADJUSTMENT" ? "Negative reduces the balance" : undefined },
            { name: "date", label: "Date", type: "date", value: defaultDate(period), required: true },
            { name: "method", label: "Method", type: "select", value: "CASH", options: ["CASH", "BKASH", "NAGAD", "BANK", "OTHER"].map((v) => ({ value: v, label: v === "BKASH" ? "bKash" : v[0] + v.slice(1).toLowerCase() })) },
            { name: "note", label: txType === "ADJUSTMENT" ? "Reason" : "Note", wide: true, required: txType === "ADJUSTMENT" },
          ]}
          onSubmit={(v) => api.post(`${base}/transactions`, { type: txType, ...v, amount: toPoisha(v.amount), periodId: period.id, membershipId: id, idempotencyKey: crypto.randomUUID() })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "profile" && (
        <FormDialog
          title="Edit profile"
          fields={[
            { name: "name", label: "Full name", value: member.name, required: true },
            { name: "phone", label: "Mobile number", value: member.phone ?? "" },
            { name: "room", label: "Room or seat", value: member.room ?? "" },
            ...(canWrite && row
              ? [
                  { name: "openingBalance", label: "Opening balance (৳)", type: "number" as const, step: "0.01", value: row.opening / 100, hint: "Only for the first month" },
                  { name: "sharesBills", label: "Shares equally-split bills this month", type: "checkbox" as const, value: row.sharesBills, wide: true },
                ]
              : []),
          ]}
          onSubmit={(v) => {
            const opening = v.openingBalance === undefined ? undefined : toPoisha(v.openingBalance);
            const changedOpening = row && opening !== undefined && opening !== row.opening;
            const changedShare = row && v.sharesBills !== undefined && v.sharesBills !== row.sharesBills;
            return api.patch(`${base}/members/${id}`, {
              name: v.name,
              phone: v.phone,
              room: v.room ?? "",
              ...(changedOpening && { openingBalance: opening, periodId: period.id }),
              ...(changedShare && { sharesBills: v.sharesBills, periodId: period.id }),
            });
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </Page>
  );
}
