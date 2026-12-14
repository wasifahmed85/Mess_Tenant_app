import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { num, taka } from "../lib/format";

const axis = { tick: { fill: "var(--muted)", fontSize: 11 }, tickLine: false, axisLine: false } as const;
const tooltip = {
  contentStyle: { background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, fontSize: 12 },
  labelStyle: { color: "var(--muted)" },
  itemStyle: { color: "var(--ink)" },
  cursor: { fill: "var(--surface-2)" },
};
const dayLabel = (d: string) => String(Number(d.slice(8)));

export const MealsChart = ({ data }: { data: { date: string; meals: number }[] }) => (
  <ResponsiveContainer width="100%" height={200}>
    <BarChart data={data} margin={{ left: -24, right: 4, top: 4 }}>
      <CartesianGrid vertical={false} stroke="var(--line)" />
      <XAxis dataKey="date" tickFormatter={dayLabel} {...axis} />
      <YAxis {...axis} />
      <Tooltip {...tooltip} formatter={(v) => [num(Number(v)), "Meals"]} />
      <Bar dataKey="meals" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={18} />
    </BarChart>
  </ResponsiveContainer>
);

export const CashFlowChart = ({ data }: { data: { date: string; deposits: number; expense: number }[] }) => (
  <ResponsiveContainer width="100%" height={220}>
    <BarChart data={data} margin={{ left: -8, right: 4, top: 4 }} barGap={2}>
      <CartesianGrid vertical={false} stroke="var(--line)" />
      <XAxis dataKey="date" tickFormatter={dayLabel} {...axis} />
      <YAxis {...axis} tickFormatter={(v) => num(Number(v) / 100, 0)} />
      <Tooltip {...tooltip} formatter={(v, name) => [taka(Number(v)), name]} />
      <Legend iconType="square" iconSize={9} formatter={(v) => <span style={{ color: "var(--muted)", fontSize: 12 }}>{v}</span>} />
      <Bar name="Deposits" dataKey="deposits" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={12} />
      <Bar name="Bazar" dataKey="expense" fill="var(--series-2)" radius={[4, 4, 0, 0]} maxBarSize={12} />
    </BarChart>
  </ResponsiveContainer>
);

/** Ranked list with proportional bars: readable labels and exact values without hovering. */
export function Breakdown({ data }: { data: { category: string; total: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.total));
  return (
    <ul className="space-y-2.5">
      {data.map((d) => (
        <li key={d.category}>
          <div className="mb-1 flex justify-between gap-2 text-xs">
            <span>{d.category}</span>
            <span className="num text-muted">{taka(d.total)}</span>
          </div>
          <div className="h-1.5 rounded-r bg-surface-2">
            <div className="h-full rounded-r" style={{ width: `${(d.total / max) * 100}%`, background: "var(--series-1)" }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
