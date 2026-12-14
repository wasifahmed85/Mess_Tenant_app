import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge, Card, Dialog, Empty, ErrorText, FormDialog, Money, Page, Skeleton, Stat, StatGrid } from "../components/ui";
import { api, useAction, useTenantQuery, useWorkspace } from "../lib/api";
import { dateText, defaultDate, taka, toPoisha } from "../lib/format";
import { useT } from "../lib/i18n";

const METHODS = [["CASH", "Cash"], ["BKASH", "bKash"], ["NAGAD", "Nagad"], ["BANK", "Bank transfer"], ["OTHER", "Other"]].map(([value, label]) => ({ value: value!, label: label! }));
const FUNDS = [["GENERAL", "General"], ["MEAL", "Meal"], ["RENT", "Rent"], ["UTILITY", "Utility"], ["BUA", "Bua"]].map(([value, label]) => ({ value: value!, label: label! }));
const PAGE = 25;

type Tx = {
  id: string;
  membershipId: string;
  type: string;
  fund: string;
  effect: number;
  cashEffect: number;
  method: string;
  reference: string | null;
  note: string | null;
  date: string;
  createdAt?: string;
  reversed: boolean;
};

/** Form amount in taka: deposits/adjustments keep the ledger sign; outflows are entered positive. */
const formAmount = (x: Tx) => (x.type === "DEPOSIT" || x.type === "ADJUSTMENT" || x.type === "REVERSAL" ? x.effect : -x.effect) / 100;

/** Deposit + amount shows as deposit (green); deposit − amount as withdraw (red). */
const txLabel = (x: Tx) => (x.type === "DEPOSIT" && x.effect < 0 ? "withdraw" : x.type.toLowerCase());
const txTone = (x: Tx): "good" | "bad" | "neutral" | "warn" => {
  if (x.type === "DEPOSIT") return x.effect < 0 ? "bad" : "good";
  if (x.type === "REFUND" || x.type === "WITHDRAWAL" || x.type === "REIMBURSEMENT") return "bad";
  if (x.type === "ADJUSTMENT") return "warn";
  return "neutral";
};

