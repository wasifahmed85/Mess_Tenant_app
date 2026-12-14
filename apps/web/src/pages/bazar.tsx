import { useMutation } from "@tanstack/react-query";
import { Lock, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { useSearchParams } from "react-router";
import { BAZAR_CATEGORIES } from "@messmate/validation";
import { Breakdown } from "../components/charts";
import { Badge, Card, Dialog, Empty, ErrorText, FormDialog, Page, Skeleton, Stat, StatGrid } from "../components/ui";
import { api, refreshTenant, useTenantQuery, useWorkspace } from "../lib/api";
import { dateText, defaultDate, num, taka, todayDhaka, toPoisha } from "../lib/format";
import { useT } from "../lib/i18n";

type Item = { name: string; category: string; quantity: number; unit: string | null; unitPrice: number | null; total: number };
type Entry = {
  id: string; shopperId: string; purchaseDate: string; purchaseTime: string | null; paymentSource: "MESS_CASH" | "PERSONAL";
  extraCost: number; total: number; note: string | null; status: string; voidReason: string | null;
  items: Item[]; canEdit: boolean; locked: boolean; editTimeLeftMs: number;
};

const timeLeft = (ms: number) => `${Math.floor(ms / 3_600_000)}h ${Math.floor((ms % 3_600_000) / 60_000)}m left to edit`;

export function Bazar() {
  const t = useT();
  const { ws, period, base, memberName, manages } = useWorkspace();
  const { data } = useTenantQuery<Entry[]>(period ? `/periods/${period.id}/bazar` : null);
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<Entry | "new" | null>(params.get("new") ? "new" : null);
  const [voiding, setVoiding] = useState<Entry | null>(null);
  const [filter, setFilter] = useState({ member: "", category: "", from: "", to: "", q: "" });
  if (!ws || !period || !data) return <Skeleton />;

  const open = period.status !== "CLOSED";
  const active = data.filter((e) => e.status === "ACTIVE");
  const list = data.filter(
    (e) =>
      (!filter.member || e.shopperId === filter.member) &&
      (!filter.category || e.items.some((i) => i.category === filter.category)) &&
      (!filter.from || e.purchaseDate >= filter.from) &&
      (!filter.to || e.purchaseDate <= filter.to) &&
      (!filter.q || `${e.items.map((i) => i.name).join(" ")} ${e.note ?? ""}`.toLowerCase().includes(filter.q.toLowerCase())),
  );
  const sum = (entries: Entry[]) => entries.reduce((s, e) => s + e.total, 0);
  const grouped = (keyOf: (e: Entry) => [string, number][]) => {
    const map = new Map<string, number>();
    for (const e of active) for (const [k, v] of keyOf(e)) map.set(k, (map.get(k) ?? 0) + v);
    return [...map].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total);
  };
  const close = () => {
    setEditing(null);
    if (params.has("new")) setParams({});
  };

  return (
    <Page title={t("Bazar")} actions={open && <button className="btn btn-primary" onClick={() => setEditing("new")}><Plus size={15} />{t("Add bazar")}</button>}>
      <StatGrid>
        <Stat label="Today" value={taka(sum(active.filter((e) => e.purchaseDate === todayDhaka())))} />
        <Stat label="This month" value={taka(sum(active))} />
        <Stat label="Entries" value={num(active.length)} />
        <Stat label="Paid from own pocket" value={taka(sum(active.filter((e) => e.paymentSource === "PERSONAL")))} />
      </StatGrid>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="By category">
          {active.length ? <Breakdown data={grouped((e) => [...e.items.map((i) => [i.category, i.total] as [string, number]), ...(e.extraCost ? [["Other", e.extraCost] as [string, number]] : [])])} /> : <Empty>No bazar yet.</Empty>}
        </Card>
        <Card title="By shopper">
          {active.length ? <Breakdown data={grouped((e) => [[memberName(e.shopperId), e.total]])} /> : <Empty>No bazar yet.</Empty>}
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        <input className="input max-w-48" placeholder="Search items" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
        <select className="input w-auto" aria-label="Member" value={filter.member} onChange={(e) => setFilter({ ...filter, member: e.target.value })}>
          <option value="">All members</option>
          {ws.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <select className="input w-auto" aria-label="Category" value={filter.category} onChange={(e) => setFilter({ ...filter, category: e.target.value })}>
          <option value="">All categories</option>
          {BAZAR_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <input type="date" className="input w-auto" aria-label="From date" value={filter.from} onChange={(e) => setFilter({ ...filter, from: e.target.value })} />
        <input type="date" className="input w-auto" aria-label="To date" value={filter.to} onChange={(e) => setFilter({ ...filter, to: e.target.value })} />
      </div>

      <Card pad={false}>
        {list.length ? (
          <table className="table">
            <thead><tr><th>Date</th><th>Shopper</th><th>Items</th><th>Paid from</th><th>Edit window</th><th className="text-right!">Total</th><th /></tr></thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id} className={e.status === "VOIDED" ? "opacity-50" : ""}>
                  <td>{dateText(e.purchaseDate)}{e.purchaseTime && <span className="num ml-1 text-xs text-muted">{e.purchaseTime}</span>}</td>
                  <td>{memberName(e.shopperId)}</td>
                  <td className="max-w-72 whitespace-normal!">
                    {e.items.map((i) => `${i.name}${i.unit ? ` (${num(i.quantity, 3)} ${i.unit})` : ""}`).join(", ")}
                    {e.note && <div className="text-xs text-muted">{e.note}</div>}
                    {e.voidReason && <div className="text-xs text-danger">Cancelled: {e.voidReason}</div>}
                  </td>
                  <td>{e.paymentSource === "PERSONAL" ? <Badge tone="warn">own pocket</Badge> : <span className="text-muted">mess cash</span>}</td>
                  <td>
                    {e.locked ? <Badge><Lock size={11} />Locked</Badge> : e.editTimeLeftMs > 0 ? <span className="text-xs text-muted">{timeLeft(e.editTimeLeftMs)}</span> : <span className="text-xs text-muted">—</span>}
                  </td>
                  <td className={`r font-medium ${e.status === "VOIDED" ? "line-through" : ""}`}>{taka(e.total)}</td>
                  <td className="space-x-1 text-right">
                    {e.canEdit && e.status === "ACTIVE" && open && (
                      <>
                        <button className="btn btn-sm" onClick={() => setEditing(e)}>Edit</button>
                        <button className="btn btn-sm btn-danger" onClick={() => setVoiding(e)}>Cancel</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>No bazar entries match.</Empty>}
      </Card>

      {editing && open && <BazarForm entry={editing === "new" ? null : editing} canPickShopper={manages} onClose={close} />}
      {voiding && (
        <FormDialog
          title="Cancel bazar entry"
          submitLabel="Cancel entry"
          fields={[{ name: "reason", label: "Reason", required: true, wide: true }]}
          onSubmit={(v) => api.post(`${base}/bazar/${voiding.id}/void`, v)}
          onClose={() => setVoiding(null)}
        />
      )}
    </Page>
  );
}

type FormValues = {
  shopperId: string; purchaseDate: string; purchaseTime: string; paymentSource: string; extraCost: string; note: string;
  items: { name: string; category: string; quantity: string; unit: string; unitPrice: string; total: string }[];
};

const blank = { name: "", category: "Vegetables", quantity: "1", unit: "kg", unitPrice: "", total: "" };

function BazarForm({ entry, canPickShopper, onClose }: { entry: Entry | null; canPickShopper: boolean; onClose: () => void }) {
  const t = useT();
  const { ws, period, base } = useWorkspace();
  // One key per opened form, so a repeated click or retry cannot create a second entry.
  const [requestKey] = useState(() => crypto.randomUUID());
  const { register, control, handleSubmit, watch, setValue, getValues } = useForm<FormValues>({
    defaultValues: entry
      ? {
          shopperId: entry.shopperId, purchaseDate: entry.purchaseDate, purchaseTime: entry.purchaseTime ?? "",
          paymentSource: entry.paymentSource, extraCost: entry.extraCost ? String(entry.extraCost / 100) : "", note: entry.note ?? "",
          items: entry.items.map((i) => ({ name: i.name, category: i.category, quantity: String(i.quantity), unit: i.unit ?? "", unitPrice: i.unitPrice === null ? "" : String(i.unitPrice / 100), total: String(i.total / 100) })),
        }
      : { shopperId: ws!.me.membershipId ?? "", purchaseDate: defaultDate(period!), purchaseTime: "", paymentSource: "MESS_CASH", extraCost: "", note: "", items: [blank] },
  });
  const items = useFieldArray({ control, name: "items" });
  const values = watch();
  const total = values.items.reduce((s, i) => s + (Number(i.total) || 0), Number(values.extraCost) || 0);

  const save = useMutation({
    mutationFn: async (v: FormValues) => {
      const body = {
        periodId: period!.id,
        shopperId: v.shopperId,
        purchaseDate: v.purchaseDate,
        purchaseTime: v.purchaseTime || undefined,
        paymentSource: v.paymentSource,
        extraCost: v.extraCost ? toPoisha(v.extraCost) : 0,
        note: v.note || undefined,
        items: v.items.map((i) => ({
          name: i.name, category: i.category, quantity: Number(i.quantity) || 1, unit: i.unit || undefined,
          unitPrice: i.unitPrice ? toPoisha(i.unitPrice) : undefined, total: toPoisha(i.total),
        })),
        idempotencyKey: entry ? undefined : requestKey,
      };
      await (entry ? api.put(`${base}/bazar/${entry.id}`, body) : api.post(`${base}/bazar`, body));
      await refreshTenant();
    },
    onSuccess: onClose,
  });

  /** Fills the line total from quantity × unit price; still editable. */
  const recalc = (index: number) => {
    const { quantity, unitPrice } = getValues(`items.${index}`);
    if (quantity && unitPrice) setValue(`items.${index}.total`, String(Math.round(Number(quantity) * Number(unitPrice) * 100) / 100));
  };

  return (
    <Dialog title={entry ? "Edit bazar" : t("Add bazar")} onClose={onClose}>
      <form className="space-y-3" onSubmit={handleSubmit((v) => save.mutate(v))}>
        <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
          <label><span className="label">Bought by</span>
            <select className="input" {...register("shopperId", { required: true })} disabled={!canPickShopper}>
              {!values.shopperId && <option value="">Choose…</option>}
              {ws!.members.filter((m) => !m.leftAt || m.id === entry?.shopperId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          <label><span className="label">Paid from</span>
            <select className="input" {...register("paymentSource")}>
              <option value="MESS_CASH">Mess cash</option>
              <option value="PERSONAL">Buyer’s own pocket</option>
            </select>
          </label>
          <label><span className="label">{t("Date")}</span><input type="date" className="input" required {...register("purchaseDate")} /></label>
          <label><span className="label">Time (optional)</span><input type="time" className="input" {...register("purchaseTime")} /></label>
        </div>
        {values.paymentSource === "PERSONAL" && <p className="text-xs text-warning">The buyer is credited automatically. Do not also record a deposit for this money.</p>}

        {items.fields.map((field, i) => (
          <fieldset key={field.id} className="rounded-md border border-line p-2">
            <div className="grid grid-cols-6 gap-2">
              <input className="input col-span-6 sm:col-span-3" placeholder="Item name" aria-label="Item name" required {...register(`items.${i}.name`)} />
              <select className="input col-span-6 sm:col-span-3" aria-label="Category" {...register(`items.${i}.category`)}>{BAZAR_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
              <input className="input col-span-3 sm:col-span-1" type="number" step="0.001" min="0.001" placeholder="Qty" aria-label="Quantity" {...register(`items.${i}.quantity`, { onChange: () => recalc(i) })} />
              <input className="input col-span-3 sm:col-span-1" placeholder="Unit" aria-label="Unit" {...register(`items.${i}.unit`)} />
              <input className="input col-span-3 sm:col-span-2" type="number" step="0.01" min="0" placeholder="Unit price ৳" aria-label="Unit price" {...register(`items.${i}.unitPrice`, { onChange: () => recalc(i) })} />
              <input className="input col-span-3 sm:col-span-2" type="number" step="0.01" min="0.01" placeholder="Total ৳" aria-label="Line total" required {...register(`items.${i}.total`)} />
            </div>
            {items.fields.length > 1 && <button type="button" className="btn btn-sm btn-danger mt-1 border-0" onClick={() => items.remove(i)}><Trash2 size={13} />Remove item</button>}
          </fieldset>
        ))}
        <button type="button" className="btn btn-sm" onClick={() => items.append(blank)}><Plus size={13} />Add another item</button>

        <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
          <label><span className="label">Extra cost (transport etc.)</span><input type="number" step="0.01" min="0" className="input" {...register("extraCost")} /></label>
          <label><span className="label">Note</span><input className="input" {...register("note")} /></label>
        </div>
        <ErrorText error={save.error} />
        <div className="flex items-center justify-between border-t border-line pt-3">
          <span className="num font-semibold">{t("Total")} ৳{total.toFixed(2)}</span>
          <span className="flex gap-2">
            <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
            <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? "Saving…" : t("Save")}</button>
          </span>
        </div>
      </form>
    </Dialog>
  );
}
