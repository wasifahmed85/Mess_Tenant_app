import { Download, Printer } from "lucide-react";
import { useState } from "react";
import { Badge, Card, Empty, ErrorText, FormDialog, Money, Page, Skeleton, Stat, StatGrid } from "../components/ui";
import { api, saveFile, Statement, useAction, useTenantQuery, useWorkspace } from "../lib/api";
import { dateText, monthName, num, rate, taka } from "../lib/format";
import { useT } from "../lib/i18n";
import { useStore } from "../lib/store";

export function Reports() {
  const t = useT();
  const { ws, period, base } = useWorkspace();
  const { data: s } = useTenantQuery<Statement>(period ? `/periods/${period.id}/statement` : null);
  const [error, setError] = useState<unknown>(null);
  if (!ws || !period || !s) return <Skeleton />;
  const file = `statement-${period.year}-${String(period.month).padStart(2, "0")}`;
  const download = (format: "csv" | "xlsx" | "pdf") => saveFile(`${base}/periods/${period.id}/export?format=${format}`, `${file}.${format}`).then(() => setError(null), setError);
  const col = (pick: (m: Statement["members"][number]) => number) => taka(s.members.reduce((a, m) => a + pick(m), 0));
  const cols: [string, (m: Statement["members"][number]) => number][] = [
    ["Opening", (m) => m.opening], ["Deposits", (m) => m.deposits], ["Own pocket", (m) => m.credits], ["Adjust", (m) => m.adjustments],
    ["Withdrawn", (m) => m.debits], ["Meal cost", (m) => m.mealCost], ["Rent", (m) => m.shares.RENT], ["Utility", (m) => m.shares.UTILITY],
    ["Bua", (m) => m.shares.BUA], ["Other", (m) => m.shares.OTHER],
  ];

  return (
    <Page
      title={t("Reports")}
      actions={
        <>
          <button className="btn btn-primary" onClick={() => download("pdf")}><Download size={15} />PDF</button>
          <button className="btn" onClick={() => download("xlsx")}><Download size={15} />Excel</button>
          <button className="btn" onClick={() => download("csv")}><Download size={15} />CSV</button>
          <button className="btn" onClick={() => print()}><Printer size={15} />Print</button>
        </>
      }
    >
      <ErrorText error={error} />
      <div>
        <h2 className="text-base font-semibold">{ws.name} — {monthName(period)}</h2>
        <p className="text-sm text-muted">
          {t("Manager")}: {ws.members.find((m) => m.id === period.managerId)?.name} · generated {dateText(new Date().toISOString())} · {period.status === "CLOSED" ? "final" : "preview, month still open"}
        </p>
      </div>
      <StatGrid>
        <Stat label={t("Bazar expenses")} value={taka(s.mealExpense)} />
        <Stat label={t("Total meals")} value={num(s.totalMealUnits / 10000)} />
        <Stat label={t("Meal rate")} value={rate(s.mealRate)} />
        <Stat label={t("Mess cash")} value={taka(s.cash)} />
      </StatGrid>
      <Card title="Member statement" pad={false}>
        <table className="table">
          <thead>
            <tr><th>{t("Member")}</th><th className="text-right!">{t("Meals")}</th>{cols.map(([h]) => <th key={h} className="text-right!">{h}</th>)}<th className="text-right!">{t("Balance")}</th></tr>
          </thead>
          <tbody>
            {s.members.map((m) => (
              <tr key={m.id}>
                <td className="font-medium">{m.name}</td><td className="r">{num(m.meals)}</td>
                {cols.map(([h, pick]) => <td key={h} className="r">{taka(pick(m))}</td>)}
                <td className="r font-semibold"><Money value={m.balance} signed /></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td>{t("Total")}</td><td className="r">{num(s.totalMealUnits / 10000)}</td>
              {cols.map(([h, pick]) => <td key={h} className="r">{col(pick)}</td>)}
              <td className="r">{col((m) => m.balance)}</td>
            </tr>
          </tfoot>
        </table>
      </Card>
    </Page>
  );
}

type Review = {
  status: string; canClose: boolean; statement: Statement; issues: { level: "block" | "warn"; message: string }[];
  next: { year: number; month: number }; unpaidBills: number; outstandingDues: number; advances: number;
  currentManager: { id: string; name: string };
  nomination: { id: string; nomineeId: string; nomineeName: string; status: string; notes: string | null; mine: boolean } | null;
  history: { year: number; month: number; name: string; startedAt: string; endedAt: string | null }[];
};

export function MonthlyAccounts() {
  const t = useT();
  const { ws, period, base, manages } = useWorkspace();
  const setPeriod = useStore((s) => s.setPeriod);
  const { data } = useTenantQuery<Review>(period ? `/periods/${period.id}/review` : null);
  const [reopening, setReopening] = useState(false);
  const [pdfError, setPdfError] = useState<unknown>(null);
  const close = useAction(
    () => api.post<{ nextPeriodId: string }>(`${base}/periods/${period!.id}/close`),
    async (r) => {
      const file = `statement-${period!.year}-${String(period!.month).padStart(2, "0")}.pdf`;
      try {
        await saveFile(`${base}/periods/${period!.id}/export?format=pdf`, file);
      } catch (e) {
        setPdfError(e);
      }
      setPeriod(r.nextPeriodId);
    },
  );
  if (!ws || !period || !data) return <Skeleton />;
  const s = data.statement;
  const closed = data.status === "CLOSED";
  const blocked = data.issues.some((i) => i.level === "block");
  const pdfName = `statement-${period.year}-${String(period.month).padStart(2, "0")}.pdf`;
  const downloadMonthPdf = () => saveFile(`${base}/periods/${period.id}/export?format=pdf`, pdfName).then(() => setPdfError(null), setPdfError);
  const myId = ws.me.membershipId;
  const downloadMine = () =>
    myId &&
    saveFile(`${base}/periods/${period.id}/members/${myId}/export.pdf`, `my-statement-${period.year}-${String(period.month).padStart(2, "0")}.pdf`).then(
      () => setPdfError(null),
      setPdfError,
    );

  return (
    <Page
      title={t("Monthly accounts")}
      hint={`${monthName(period)} · ${closed ? "closed and read-only" : "open"}`}
      actions={
        <>
          <button className="btn btn-primary" onClick={() => downloadMonthPdf()}><Download size={15} />Month PDF</button>
          {myId && <button className="btn" onClick={() => downloadMine()}><Download size={15} />My PDF</button>}
          {closed && (manages || ws.me.isOwner) && <button className="btn" onClick={() => setReopening(true)}>Reopen month</button>}
        </>
      }
    >
      <ErrorText error={pdfError} />
      <StatGrid>
        <Stat label={t("Total meals")} value={num(s.totalMealUnits / 10000)} />
        <Stat label={t("Meal rate")} value={rate(s.mealRate)} />
        <Stat label={t("Meal deposits")} value={taka(s.members.reduce((a, m) => a + m.deposits, 0))} />
        <Stat label={t("Bazar expenses")} value={taka(s.mealExpense)} />
        <Stat label="Rent + utility + Bua + other" value={taka(s.totalBills)} />
        <Stat label="Bills not yet paid" value={taka(data.unpaidBills)} />
        <Stat label={t("Outstanding dues")} value={taka(data.outstandingDues)} />
        <Stat label={t("Member advances")} value={taka(data.advances)} />
      </StatGrid>

      <Card title="Cash reconciliation">
        <dl className="num max-w-md space-y-1 text-sm">
          <Line label="Member advances" value={data.advances} />
          <Line label="less outstanding dues" value={-data.outstandingDues} />
          <Line label="plus bills not yet paid" value={data.unpaidBills} />
          <Line label="Mess cash that should be in hand" value={s.cash} strong />
        </dl>
        <p className="mt-2 text-xs text-muted">Count the cash, bKash and bank money and compare it with this figure. A small gap can come from opening cash set differently from opening balances.</p>
      </Card>

      {!closed && (
        <Card title={`Close ${monthName(period)}`}>
          <ul className="mb-3 space-y-1 text-sm">
            {data.issues.map((i) => <li key={i.message} className={i.level === "block" ? "text-danger" : "text-warning"}>{i.level === "block" ? "Must fix: " : "Check: "}{i.message}</li>)}
            {!data.issues.length && <li className="text-success">No problems found.</li>}
          </ul>
          <p className="mb-3 text-sm text-muted">
            Closing freezes this month, carries every balance and the cash into {monthName(data.next)}, hands the manager role to the accepted nominee, and downloads the full month PDF.
          </p>
          {data.canClose ? (
            <button className="btn btn-primary" disabled={blocked || close.isPending} onClick={() => confirm(`Finalise ${monthName(period)}? A PDF of the full month will download.`) && close.mutate()}>
              {close.isPending ? "Closing…" : "Finalise month"}
            </button>
          ) : <p className="text-sm text-muted">Only this month’s manager can close it.</p>}
          <ErrorText error={close.error} />
        </Card>
      )}

      <Card title="All months" pad={false}>
        <table className="table">
          <thead><tr><th>Month</th><th>{t("Status")}</th><th>{t("Manager")}</th><th /></tr></thead>
          <tbody>
            {ws.periods.map((p) => (
              <tr key={p.id}>
                <td>{monthName(p)}</td>
                <td><Badge tone={p.status === "CLOSED" ? "neutral" : "good"}>{p.status.toLowerCase()}</Badge></td>
                <td>{ws.members.find((m) => m.id === p.managerId)?.name}</td>
                <td className="text-right"><button className="btn btn-sm" onClick={() => setPeriod(p.id)} disabled={p.id === period.id}>View</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {reopening && (
        <FormDialog title={`Reopen ${monthName(period)}`} submitLabel="Reopen" fields={[{ name: "reason", label: "Why is a correction needed?", required: true, wide: true }]}
          onSubmit={(v) => api.post(`${base}/periods/${period.id}/reopen`, v)} onClose={() => setReopening(false)} />
      )}
    </Page>
  );
}

const Line = ({ label, value, strong }: { label: string; value: number; strong?: boolean }) => (
  <div className={`flex justify-between ${strong ? "border-t border-line pt-1 font-semibold" : ""}`}><dt>{label}</dt><dd>{taka(value)}</dd></div>
);

export function Handover() {
  const t = useT();
  const { ws, period, base, manages, memberName } = useWorkspace();
  const { data } = useTenantQuery<Review>(period ? `/periods/${period.id}/review` : null);
  const [dialog, setDialog] = useState<"nominate" | "appoint" | "assignees" | null>(null);
  const respond = useAction((accept: boolean) => api.post(`${base}/nominations/${data!.nomination!.id}/respond`, { accept }));
  if (!ws || !period || !data) return <Skeleton />;
  const open = data.status !== "CLOSED";
  const candidates = ws.members.filter((m) => !m.leftAt && m.hasAccount).map((m) => ({ value: m.id, label: m.name }));
  const assigneeOptions = [{ value: "", label: "Only the manager (no assignee)" }, ...ws.members.filter((m) => !m.leftAt).map((m) => ({ value: m.id, label: m.name }))];
  const canAssign = open && (manages || ws.me.isOwner || ws.me.isSuperAdmin);

  return (
    <Page
      title={t("Manager handover")}
      actions={
        open && (
          <>
            {canAssign && <button className="btn" onClick={() => setDialog("appoint")}>Change this month’s manager</button>}
            {canAssign && <button className="btn" onClick={() => setDialog("assignees")}>Assign rent / bua collectors</button>}
            {(manages || ws.me.isOwner) && <button className="btn btn-primary" onClick={() => setDialog("nominate")}>Nominate next manager</button>}
          </>
        )
      }
    >
      <StatGrid>
        <Stat label="Current manager" value={data.currentManager.name} note={monthName(period)} />
        <Stat label="Next manager" value={data.nomination?.status === "DECLINED" ? "Declined" : (data.nomination?.nomineeName ?? "Not chosen")} note={data.nomination ? data.nomination.status.toLowerCase() : "stays with the current one"} />
        <Stat label="Takes effect" value={monthName(data.next)} note="when this month is closed" />
        <Stat label="Month status" value={data.status.toLowerCase()} />
        <Stat label="Cash balance" value={taka(data.statement.cash)} />
        <Stat label="Pending from members" value={taka(data.outstandingDues)} />
        <Stat label="Owed to members" value={taka(data.advances)} />
        <Stat label="Unsettled bills" value={taka(data.unpaidBills)} />
      </StatGrid>

      <Card title="Bill collectors this month">
        <p className="mb-3 text-sm text-muted">
          Manager can assign someone else to create, edit and collect only house rent and/or bua bills. They cannot change meals, deposits or other settings.
        </p>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div className="rounded-md border border-line px-3 py-2">
            <dt className="text-xs text-muted">Room rent collector</dt>
            <dd className="font-medium">{period.rentAssigneeId ? memberName(period.rentAssigneeId) : "Manager only"}</dd>
          </div>
          <div className="rounded-md border border-line px-3 py-2">
            <dt className="text-xs text-muted">Bua bill collector</dt>
            <dd className="font-medium">{period.buaAssigneeId ? memberName(period.buaAssigneeId) : "Manager only"}</dd>
          </div>
        </dl>
        {canAssign && (
          <button className="btn btn-sm mt-3" onClick={() => setDialog("assignees")}>Change collectors</button>
        )}
      </Card>

      {data.nomination?.notes && <Card title="Handover notes"><p className="text-sm whitespace-pre-wrap">{data.nomination.notes}</p></Card>}
      {data.nomination?.status === "PENDING" && (data.nomination.mine || ws.me.isSuperAdmin) && open && (
        <Card title="You have been nominated">
          <p className="mb-3 text-sm">Accept to become manager for {monthName(data.next)}.</p>
          <div className="flex gap-2">
            <button className="btn btn-primary" onClick={() => respond.mutate(true)}>Accept</button>
            <button className="btn" onClick={() => respond.mutate(false)}>Decline</button>
          </div>
          <ErrorText error={respond.error} />
        </Card>
      )}

      <Card title="Manager history" pad={false}>
        {data.history.length ? (
          <table className="table">
            <thead><tr><th>Month</th><th>{t("Manager")}</th><th>From</th><th>Until</th></tr></thead>
            <tbody>
              {data.history.map((h, i) => (
                <tr key={i}><td>{monthName(h)}</td><td>{h.name}</td><td>{dateText(h.startedAt)}</td><td>{h.endedAt ? dateText(h.endedAt) : "now"}</td></tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>No history yet.</Empty>}
      </Card>

      {dialog === "nominate" && (
        <FormDialog
          title="Nominate next manager"
          submitLabel="Nominate"
          fields={[
            { name: "member", label: "Member (needs an account)", type: "select", options: candidates, value: candidates[0]?.value, wide: true },
            { name: "notes", label: "Handover notes", type: "textarea", wide: true },
          ]}
          onSubmit={(v) => api.post(`${base}/nominations`, { periodId: period.id, nomineeId: v.member, notes: v.notes })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "appoint" && (
        <FormDialog
          title="Change manager"
          submitLabel="Appoint"
          fields={[
            { name: "member", label: "Member (needs an account)", type: "select", options: candidates, value: candidates[0]?.value, wide: true },
          ]}
          onSubmit={(v) => api.post(`${base}/manager`, { periodId: period.id, membershipId: v.member })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "assignees" && (
        <FormDialog
          title="Assign rent / bua collectors"
          submitLabel="Save"
          fields={[
            {
              name: "rentAssigneeId",
              label: "Room rent collector",
              type: "select",
              options: assigneeOptions,
              value: period.rentAssigneeId ?? "",
              hint: "Can add, edit and mark house rent paid",
              wide: true,
            },
            {
              name: "buaAssigneeId",
              label: "Bua bill collector",
              type: "select",
              options: assigneeOptions,
              value: period.buaAssigneeId ?? "",
              hint: "Can add, edit and mark bua bills paid",
              wide: true,
            },
          ]}
          onSubmit={(v) =>
            api.post(`${base}/bill-assignees`, {
              periodId: period.id,
              rentAssigneeId: v.rentAssigneeId || null,
              buaAssigneeId: v.buaAssigneeId || null,
            })
          }
          onClose={() => setDialog(null)}
        />
      )}
    </Page>
  );
}