export function Ledger({ depositsOnly }: { depositsOnly?: boolean }) {
  const t = useT();
  const { ws, period, base, canWrite, memberName } = useWorkspace();
  const { data } = useTenantQuery<Tx[]>(period ? `/periods/${period.id}/transactions` : null);
  const remove = useAction((id: string) => api.delete(`${base}/transactions/${id}`));
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Tx | null>(null);
  const [viewing, setViewing] = useState<Tx | null>(null);
  const [member, setMember] = useState("");
  const [type, setType] = useState("");
  const [page, setPage] = useState(0);
  if (!ws || !period || !data) return <Skeleton />;

  const list = data.filter((x) => (!depositsOnly || x.type === "DEPOSIT") && (!type || x.type === type) && (!member || x.membershipId === member) && x.type !== "REVERSAL");
  const live = list.filter((x) => !x.reversed);
  const sum = (rows: Tx[]) => rows.reduce((s, x) => s + x.effect, 0);
  const amountHint = depositsOnly
    ? "Positive = paid in. Use minus (−) when money is taken from the manager; totals update above."
    : "Deposits may be negative. Other types are entered as a positive amount.";

  const txFields = (x?: Tx) => [
    { name: "membershipId", label: "Member", type: "select" as const, options: ws.members.filter((m) => !m.leftAt || m.id === x?.membershipId).map((m) => ({ value: m.id, label: m.name })), value: x?.membershipId ?? ws.members.find((m) => !m.leftAt)?.id },
    ...(depositsOnly
      ? []
      : [{ name: "type", label: "Type", type: "select" as const, value: x?.type === "REVERSAL" ? "DEPOSIT" : (x?.type ?? "DEPOSIT"), options: ["DEPOSIT", "REFUND", "WITHDRAWAL", "REIMBURSEMENT", "ADJUSTMENT"].map((v) => ({ value: v, label: v[0] + v.slice(1).toLowerCase() })) }]),
    { name: "amount", label: "Amount (৳)", type: "number" as const, step: "0.01", required: true, value: x ? formAmount(x) : undefined, hint: amountHint },
    { name: "date", label: "Date", type: "date" as const, value: x?.date ?? defaultDate(period), required: true },
    { name: "method", label: "Method", type: "select" as const, options: METHODS, value: x?.method ?? "CASH" },
    { name: "fund", label: "Fund", type: "select" as const, options: FUNDS, value: x?.fund ?? "GENERAL" },
    { name: "reference", label: "Reference / TrxID", value: x?.reference ?? "" },
    { name: "note", label: "Note", value: x?.note ?? "", hint: "Required for an adjustment" },
  ];

  return (
    <Page
      title={t(depositsOnly ? "Deposits" : "Transactions")}
      hint={depositsOnly ? "Money paid in or taken. Managers can edit or delete entries. Use a minus amount when money is taken." : "Every ledger entry of the month. Managers can edit or delete."}
      actions={canWrite && <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={15} />{depositsOnly ? t("Add deposit") : "New entry"}</button>}
    >
      <ErrorText error={remove.error} />
      {depositsOnly && (
        <StatGrid>
          <Stat label={t("Total")} value={taka(sum(live))} />
          {METHODS.slice(0, 3).map((m) => <Stat key={m.value} label={m.label} value={taka(sum(live.filter((x) => x.method === m.value)))} />)}
        </StatGrid>
      )}
      <div className="flex gap-2">
        <select className="input w-auto" aria-label="Member" value={member} onChange={(e) => { setMember(e.target.value); setPage(0); }}>
          <option value="">All members</option>
          {ws.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        {!depositsOnly && (
          <select className="input w-auto" aria-label="Type" value={type} onChange={(e) => { setType(e.target.value); setPage(0); }}>
            <option value="">All types</option>
            {["DEPOSIT", "REFUND", "WITHDRAWAL", "REIMBURSEMENT", "ADJUSTMENT"].map((v) => <option key={v} value={v}>{v.toLowerCase()}</option>)}
          </select>
        )}
      </div>

      <Card pad={false}>
        {list.length ? (
          <table className="table">
            <thead><tr><th>{t("Date")}</th><th>{t("Member")}</th><th>Type</th><th>Fund</th><th>Method</th><th>Note</th><th className="text-right!">{t("Amount")}</th><th className="text-right!">Actions</th></tr></thead>
            <tbody>
              {list.slice(page * PAGE, (page + 1) * PAGE).map((x) => (
                <tr key={x.id} className={x.reversed ? "opacity-55" : ""}>
                  <td>{dateText(x.date)}</td>
                  <td>{memberName(x.membershipId)}</td>
                  <td><Badge tone={txTone(x)}>{txLabel(x)}</Badge> {x.reversed && <Badge tone="bad">reversed</Badge>}</td>
                  <td className="text-muted">{x.fund.toLowerCase()}</td>
                  <td>{METHODS.find((m) => m.value === x.method)?.label}{x.reference && <span className="ml-1 text-xs text-muted">{x.reference}</span>}</td>
                  <td className="max-w-56 truncate text-muted" title={x.note ?? ""}>{x.note ?? "—"}</td>
                  <td className="r font-medium"><Money value={x.effect} signed /></td>
                  <td className="text-right">
                    <div className="flex justify-end gap-1">
                      <button className="btn btn-sm" onClick={() => setViewing(x)}>{t("View")}</button>
                      {canWrite && !x.reversed && (
                        <button className="btn btn-sm" onClick={() => setEditing(x)}>Edit</button>
                      )}
                      {canWrite && (
                        <button
                          className="btn btn-sm btn-danger"
                          disabled={remove.isPending}
                          onClick={() => confirm(`Delete this ${x.type.toLowerCase()} of ${taka(Math.abs(x.effect))}?`) && remove.mutate(x.id)}
                        >
                          <Trash2 size={13} />{t("Delete")}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>No entries yet.</Empty>}
        {list.length > PAGE && (
          <div className="flex justify-end gap-2 px-3 py-2">
            <button className="btn btn-sm" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
            <button className="btn btn-sm" disabled={(page + 1) * PAGE >= list.length} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        )}
      </Card>

      {adding && (
        <FormDialog
          title={depositsOnly ? t("Add deposit") : "New entry"}
          fields={txFields()}
          onSubmit={(v) => api.post(`${base}/transactions`, { type: "DEPOSIT", ...v, amount: toPoisha(v.amount), periodId: period.id, idempotencyKey: crypto.randomUUID() })}
          onClose={() => setAdding(false)}
        />
      )}
      {editing && (
        <FormDialog
          title={`Edit ${editing.type.toLowerCase()} · ${memberName(editing.membershipId)}`}
          fields={txFields(editing)}
          onSubmit={(v) => api.patch(`${base}/transactions/${editing.id}`, { ...v, type: depositsOnly ? "DEPOSIT" : v.type, amount: toPoisha(v.amount) })}
          onClose={() => setEditing(null)}
        />
      )}
      {viewing && (
        <Dialog title={`${txLabel(viewing)[0]!.toUpperCase()}${txLabel(viewing).slice(1)} details`} onClose={() => setViewing(null)}>
          <dl className="grid min-w-0 gap-3 overflow-x-hidden text-sm sm:grid-cols-[7.5rem_minmax(0,1fr)]">
            <dt className="text-muted">Member</dt>
            <dd className="min-w-0 font-medium">{memberName(viewing.membershipId)}</dd>
            <dt className="text-muted">Date</dt>
            <dd>{dateText(viewing.date)}</dd>
            <dt className="text-muted">Type</dt>
            <dd><Badge tone={txTone(viewing)}>{txLabel(viewing)}</Badge>{viewing.reversed && <> <Badge tone="bad">reversed</Badge></>}</dd>
            <dt className="text-muted">Amount</dt>
            <dd className="num text-base font-semibold"><Money value={viewing.effect} signed /></dd>
            <dt className="text-muted">Mess cash</dt>
            <dd className="num"><Money value={viewing.cashEffect} signed /></dd>
            <dt className="text-muted">Method</dt>
            <dd>{METHODS.find((m) => m.value === viewing.method)?.label ?? viewing.method}</dd>
            <dt className="text-muted">Fund</dt>
            <dd className="capitalize">{viewing.fund.toLowerCase()}</dd>
            <dt className="text-muted">Reference</dt>
            <dd className="min-w-0 break-all">{viewing.reference || "—"}</dd>
            <dt className="text-muted">Note</dt>
            <dd className="min-w-0 break-all whitespace-pre-wrap">{viewing.note || "—"}</dd>
            {viewing.createdAt && (
              <>
                <dt className="text-muted">Recorded</dt>
                <dd>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" }).format(new Date(viewing.createdAt))}</dd>
              </>
            )}
          </dl>
          <div className="mt-4 flex justify-end gap-2">
            {canWrite && !viewing.reversed && (
              <button className="btn" onClick={() => { setEditing(viewing); setViewing(null); }}>Edit</button>
            )}
            <button className="btn btn-primary" onClick={() => setViewing(null)}>Close</button>
          </div>
        </Dialog>
      )}
    </Page>
  );
}

type Kind = "RENT" | "UTILITY" | "BUA" | "OTHER";
type Settlement = { share: number; paid: number; pending: number; done: boolean };
type Bill = {
  id: string; kind: Kind; category: string; amount: number; billDate: string; dueDate: string | null; note: string | null;
  allocation: { method: string; memberIds?: string[]; amounts?: Record<string, number>; basisPoints?: Record<string, number>; weights?: Record<string, number> };
  shares: Record<string, number>;
  settlements?: Record<string, Settlement>;
  paid: number; status: "PAID" | "PARTIAL" | "PENDING" | "UNPAID";
  payments: { id: string; amount: number; source: string; payerId: string | null; date: string }[];
};

const statusTone = (s: Bill["status"]) => (s === "PAID" ? "good" : s === "PARTIAL" ? "warn" : "bad");
const statusLabel = (s: Bill["status"]) => (s === "PAID" ? "paid" : s === "PARTIAL" ? "partial" : "pending");
const defaultDueFor = (kind: Kind, p: { year: number; month: number }) => {
  const d = kind === "RENT" ? 5 : kind === "BUA" ? 10 : null;
  return d ? `${p.year}-${String(p.month).padStart(2, "0")}-${String(d).padStart(2, "0")}` : "";
};
/** Rent + bua: manager sets total + each share, starts pending, becomes paid when money is given. */
const isCollectible = (kind: Kind) => kind === "RENT" || kind === "BUA";

const KINDS: Record<Kind, { title: string; categories: string[]; setLabel: string }> = {
  RENT: { title: "House rent", categories: ["House rent", "Room rent", "Seat rent"], setLabel: "Set room rent" },
  UTILITY: { title: "Utility bills", categories: ["Electricity", "Gas", "Water", "Internet", "Service charge", "Cleaning", "Maintenance"], setLabel: "Add bill" },
  BUA: { title: "Bua bills", categories: ["Monthly salary", "Extra cooking", "Cleaning", "Bonus", "Salary advance"], setLabel: "Set bua bill" },
  OTHER: { title: "Other expenses", categories: ["Household items", "Repair", "Other"], setLabel: "Add bill" },
};

export function Bills({ kind }: { kind: Kind }) {
  const t = useT();
  const { ws, period, base, canManageBill, manages, memberName } = useWorkspace();
  const { data } = useTenantQuery<Bill[]>(period ? `/periods/${period.id}/bills` : null);
  const [form, setForm] = useState<Bill | "new" | null>(null);
  const [paying, setPaying] = useState<Bill | null>(null);
  const [voiding, setVoiding] = useState<Bill | null>(null);
  // null = auto-expand first rent/bua bill; false = user collapsed; string = that bill.
  const [open, setOpen] = useState<string | false | null>(null);
  const unpay = useAction((v: { bill: string; payment: string }) => api.delete(`${base}/bills/${v.bill}/payments/${v.payment}`));
  const settle = useAction((v: { bill: string; membershipId?: string }) => api.post(`${base}/bills/${v.bill}/settle`, { membershipId: v.membershipId }));
  if (!ws || !period || !data) return <Skeleton />;

  const canEdit = canManageBill(kind);
  const collect = isCollectible(kind);
  const myId = ws.me.membershipId;
  const meta = KINDS[kind];
  const bills = data.filter((b) => b.kind === kind);
  const total = bills.reduce((s, b) => s + b.amount, 0);
  const paid = bills.reduce((s, b) => s + b.paid, 0);
  const assigneeId = kind === "RENT" ? period.rentAssigneeId : kind === "BUA" ? period.buaAssigneeId : null;
  const dueHint = collect
    ? [
        "Manager sets the total and each member’s share. Starts as pending; mark paid when money is given.",
        kind === "RENT" ? "Last date: 5th." : "Last date: 10th.",
        assigneeId ? `Collector: ${memberName(assigneeId)}.` : manages ? "Assign a collector under Manager handover." : "",
      ].filter(Boolean).join(" ")
    : "Kept separate from the meal rate.";

  const canMarkShare = (membershipId: string) =>
    period.status !== "CLOSED" && (canEdit || membershipId === myId);

  const expandedId = open === false ? null : open ?? (collect && bills[0] ? bills[0].id : null);

  return (
    <Page
      title={t(meta.title)}
      hint={dueHint}
      actions={canEdit && (
        <button className="btn btn-primary" onClick={() => setForm("new")}>
          <Plus size={15} />{t(meta.setLabel)}
        </button>
      )}
    >
      <StatGrid>
        <Stat label={t("Total")} value={taka(total)} />
        <Stat label="Paid" value={taka(paid)} />
        <Stat label="Pending" value={<span className={total - paid ? "text-danger" : ""}>{taka(total - paid)}</span>} />
        <Stat label="Bills" value={bills.length} />
      </StatGrid>
      <ErrorText error={unpay.error ?? settle.error} />

      <Card pad={false}>
        {bills.length ? (
          <table className="table">
            <thead>
              <tr>
                <th>Bill</th>
                <th>Date</th>
                <th>Due</th>
                {!collect && <th>Split</th>}
                <th>{t("Status")}</th>
                <th className="text-right!">{t("Amount")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {bills.map((b) => {
                const isOpen = expandedId === b.id;
                const pendingPeople = Object.values(b.settlements ?? {}).filter((st) => st.share > 0 && !st.done).length;
                return (
                  <FragmentRow
                    key={b.id}
                    cols={collect ? 6 : 7}
                    expanded={isOpen}
                    row={
                      <tr>
                        <td>
                          <button
                            className="cursor-pointer font-medium hover:text-primary"
                            aria-expanded={isOpen}
                            onClick={() => setOpen(isOpen ? false : b.id)}
                          >
                            {b.category}
                          </button>
                          {b.note && <div className="text-xs text-muted">{b.note}</div>}
                          {collect && pendingPeople > 0 && (
                            <div className="text-xs text-danger">{pendingPeople} member{pendingPeople === 1 ? "" : "s"} still pending</div>
                          )}
                        </td>
                        <td>{dateText(b.billDate)}</td>
                        <td className="text-muted">{b.dueDate ? dateText(b.dueDate) : "—"}</td>
                        {!collect && <td className="text-muted">{b.allocation.method.toLowerCase()}</td>}
                        <td><Badge tone={statusTone(b.status)}>{statusLabel(b.status)}</Badge></td>
                        <td className="r font-medium">{taka(b.amount)}</td>
                        <td className="space-x-1 text-right">
                          {canEdit && (
                            <>
                              {b.paid < b.amount && !collect && (
                                <button className="btn btn-sm" onClick={() => setPaying(b)}>Mark paid</button>
                              )}
                              {b.paid < b.amount && collect && (
                                <button className="btn btn-sm" onClick={() => setPaying(b)}>Pay from mess</button>
                              )}
                              <button className="btn btn-sm" onClick={() => setForm(b)}>Edit</button>
                              <button className="btn btn-sm btn-danger" onClick={() => setVoiding(b)}>Cancel</button>
                            </>
                          )}
                        </td>
                      </tr>
                    }
                  >
                    <div className="grid gap-4 p-2 md:grid-cols-2">
                      <div>
                        <div className="label">{collect ? "Who pays · pending → paid" : "Member shares"}</div>
                        {Object.entries(b.shares)
                          .filter(([, v]) => v > 0)
                          .map(([id, v]) => {
                            const st = b.settlements?.[id];
                            const done = !!st?.done;
                            return (
                              <div key={id} className="flex items-center justify-between gap-2 border-b border-line/60 py-1.5">
                                <span>
                                  {memberName(id)}{" "}
                                  {st && <Badge tone={done ? "good" : "bad"}>{done ? "paid" : "pending"}</Badge>}
                                </span>
                                <span className="flex items-center gap-2">
                                  <span className="num font-medium">{taka(v)}</span>
                                  {st && !done && canMarkShare(id) && (
                                    <button
                                      className="btn btn-sm btn-primary"
                                      disabled={settle.isPending}
                                      onClick={() => settle.mutate({ bill: b.id, membershipId: id })}
                                    >
                                      Mark paid
                                    </button>
                                  )}
                                </span>
                              </div>
                            );
                          })}
                      </div>
                      <div>
                        <div className="label">Payment history</div>
                        {b.payments.length ? b.payments.map((p) => (
                          <div key={p.id} className="flex items-center justify-between gap-2 border-b border-line/60 py-1">
                            <span>{dateText(p.date)} · {p.source === "PERSONAL" ? `by ${memberName(p.payerId!)}` : "mess cash"}</span>
                            <span className="num">{taka(p.amount)} {canEdit && <button className="btn btn-sm btn-danger border-0" onClick={() => confirm("Remove this payment?") && unpay.mutate({ bill: b.id, payment: p.id })}>Remove</button>}</span>
                          </div>
                        )) : <p className="text-muted">Nothing paid yet — everyone is still pending.</p>}
                      </div>
                    </div>
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        ) : (
          <Empty>
            {collect
              ? canEdit
                ? `No ${meta.title.toLowerCase()} this month. Set the total and each member’s share — it starts as pending.`
                : `No ${meta.title.toLowerCase()} this month.`
              : `No ${meta.title.toLowerCase()} this month.`}
          </Empty>
        )}
      </Card>

      {form && <BillForm kind={kind} bill={form === "new" ? null : form} onClose={() => setForm(null)} />}
      {paying && (
        <FormDialog
          title={`${collect ? "Pay from mess" : "Mark paid"} · ${paying.category}`}
          submitLabel="Record payment"
          fields={[
            { name: "amount", label: "Amount (৳)", type: "number", step: "0.01", value: (paying.amount - paying.paid) / 100, required: true },
            { name: "date", label: "Date", type: "date", value: defaultDate(period), required: true },
            { name: "source", label: "Paid from", type: "select", value: "MESS_CASH", options: [{ value: "MESS_CASH", label: "Mess cash" }, { value: "PERSONAL", label: "A member’s own pocket" }] },
            { name: "payerId", label: "Who paid (own pocket only)", type: "select", options: [{ value: "", label: "—" }, ...ws.members.filter((m) => !m.leftAt).map((m) => ({ value: m.id, label: m.name }))] },
          ]}
          onSubmit={(v) => api.post(`${base}/bills/${paying.id}/payments`, { ...v, amount: toPoisha(v.amount) })}
          onClose={() => setPaying(null)}
        />
      )}
      {voiding && (
        <FormDialog title={`Cancel ${voiding.category}`} submitLabel="Cancel bill" fields={[{ name: "reason", label: "Reason", required: true, wide: true }]}
          onSubmit={(v) => api.post(`${base}/bills/${voiding.id}/void`, v)} onClose={() => setVoiding(null)} />
      )}
    </Page>
  );
}

const FragmentRow = ({ row, expanded, children, cols = 7 }: { row: React.ReactNode; expanded: boolean; children: React.ReactNode; cols?: number }) => (
  <>
    {row}
    {expanded && <tr><td colSpan={cols} className="whitespace-normal!">{children}</td></tr>}
  </>
);

const METHOD_LABELS = {
  EQUAL: "equal, among selected members",
  CUSTOM: "Custom amount per member (who pays how much)",
  PERCENTAGE: "Percentage per member",
  WEIGHTED: "By room / seat weight",
};

function BillForm({ kind, bill, onClose }: { kind: Kind; bill: Bill | null; onClose: () => void }) {
  const t = useT();
  const { ws, period, base } = useWorkspace();
  const collect = isCollectible(kind);
  const members = ws!.members.filter((m) => !m.leftAt || bill?.shares[m.id] !== undefined);
  const [requestKey] = useState(() => crypto.randomUUID());
  const [category, setCategory] = useState(bill?.category ?? KINDS[kind].categories[0]!);
  const [amount, setAmount] = useState(bill ? String(bill.amount / 100) : "");
  const [billDate, setBillDate] = useState(bill?.billDate ?? defaultDate(period!));
  const [dueDate, setDueDate] = useState(bill?.dueDate ?? defaultDueFor(kind, period!));
  const [note, setNote] = useState(bill?.note ?? "");
  const [method, setMethod] = useState<keyof typeof METHOD_LABELS>(
    (bill?.allocation.method as keyof typeof METHOD_LABELS) ?? (collect ? "CUSTOM" : "EQUAL"),
  );
  const [everyone, setEveryone] = useState(!bill?.allocation.memberIds?.length);
  const [selected, setSelected] = useState<string[]>(bill?.allocation.memberIds ?? members.map((m) => m.id));
  const [values, setValues] = useState<Record<string, string>>(() => {
    const a = bill?.allocation;
    const source = a?.amounts ?? a?.basisPoints ?? a?.weights ?? {};
    return Object.fromEntries(Object.entries(source).map(([id, v]) => [id, String(a?.weights ? v : v / 100)]));
  });
  const [paid, setPaid] = useState(collect ? "UNPAID" : "MESS_CASH");

  const entered = members.reduce((s, m) => s + (Number(values[m.id]) || 0), 0);
  const totalNum = Number(amount) || 0;
  const equalCount = method === "EQUAL" ? (everyone ? members.length : selected.length) || 1 : 0;
  const equalEach = equalCount && totalNum ? Math.round((totalNum * 100) / equalCount) / 100 : null;

  const allocation = () => {
    const pick = (scale: number) => Object.fromEntries(members.filter((m) => Number(values[m.id]) > 0).map((m) => [m.id, Math.round(Number(values[m.id]) * scale)]));
    if (method === "EQUAL") return everyone ? { method } : { method, memberIds: selected };
    if (method === "CUSTOM") return { method, amounts: pick(100) };
    if (method === "PERCENTAGE") return { method, basisPoints: pick(100) };
    return { method, weights: pick(1) };
  };
  const save = useAction(async () => {
    const body = { kind, category, amount: toPoisha(amount), billDate, dueDate: dueDate || undefined, note: note || undefined, allocation: allocation() };
    if (bill) return api.patch(`${base}/bills/${bill.id}`, body);
    return api.post(`${base}/bills`, {
      ...body,
      periodId: period!.id,
      idempotencyKey: requestKey,
      paidNow: paid === "UNPAID" ? undefined : paid === "MESS_CASH" ? { source: "MESS_CASH" } : { source: "PERSONAL", payerId: paid },
    });
  }, onClose);

  const dialogTitle = bill
    ? `Edit ${collect ? (kind === "RENT" ? "room rent" : "bua bill") : "bill"}`
    : t(KINDS[kind].setLabel);

  return (
    <Dialog title={dialogTitle} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {collect && !bill && (
          <p className="rounded-md bg-surface px-3 py-2 text-sm text-muted">
            Enter the total, then each person&apos;s share. Everyone starts as <strong>pending</strong>. When they give money, mark them <strong>paid</strong>.
          </p>
        )}
        <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
          <label><span className="label">Category</span>
            <input className="input" list="bill-categories" value={category} onChange={(e) => setCategory(e.target.value)} required />
            <datalist id="bill-categories">{KINDS[kind].categories.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
          <label>
            <span className="label">{collect ? (kind === "RENT" ? "Total room rent (৳)" : "Total bua bill (৳)") : "Total amount (৳)"}</span>
            <input className="input" type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </label>
          <label><span className="label">Bill date</span><input className="input" type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} required /></label>
          <label><span className="label">Due date</span><input className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
          {!bill && (
            <label><span className="label">Start as</span>
              <select className="input" value={paid} onChange={(e) => setPaid(e.target.value)}>
                <option value="UNPAID">Pending — mark paid when money is given</option>
                <option value="MESS_CASH">Already paid from mess cash</option>
                {members.map((m) => <option key={m.id} value={m.id}>Already paid by {m.name} (own pocket)</option>)}
              </select>
            </label>
          )}
          <label><span className="label">{collect ? "How to split" : "Split"}</span>
            <select className="input" value={method} onChange={(e) => { setMethod(e.target.value as typeof method); setValues({}); }}>
              {Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="col-span-full"><span className="label">Note</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </div>

        <fieldset className="rounded-md border border-line p-3">
          <legend className="label px-1">{collect ? "Each member&apos;s share (৳)" : "Members"}</legend>
          {method === "EQUAL" ? (
            <>
              <label className="flex items-center gap-2"><input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />Everyone who shares bills</label>
              {!everyone && (
                <div className="mt-2 grid grid-cols-2 gap-1">
                  {members.map((m) => (
                    <label key={m.id} className="flex items-center gap-2">
                      <input type="checkbox" checked={selected.includes(m.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, m.id] : selected.filter((x) => x !== m.id))} />{m.name}
                    </label>
                  ))}
                </div>
              )}
              {equalEach != null && (
                <p className="num mt-2 text-xs text-muted">
                  ≈ ৳{equalEach.toFixed(2)} each among {equalCount} member{equalCount === 1 ? "" : "s"}
                </p>
              )}
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                {members.map((m) => (
                  <label key={m.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">{m.name}{method === "WEIGHTED" && m.room ? ` (${m.room})` : ""}</span>
                    <input
                      className="input w-28"
                      type="number"
                      step={method === "WEIGHTED" ? "1" : "0.01"}
                      min="0"
                      placeholder={method === "CUSTOM" ? "0.00" : undefined}
                      value={values[m.id] ?? ""}
                      onChange={(e) => setValues({ ...values, [m.id]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <p className={`num mt-2 text-xs ${method === "CUSTOM" && totalNum > 0 && Math.abs(entered - totalNum) > 0.009 ? "text-danger" : "text-muted"}`}>
                Entered ৳{entered.toFixed(2)}
                {method === "CUSTOM" ? ` of ৳${totalNum.toFixed(2)}` : method === "PERCENTAGE" ? " of 100%" : " total weight"}
                {method === "CUSTOM" && totalNum > 0 && Math.abs(entered - totalNum) > 0.009 ? " — must match the total" : ""}
              </p>
            </>
          )}
        </fieldset>
        <ErrorText error={save.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn btn-primary" disabled={save.isPending}>{t("Save")}</button>
        </div>
      </form>
    </Dialog>
  );
}
