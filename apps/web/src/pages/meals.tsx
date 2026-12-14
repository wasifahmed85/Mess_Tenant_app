import { ChevronLeft, ChevronRight } from "lucide-react";
import { KeyboardEvent, useEffect, useState } from "react";
import { useBlocker } from "react-router";
import { Card, Dialog, ErrorText, Page, Skeleton } from "../components/ui";
import { api, useAction, useTenantQuery, useWorkspace } from "../lib/api";
import { dateText, defaultDate, monthDates, monthName, num } from "../lib/format";
import { useT } from "../lib/i18n";
import { useStore } from "../lib/store";

type Grid = {
  members: { id: string; name: string; active: boolean }[];
  entries: { membershipId: string; mealTypeId: string; date: string; quantity: number; weight: number }[];
};
const key = (member: string, date: string, type: string) => `${member}|${date}|${type}`;

export function Meals() {
  const t = useT();
  const { ws, period, base, canWrite } = useWorkspace();
  const { data } = useTenantQuery<Grid>(period ? `/periods/${period.id}/meals` : null);
  const [typeId, setTypeId] = useState<string>();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [view, setView] = useState<"grid" | "day">(() => (matchMedia("(max-width: 768px)").matches ? "day" : "grid"));
  const [day, setDay] = useState<string>();
  const [bulk, setBulk] = useState(false);
  const [saved, setSaved] = useState("");
  const dirty = Object.keys(draft).length > 0;

  const save = useAction(
    (entries: object[]) => api.put<{ changed: number }>(`${base}/meals`, { periodId: period!.id, entries }),
    (r) => {
      setDraft({});
      setSaved(`Saved ${r.changed} change${r.changed === 1 ? "" : "s"}`);
    },
  );

  // Protect unsaved typing from navigation and tab close.
  const blocker = useBlocker(dirty);
  useEffect(() => {
    useStore.setState({ unsaved: dirty });
    return () => useStore.setState({ unsaved: false });
  }, [dirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!ws || !period || !data) return <Skeleton />;
  const types = ws.mealTypes.filter((m) => m.active || data.entries.some((e) => e.mealTypeId === m.id));
  const type = types.find((x) => x.id === typeId) ?? types[0]!;
  const dates = monthDates(period);
  const selectedDay = day ?? defaultDate(period);
  const stored = new Map(data.entries.map((e) => [key(e.membershipId, e.date, e.mealTypeId), e]));

  const text = (member: string, date: string) => {
    const k = key(member, date, type.id);
    return draft[k] ?? (stored.has(k) ? String(stored.get(k)!.quantity / 100) : "");
  };
  const amount = (member: string, date: string) => Number(text(member, date)) || 0;
  const invalid = (v: string) => v !== "" && !(Number(v) >= 0 && Number(v) <= 20 && Number.isInteger(Math.round(Number(v) * 10000) / 100));

  const set = (member: string, date: string, value: string) => {
    setSaved("");
    setDraft((d) => {
      const k = key(member, date, type.id);
      const original = stored.has(k) ? String(stored.get(k)!.quantity / 100) : "";
      const next = { ...d, [k]: value };
      if (value === original) delete next[k];
      return next;
    });
  };

  const submit = () => {
    const entries = Object.entries(draft).map(([k, v]) => {
      const [membershipId, date, mealTypeId] = k.split("|");
      return { membershipId, date, mealTypeId, quantity: Math.round((Number(v) || 0) * 100) };
    });
    save.mutate(entries);
  };

  const move = (e: KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
    const delta = { ArrowUp: [-1, 0], ArrowDown: [1, 0], Enter: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!delta) return;
    const target = document.querySelector<HTMLInputElement>(`[data-cell="${row + delta[0]!}:${col + delta[1]!}"]`);
    if (target) {
      e.preventDefault();
      target.focus();
      target.select();
    }
  };

  const hasBad = Object.values(draft).some(invalid);
  const memberTotal = (id: string) => dates.reduce((s, d) => s + amount(id, d), 0);
  const dayTotal = (date: string) => data.members.reduce((s, m) => s + amount(m.id, date), 0);

  return (
    <Page
      title={t("Meals")}
      hint={`${monthName(period)}${canWrite ? " · type a number, move with arrow keys or Enter" : " · view only"}`}
      actions={
        <>
          {types.length > 1 && (
            <select className="input w-auto" value={type.id} onChange={(e) => setTypeId(e.target.value)} aria-label="Meal type">
              {types.map((x) => <option key={x.id} value={x.id}>{x.name} (×{x.weight / 100})</option>)}
            </select>
          )}
          <button className="btn" onClick={() => setView(view === "grid" ? "day" : "grid")}>{t(view === "grid" ? "Daily view" : "Month grid")}</button>
          {canWrite && <button className="btn" onClick={() => setBulk(true)}>{t("Bulk fill")}</button>}
        </>
      }
    >
      {view === "grid" ? (
        <Card pad={false}>
          <div className="max-h-[70dvh] overflow-auto">
            <table className="num border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className="sticky top-0 left-0 z-20 min-w-32 border-r border-b border-line bg-surface px-3 py-2 text-left text-xs text-muted">Member</th>
                  {dates.map((d) => <th key={d} className="sticky top-0 z-10 w-11 border-b border-line bg-surface py-2 text-center text-xs font-medium text-muted">{Number(d.slice(8))}</th>)}
                  <th className="sticky top-0 right-0 z-20 border-b border-l border-line bg-surface px-3 text-right text-xs text-muted">{t("Total")}</th>
                </tr>
              </thead>
              <tbody>
                {data.members.map((m, row) => (
                  <tr key={m.id}>
                    <th className="sticky left-0 z-10 border-r border-b border-line bg-surface px-3 text-left font-medium whitespace-nowrap">{m.name}</th>
                    {dates.map((d, col) => {
                      const k = key(m.id, d, type.id);
                      return (
                        <td key={d} className="border-b border-line p-0.5">
                          {canWrite ? (
                            <input
                              data-cell={`${row}:${col}`}
                              aria-label={`${m.name} ${d}`}
                              inputMode="decimal"
                              className={`h-8 w-10 rounded text-center ${invalid(draft[k] ?? "") ? "bg-danger/20" : k in draft ? "bg-accent-soft" : "bg-transparent hover:bg-surface-2"}`}
                              value={text(m.id, d)}
                              onChange={(e) => set(m.id, d, e.target.value.trim())}
                              onFocus={(e) => e.target.select()}
                              onKeyDown={(e) => move(e, row, col)}
                            />
                          ) : <span className="block h-8 w-10 text-center leading-8">{text(m.id, d)}</span>}
                        </td>
                      );
                    })}
                    <td className="sticky right-0 border-b border-l border-line bg-surface px-3 text-right font-semibold">{num(memberTotal(m.id))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th className="sticky bottom-0 left-0 z-20 border-t border-r border-line bg-surface-2 px-3 py-2 text-left text-xs">{t("Total")}</th>
                  {dates.map((d) => <td key={d} className="sticky bottom-0 border-t border-line bg-surface-2 text-center text-xs">{dayTotal(d) ? num(dayTotal(d)) : ""}</td>)}
                  <td className="sticky right-0 bottom-0 z-20 border-t border-l border-line bg-surface-2 px-3 text-right font-semibold">{num(data.members.reduce((s, m) => s + memberTotal(m.id), 0))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      ) : (
        <Card pad={false}>
          <div className="flex items-center justify-between gap-2 border-b border-line p-2">
            <button className="btn" aria-label="Previous day" disabled={selectedDay === dates[0]} onClick={() => setDay(dates[dates.indexOf(selectedDay) - 1])}><ChevronLeft size={18} /></button>
            <div className="text-center">
              <input type="date" className="input w-auto" value={selectedDay} min={dates[0]} max={dates.at(-1)} onChange={(e) => e.target.value && setDay(e.target.value)} />
              <div className="num mt-1 text-xs text-muted">{dateText(selectedDay)} · {num(dayTotal(selectedDay))} meals</div>
            </div>
            <button className="btn" aria-label="Next day" disabled={selectedDay === dates.at(-1)} onClick={() => setDay(dates[dates.indexOf(selectedDay) + 1])}><ChevronRight size={18} /></button>
          </div>
          <ul>
            {data.members.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
                <div>
                  <div className="font-medium">{m.name}</div>
                  <div className="num text-xs text-muted">{num(memberTotal(m.id))} this month</div>
                </div>
                {canWrite ? (
                  <div className="flex gap-1">
                    {["0", "0.5", "1", "1.5", "2"].map((v) => (
                      <button key={v} className={`btn num min-w-10 px-2 ${text(m.id, selectedDay) === v ? "btn-primary" : ""}`} aria-pressed={text(m.id, selectedDay) === v} onClick={() => set(m.id, selectedDay, v)}>
                        {v === "0.5" ? "½" : v === "1.5" ? "1½" : v}
                      </button>
                    ))}
                  </div>
                ) : <span className="num font-semibold">{text(m.id, selectedDay) || "—"}</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <ErrorText error={save.error} />
      {saved && <p role="status" className="text-sm text-success">{saved}</p>}
      {dirty && (
        <div className="card sticky bottom-20 z-20 flex items-center justify-between gap-3 px-4 py-2.5 shadow-lg lg:bottom-3">
          <span className="text-sm">{hasBad ? "Meals must be between 0 and 20." : `${Object.keys(draft).length} unsaved change(s)`}</span>
          <span className="flex gap-2">
            <button className="btn" onClick={() => setDraft({})}>Discard</button>
            <button className="btn btn-primary" disabled={hasBad || save.isPending} onClick={submit}>{save.isPending ? "Saving…" : t("Save")}</button>
          </span>
        </div>
      )}

      {bulk && <BulkFill dates={dates} date={selectedDay} members={data.members.filter((m) => m.active)} onApply={(from, to, value) => {
        for (const d of dates.filter((x) => x >= from && x <= to)) for (const m of data.members.filter((x) => x.active)) set(m.id, d, value);
        setBulk(false);
      }} onClose={() => setBulk(false)} />}

      {blocker.state === "blocked" && (
        <Dialog title="Unsaved meals" onClose={() => blocker.reset?.()}>
          <p className="mb-4 text-sm">You have changes that are not saved. Leave anyway?</p>
          <div className="flex justify-end gap-2">
            <button className="btn" onClick={() => blocker.reset?.()}>Stay</button>
            <button className="btn btn-danger" onClick={() => blocker.proceed?.()}>Leave without saving</button>
          </div>
        </Dialog>
      )}
    </Page>
  );
}

function BulkFill({ date, members, dates, onApply, onClose }: { date: string; dates: string[]; members: unknown[]; onApply: (from: string, to: string, v: string) => void; onClose: () => void }) {
  const [from, setFrom] = useState(date);
  const [to, setTo] = useState(date);
  const [value, setValue] = useState("1");
  return (
    <Dialog title="Bulk fill" onClose={onClose}>
      <p className="mb-3 text-sm text-muted">Sets the same number for all {members.length} active members. Nothing is stored until you press Save.</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label><span className="label">From</span><input type="date" className="input" value={from} min={dates[0]} max={dates.at(-1)} onChange={(e) => setFrom(e.target.value)} /></label>
        <label><span className="label">To</span><input type="date" className="input" value={to} min={from} max={dates.at(-1)} onChange={(e) => setTo(e.target.value)} /></label>
        <label><span className="label">Meals</span><input type="number" step="0.5" min="0" max="20" className="input" value={value} onChange={(e) => setValue(e.target.value)} /></label>
      </div>
      <button className="btn btn-primary mt-3" onClick={() => onApply(from, to, value)}>Fill</button>
    </Dialog>
  );
}
