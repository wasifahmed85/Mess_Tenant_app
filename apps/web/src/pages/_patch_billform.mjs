import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const p = path.join(dir, "money.tsx");
const text = fs.readFileSync(p, "utf8");
const marker = "const FragmentRow = ";
const idx = text.indexOf(marker);
if (idx < 0) throw new Error("marker not found");

const newTail = `const FragmentRow = ({ row, expanded, children, cols = 7 }: { row: React.ReactNode; expanded: boolean; children: React.ReactNode; cols?: number }) => (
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
    if (bill) return api.patch(\`\${base}/bills/\${bill.id}\`, body);
    return api.post(\`\${base}/bills\`, {
      ...body,
      periodId: period!.id,
      idempotencyKey: requestKey,
      paidNow: paid === "UNPAID" ? undefined : paid === "MESS_CASH" ? { source: "MESS_CASH" } : { source: "PERSONAL", payerId: paid },
    });
  }, onClose);

  const dialogTitle = bill
    ? \`Edit \${collect ? (kind === "RENT" ? "room rent" : "bua bill") : "bill"}\`
    : t(KINDS[kind].setLabel);

  return (
    <Dialog title={dialogTitle} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {collect && !bill && (
          <p className="rounded-md bg-surface px-3 py-2 text-sm text-muted">
            Enter the total, then each person's share. Everyone starts as <strong>pending</strong>. When they give money, mark them <strong>paid</strong>.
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
          <legend className="label px-1">{collect ? "Each member's share (৳)" : "Members"}</legend>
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
                    <span className="truncate">{m.name}{method === "WEIGHTED" && m.room ? \` (\${m.room})\` : ""}</span>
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
              <p className={\`num mt-2 text-xs \${method === "CUSTOM" && totalNum > 0 && Math.abs(entered - totalNum) > 0.009 ? "text-danger" : "text-muted"}\`}>
                Entered ৳{entered.toFixed(2)}
                {method === "CUSTOM" ? \` of ৳\${totalNum.toFixed(2)}\` : method === "PERCENTAGE" ? " of 100%" : " total weight"}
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
`;

fs.writeFileSync(p, text.slice(0, idx) + newTail);
console.log("patched", p);
