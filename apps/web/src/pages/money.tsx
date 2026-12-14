import { Plus } from "lucide-react";
import { useState } from "react";
import { Badge, Card, Dialog, Empty, ErrorText, FormDialog, Money, Page, Skeleton, Stat, StatGrid } from "../components/ui";
import { api, useAction, useTenantQuery, useWorkspace } from "../lib/api";
import { dateText, defaultDate, taka, toPoisha } from "../lib/format";
import { useT } from "../lib/i18n";

const METHODS = [["CASH", "Cash"], ["BKASH", "bKash"], ["NAGAD", "Nagad"], ["BANK", "Bank transfer"], ["OTHER", "Other"]].map(([value, label]) => ({ value: value!, label: label! }));
const FUNDS = [["GENERAL", "General"], ["MEAL", "Meal"], ["RENT", "Rent"], ["UTILITY", "Utility"], ["BUA", "Bua"]].map(([value, label]) => ({ value: value!, label: label! }));
const PAGE = 25;

type Tx = { id: string; membershipId: string; type: string; fund: string; effect: number; method: string; reference: string | null; note: string | null; date: string; reversed: boolean };

export function Ledger({ depositsOnly }: { depositsOnly?: boolean }) {
  const t = useT();
  const { ws, period, base, canWrite, memberName } = useWorkspace();
  const { data } = useTenantQuery<Tx[]>(period ? `/periods/${period.id}/transactions` : null);
  const [adding, setAdding] = useState(false);
  const [reversing, setReversing] = useState<Tx | null>(null);
  const [member, setMember] = useState("");
  const [type, setType] = useState("");
  const [page, setPage] = useState(0);
  if (!ws || !period || !data) return <Skeleton />;

  const list = data.filter((x) => (!depositsOnly || x.type === "DEPOSIT") && (!type || x.type === type) && (!member || x.membershipId === member));
  const live = list.filter((x) => !x.reversed && x.type !== "REVERSAL");
  const sum = (rows: Tx[]) => rows.reduce((s, x) => s + x.effect, 0);

  return (
    <Page
      title={t(depositsOnly ? "Deposits" : "Transactions")}
      hint={depositsOnly ? "Money members have paid in. Entries are never edited; a wrong one is reversed." : "Every ledger entry of the month."}
      actions={canWrite && <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={15} />{depositsOnly ? t("Add deposit") : "New entry"}</button>}
    >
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
            {["DEPOSIT", "REFUND", "WITHDRAWAL", "REIMBURSEMENT", "ADJUSTMENT", "REVERSAL"].map((v) => <option key={v} value={v}>{v.toLowerCase()}</option>)}
          </select>
        )}
      </div>

      <Card pad={false}>
        {list.length ? (
          <table className="table">
            <thead><tr><th>{t("Date")}</th><th>{t("Member")}</th><th>Type</th><th>Fund</th><th>Method</th><th>Note</th><th className="text-right!">{t("Amount")}</th><th /></tr></thead>
            <tbody>
              {list.slice(page * PAGE, (page + 1) * PAGE).map((x) => (
                <tr key={x.id} className={x.reversed ? "opacity-55" : ""}>
                  <td>{dateText(x.date)}</td>
                  <td>{memberName(x.membershipId)}</td>
                  <td><Badge>{x.type.toLowerCase()}</Badge> {x.reversed && <Badge tone="bad">reversed</Badge>}</td>
                  <td className="text-muted">{x.fund.toLowerCase()}</td>
                  <td>{METHODS.find((m) => m.value === x.method)?.label}{x.reference && <span className="ml-1 text-xs text-muted">{x.reference}</span>}</td>
                  <td className="max-w-56 truncate text-muted" title={x.note ?? ""}>{x.note ?? "—"}</td>
                  <td className="r font-medium"><Money value={x.effect} signed /></td>
                  <td className="text-right">{canWrite && !x.reversed && x.type !== "REVERSAL" && <button className="btn btn-sm" onClick={() => setReversing(x)}>Reverse</button>}</td>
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
          fields={[
            { name: "membershipId", label: "Member", type: "select", options: ws.members.filter((m) => !m.leftAt).map((m) => ({ value: m.id, label: m.name })), value: ws.members.find((m) => !m.leftAt)?.id },
            ...(depositsOnly ? [] : [{ name: "type", label: "Type", type: "select" as const, value: "DEPOSIT", options: ["DEPOSIT", "REFUND", "WITHDRAWAL", "REIMBURSEMENT", "ADJUSTMENT"].map((v) => ({ value: v, label: v[0] + v.slice(1).toLowerCase() })) }]),
            { name: "amount", label: "Amount (৳)", type: "number", step: "0.01", required: true },
            { name: "date", label: "Date", type: "date", value: defaultDate(period), required: true },
            { name: "method", label: "Method", type: "select", options: METHODS, value: "CASH" },
            { name: "fund", label: "Fund", type: "select", options: FUNDS, value: "GENERAL" },
            { name: "reference", label: "Reference / TrxID" },
            { name: "note", label: "Note", hint: "Required for an adjustment" },
          ]}
          onSubmit={(v) => api.post(`${base}/transactions`, { type: "DEPOSIT", ...v, amount: toPoisha(v.amount), periodId: period.id, idempotencyKey: crypto.randomUUID() })}
          onClose={() => setAdding(false)}
        />
      )}
      {reversing && (
        <FormDialog
          title={`Reverse ${taka(Math.abs(reversing.effect))} · ${memberName(reversing.membershipId)}`}
          submitLabel="Reverse entry"
          fields={[{ name: "reason", label: "Reason", required: true, wide: true }]}
          onSubmit={(v) => api.post(`${base}/transactions/${reversing.id}/reverse`, v)}
          onClose={() => setReversing(null)}
        />
      )}
    </Page>
  );
}

type Kind = "RENT" | "UTILITY" | "BUA" | "OTHER";
type Bill = {
  id: string; kind: Kind; category: string; amount: number; billDate: string; dueDate: string | null; note: string | null;
  allocation: { method: string; memberIds?: string[]; amounts?: Record<string, number>; basisPoints?: Record<string, number>; weights?: Record<string, number> };
  shares: Record<string, number>; paid: number; status: "PAID" | "PARTIAL" | "UNPAID";
  payments: { id: string; amount: number; source: string; payerId: string | null; date: string }[];
};

const KINDS: Record<Kind, { title: string; categories: string[] }> = {
  RENT: { title: "House rent", categories: ["House rent", "Room rent", "Seat rent"] },
  UTILITY: { title: "Utility bills", categories: ["Electricity", "Gas", "Water", "Internet", "Service charge", "Cleaning", "Maintenance"] },
  BUA: { title: "Bua bills", categories: ["Monthly salary", "Extra cooking", "Cleaning", "Bonus", "Salary advance"] },
  OTHER: { title: "Other expenses", categories: ["Household items", "Repair", "Other"] },
};

export function Bills({ kind }: { kind: Kind }) {
  const t = useT();
  const { ws, period, base, canWrite, memberName } = useWorkspace();
  const { data } = useTenantQuery<Bill[]>(period ? `/periods/${period.id}/bills` : null);
  const [form, setForm] = useState<Bill | "new" | null>(null);
  const [paying, setPaying] = useState<Bill | null>(null);
  const [voiding, setVoiding] = useState<Bill | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const unpay = useAction((v: { bill: string; payment: string }) => api.delete(`${base}/bills/${v.bill}/payments/${v.payment}`));
  if (!ws || !period || !data) return <Skeleton />;

  const meta = KINDS[kind];
  const bills = data.filter((b) => b.kind === kind);
  const total = bills.reduce((s, b) => s + b.amount, 0);
  const paid = bills.reduce((s, b) => s + b.paid, 0);

  return (
    <Page title={t(meta.title)} hint="Kept separate from the meal rate." actions={canWrite && <button className="btn btn-primary" onClick={() => setForm("new")}><Plus size={15} />{t("Add bill")}</button>}>
      <StatGrid>
        <Stat label={t("Total")} value={taka(total)} />
        <Stat label="Paid" value={taka(paid)} />
        <Stat label="Outstanding" value={taka(total - paid)} />
        <Stat label="Bills" value={bills.length} />
      </StatGrid>
      <ErrorText error={unpay.error} />

      <Card pad={false}>
        {bills.length ? (
          <table className="table">
            <thead><tr><th>Bill</th><th>Date</th><th>Due</th><th>Split</th><th>{t("Status")}</th><th className="text-right!">{t("Amount")}</th><th /></tr></thead>
            <tbody>
              {bills.map((b) => (
                <FragmentRow key={b.id} expanded={open === b.id}
                  row={
                    <tr>
                      <td><button className="cursor-pointer font-medium hover:text-primary" aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? null : b.id)}>{b.category}</button>{b.note && <div className="text-xs text-muted">{b.note}</div>}</td>
                      <td>{dateText(b.billDate)}</td>
                      <td className="text-muted">{b.dueDate ? dateText(b.dueDate) : "—"}</td>
                      <td className="text-muted">{b.allocation.method.toLowerCase()}</td>
                      <td><Badge tone={b.status === "PAID" ? "good" : b.status === "PARTIAL" ? "warn" : "bad"}>{b.status.toLowerCase()}</Badge></td>
                      <td className="r font-medium">{taka(b.amount)}</td>
                      <td className="space-x-1 text-right">
                        {canWrite && (
                          <>
                            {b.paid < b.amount && <button className="btn btn-sm" onClick={() => setPaying(b)}>Pay</button>}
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
                      <div className="label">Member shares</div>
                      {Object.entries(b.shares).map(([id, v]) => <div key={id} className="flex justify-between border-b border-line/60 py-1"><span>{memberName(id)}</span><span className="num">{taka(v)}</span></div>)}
                    </div>
                    <div>
                      <div className="label">Payment history</div>
                      {b.payments.length ? b.payments.map((p) => (
                        <div key={p.id} className="flex items-center justify-between gap-2 border-b border-line/60 py-1">
                          <span>{dateText(p.date)} · {p.source === "PERSONAL" ? `by ${memberName(p.payerId!)}` : "mess cash"}</span>
                          <span className="num">{taka(p.amount)} {canWrite && <button className="btn btn-sm btn-danger border-0" onClick={() => confirm("Remove this payment?") && unpay.mutate({ bill: b.id, payment: p.id })}>Remove</button>}</span>
                        </div>
                      )) : <p className="text-muted">Nothing paid yet.</p>}
                    </div>
                  </div>
                </FragmentRow>
              ))}
            </tbody>
          </table>
        ) : <Empty>No {meta.title.toLowerCase()} this month.</Empty>}
      </Card>

      {form && <BillForm kind={kind} bill={form === "new" ? null : form} onClose={() => setForm(null)} />}
      {paying && (
        <FormDialog
          title={`Pay ${paying.category}`}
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

const FragmentRow = ({ row, expanded, children }: { row: React.ReactNode; expanded: boolean; children: React.ReactNode }) => (
  <>
    {row}
    {expanded && <tr><td colSpan={7} className="whitespace-normal!">{children}</td></tr>}
  </>
);

const METHOD_LABELS = { EQUAL: "Equal, among selected members", CUSTOM: "Custom amount per member", PERCENTAGE: "Percentage per member", WEIGHTED: "By room / seat weight" };

function BillForm({ kind, bill, onClose }: { kind: Kind; bill: Bill | null; onClose: () => void }) {
  const t = useT();
  const { ws, period, base } = useWorkspace();
  const members = ws!.members.filter((m) => !m.leftAt || bill?.shares[m.id] !== undefined);
  const [requestKey] = useState(() => crypto.randomUUID());
  const [category, setCategory] = useState(bill?.category ?? KINDS[kind].categories[0]!);
  const [amount, setAmount] = useState(bill ? String(bill.amount / 100) : "");
  const [billDate, setBillDate] = useState(bill?.billDate ?? defaultDate(period!));
  const [dueDate, setDueDate] = useState(bill?.dueDate ?? "");
  const [note, setNote] = useState(bill?.note ?? "");
  const [method, setMethod] = useState<keyof typeof METHOD_LABELS>((bill?.allocation.method as keyof typeof METHOD_LABELS) ?? "EQUAL");
  const [everyone, setEveryone] = useState(!bill?.allocation.memberIds?.length);
  const [selected, setSelected] = useState<string[]>(bill?.allocation.memberIds ?? members.map((m) => m.id));
  const [values, setValues] = useState<Record<string, string>>(() => {
    const a = bill?.allocation;
    const source = a?.amounts ?? a?.basisPoints ?? a?.weights ?? {};
    return Object.fromEntries(Object.entries(source).map(([id, v]) => [id, String(a?.weights ? v : v / 100)]));
  });
  const [paid, setPaid] = useState("MESS_CASH");

  const entered = members.reduce((s, m) => s + (Number(values[m.id]) || 0), 0);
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

  return (
    <Dialog title={bill ? "Edit bill" : t("Add bill")} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="grid grid-cols-2 gap-3">
          <label><span className="label">Category</span>
            <input className="input" list="bill-categories" value={category} onChange={(e) => setCategory(e.target.value)} required />
            <datalist id="bill-categories">{KINDS[kind].categories.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
          <label><span className="label">Total amount (৳)</span><input className="input" type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
          <label><span className="label">Bill date</span><input className="input" type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} required /></label>
          <label><span className="label">Due date</span><input className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
          {!bill && (
            <label><span className="label">Payment</span>
              <select className="input" value={paid} onChange={(e) => setPaid(e.target.value)}>
                <option value="MESS_CASH">Paid from mess cash</option>
                <option value="UNPAID">Not paid yet</option>
                {members.map((m) => <option key={m.id} value={m.id}>Paid by {m.name} (own pocket)</option>)}
              </select>
            </label>
          )}
          <label><span className="label">Split</span>
            <select className="input" value={method} onChange={(e) => { setMethod(e.target.value as typeof method); setValues({}); }}>
              {Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="col-span-2"><span className="label">Note</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </div>

        <fieldset className="rounded-md border border-line p-3">
          <legend className="label px-1">Members</legend>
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
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                {members.map((m) => (
                  <label key={m.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">{m.name}{method === "WEIGHTED" && m.room ? ` (${m.room})` : ""}</span>
                    <input className="input w-24" type="number" step={method === "WEIGHTED" ? "1" : "0.01"} min="0" value={values[m.id] ?? ""} onChange={(e) => setValues({ ...values, [m.id]: e.target.value })} />
                  </label>
                ))}
              </div>
              <p className="num mt-2 text-xs text-muted">
                Entered {entered.toFixed(2)}{method === "CUSTOM" ? ` of ৳${Number(amount || 0).toFixed(2)}` : method === "PERCENTAGE" ? " of 100%" : " total weight"}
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
