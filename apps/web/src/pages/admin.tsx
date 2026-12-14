import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Badge, Card, ErrorText, Page, Skeleton, Stat, StatGrid } from "../components/ui";
import { api } from "../lib/api";
import { dateText, num } from "../lib/format";
import { useStore } from "../lib/store";
import { AuditPage, AuditTable } from "./settings";

type Overview = { tenants: number; suspended: number; users: number; members: number; openPeriods: number; uptimeSeconds: number };
type TenantRow = { id: string; name: string; suspended: boolean; createdAt: string; members: number; months: number; owner: string | null };
type UserRow = { id: string; name: string; email: string; isSuperAdmin: boolean; disabled: boolean; createdAt: string };

export function Admin() {
  const [tab, setTab] = useState<"tenants" | "users" | "activity">("tenants");
  const [q, setQ] = useState("");
  const setTenant = useStore((s) => s.setTenant);
  const me = useStore((s) => s.user)!;
  const navigate = useNavigate();
  const overview = useQuery({ queryKey: ["admin", "overview"], queryFn: () => api.get<Overview>("/admin/overview") });
  const tenants = useQuery({ queryKey: ["admin", "tenants", q], queryFn: () => api.get<TenantRow[]>(`/admin/tenants?q=${encodeURIComponent(q)}`), enabled: tab === "tenants" });
  const users = useQuery({ queryKey: ["admin", "users", q], queryFn: () => api.get<UserRow[]>(`/admin/users?q=${encodeURIComponent(q)}`), enabled: tab === "users" });
  const activity = useQuery({ queryKey: ["admin", "activity"], queryFn: () => api.get<AuditPage>("/admin/activity"), enabled: tab === "activity" });
  const patch = useMutation({
    mutationFn: (v: { path: string; body: object }) => api.patch(v.path, v.body),
    onSuccess: () => Promise.all([tenants.refetch(), users.refetch(), overview.refetch()]),
  });
  const o = overview.data;
  if (!o) return <Skeleton />;

  return (
    <Page title="Platform administration" hint="You can open and change any mess. Everything you change is recorded in that mess’s activity log.">
      <StatGrid>
        <Stat label="Messes" value={num(o.tenants)} note={`${o.suspended} suspended`} />
        <Stat label="Accounts" value={num(o.users)} />
        <Stat label="Active members" value={num(o.members)} />
        <Stat label="API" value={<span className="text-success">Healthy</span>} note={`up ${Math.floor(o.uptimeSeconds / 3600)}h ${Math.floor((o.uptimeSeconds % 3600) / 60)}m`} />
      </StatGrid>
      <div className="flex flex-wrap gap-2">
        {(["tenants", "users", "activity"] as const).map((x) => (
          <button key={x} className={`btn ${tab === x ? "btn-primary" : ""}`} onClick={() => { setTab(x); setQ(""); }}>{x === "tenants" ? "Messes" : x === "users" ? "Users" : "Activity"}</button>
        ))}
        {tab !== "activity" && <input className="input max-w-64" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>
      <ErrorText error={patch.error} />

      <Card pad={false}>
        {tab === "tenants" && (
          <table className="table">
            <thead><tr><th>Mess</th><th>Owner</th><th>Members</th><th>Months</th><th>Created</th><th>Status</th><th /></tr></thead>
            <tbody>
              {(tenants.data ?? []).map((r) => (
                <tr key={r.id}>
                  <td className="font-medium">{r.name}</td><td>{r.owner ?? "—"}</td><td className="num">{r.members}</td><td className="num">{r.months}</td><td>{dateText(r.createdAt)}</td>
                  <td>{r.suspended ? <Badge tone="bad">suspended</Badge> : <Badge tone="good">active</Badge>}</td>
                  <td className="space-x-1 text-right">
                    <button className="btn btn-sm" onClick={() => { setTenant(r.id); navigate("/app"); }}>Open</button>
                    <button className="btn btn-sm" onClick={() => confirm(`${r.suspended ? "Restore" : "Suspend"} ${r.name}?`) && patch.mutate({ path: `/admin/tenants/${r.id}`, body: { suspended: !r.suspended } })}>{r.suspended ? "Restore" : "Suspend"}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tab === "users" && (
          <table className="table">
            <thead><tr><th>Name</th><th>Email</th><th>Joined</th><th>Role</th><th /></tr></thead>
            <tbody>
              {(users.data ?? []).map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td><td>{u.email}</td><td>{dateText(u.createdAt)}</td>
                  <td className="space-x-1">{u.isSuperAdmin && <Badge tone="warn">super admin</Badge>}{u.disabled && <Badge tone="bad">disabled</Badge>}</td>
                  <td className="space-x-1 text-right">
                    {u.id !== me.id && (
                      <>
                        <button className="btn btn-sm" onClick={() => confirm(`${u.disabled ? "Enable" : "Disable"} ${u.email}?`) && patch.mutate({ path: `/admin/users/${u.id}`, body: { disabled: !u.disabled } })}>{u.disabled ? "Enable" : "Disable"}</button>
                        <button className="btn btn-sm" onClick={() => confirm(`${u.isSuperAdmin ? "Remove super admin from" : "Give FULL platform access to"} ${u.email}?`) && patch.mutate({ path: `/admin/users/${u.id}`, body: { isSuperAdmin: !u.isSuperAdmin } })}>{u.isSuperAdmin ? "Remove admin" : "Make admin"}</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tab === "activity" && <AuditTable rows={activity.data?.items ?? []} />}
      </Card>
    </Page>
  );
}
