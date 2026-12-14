import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Badge, Card, Empty, ErrorText, FormDialog, Page, Skeleton } from "../components/ui";
import { api, queryClient, useAction, useTenantQuery, useWorkspace } from "../lib/api";
import { dateTimeText, todayDhaka } from "../lib/format";
import { useT } from "../lib/i18n";
import { useStore } from "../lib/store";

/** Create a mess or join one. */
export function Start() {
  const navigate = useNavigate();
  const setTenant = useStore((s) => s.setTenant);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [month, setMonth] = useState(todayDhaka().slice(0, 7));
  const [code, setCode] = useState("");
  const enter = async (path: string, body: object) => {
    const res = await api.post<{ id: string }>(path, body);
    await queryClient.invalidateQueries({ queryKey: ["me"] });
    setTenant(res.id);
    navigate("/app");
  };
  const create = useMutation({ mutationFn: () => enter("/tenants", { name, address: address || undefined, startMonth: month }) });
  const join = useMutation({ mutationFn: () => enter("/invitations/accept", { code: code.trim() }) });

  return (
    <Page title="Create or join a mess">
      <div className="grid max-w-3xl gap-5 md:grid-cols-2">
        <Card title="Create a new mess">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <label className="block"><span className="label">Mess or house name</span><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="block"><span className="label">Address (optional)</span><input className="input" value={address} onChange={(e) => setAddress(e.target.value)} /></label>
            <label className="block"><span className="label">First accounting month</span><input className="input" type="month" required value={month} onChange={(e) => setMonth(e.target.value)} /></label>
            <ErrorText error={create.error} />
            <button className="btn btn-primary" disabled={create.isPending}>Create mess</button>
            <p className="text-xs text-muted">You become its owner and first manager.</p>
          </form>
        </Card>
        <Card title="Join a mess">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); join.mutate(); }}>
            <label className="block"><span className="label">Join code or invitation code</span><input className="input font-mono" required value={code} onChange={(e) => setCode(e.target.value)} /></label>
            <ErrorText error={join.error} />
            <button className="btn btn-primary" disabled={join.isPending}>Join</button>
          </form>
        </Card>
      </div>
    </Page>
  );
}

export function Settings() {
  const t = useT();
  const { ws, base } = useWorkspace();
  const setTenant = useStore((s) => s.setTenant);
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<"mess" | "type" | "owner" | null>(null);
  const regenerate = useAction(() => api.patch(base, { regenerateJoinCode: true }));
  const toggle = useAction((v: { id: string; active: boolean }) => api.patch(`${base}/meal-types/${v.id}`, { active: v.active }));
  const leave = useAction(
    () => api.post(`${base}/leave`),
    async () => {
      setTenant(null);
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      navigate("/app");
    },
  );
  if (!ws) return <Skeleton />;
  const owner = ws.me.isOwner;

  return (
    <Page title={t("Settings")} hint={owner ? undefined : "Only the owner can change workspace settings."}>
      <Card title="Mess" extra={owner && <button className="btn btn-sm" onClick={() => setDialog("mess")}>Edit</button>}>
        <dl className="grid gap-1 text-sm sm:grid-cols-[10rem_1fr]">
          <dt className="text-muted">Name</dt><dd>{ws.name}</dd>
          <dt className="text-muted">Address</dt><dd>{ws.address || "—"}</dd>
          <dt className="text-muted">Currency / timezone</dt><dd>BDT (৳) · Asia/Dhaka</dd>
          {ws.joinCode && (<><dt className="text-muted">Join code</dt><dd><code className="font-semibold tracking-widest">{ws.joinCode}</code>{owner && <button className="btn btn-sm ml-2" onClick={() => confirm("The old code will stop working.") && regenerate.mutate()}>New code</button>}</dd></>)}
        </dl>
      </Card>

      <Card title="Meal types" pad={false} extra={owner && <button className="btn btn-sm" onClick={() => setDialog("type")}>Add type</button>}>
        <table className="table">
          <thead><tr><th>Name</th><th>Weight</th><th>Status</th><th /></tr></thead>
          <tbody>
            {ws.mealTypes.map((m) => (
              <tr key={m.id}>
                <td>{m.name}</td><td className="num">×{m.weight / 100}</td><td>{m.active ? <Badge tone="good">on</Badge> : <Badge>off</Badge>}</td>
                <td className="text-right">{owner && <button className="btn btn-sm" onClick={() => toggle.mutate({ id: m.id, active: !m.active })}>{m.active ? "Turn off" : "Turn on"}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="px-4 py-2 text-xs text-muted">The default single “Meal” type matches the spreadsheet. For breakfast, lunch and dinner, add three types with your weights and turn “Meal” off.</p>
      </Card>

      <Card title="Ownership and membership">
        <div className="flex flex-wrap gap-2">
          {owner && <button className="btn" onClick={() => setDialog("owner")}>Transfer ownership</button>}
          {ws.me.membershipId && ws.members.find((m) => m.id === ws.me.membershipId)?.role !== "OWNER" && (
            <button className="btn btn-danger" onClick={() => confirm(`Leave ${ws.name}?`) && leave.mutate()}>Leave this mess</button>
          )}
        </div>
        <ErrorText error={leave.error ?? toggle.error ?? regenerate.error} />
      </Card>

      {dialog === "mess" && (
        <FormDialog title="Mess details" fields={[{ name: "name", label: "Name", value: ws.name, required: true }, { name: "address", label: "Address", value: ws.address ?? "" }]}
          onSubmit={(v) => api.patch(base, v)} onClose={() => setDialog(null)} />
      )}
      {dialog === "type" && (
        <FormDialog title="Add meal type" fields={[{ name: "name", label: "Name", required: true }, { name: "weight", label: "Weight (meals)", type: "number", step: "0.01", value: 1, required: true }]}
          onSubmit={(v) => api.post(`${base}/meal-types`, { name: v.name, weight: Math.round(Number(v.weight) * 100) })} onClose={() => setDialog(null)} />
      )}
      {dialog === "owner" && (
        <FormDialog title="Transfer ownership" submitLabel="Transfer"
          fields={[{ name: "membershipId", label: "New owner", type: "select", wide: true, options: ws.members.filter((m) => !m.leftAt && m.hasAccount && m.role !== "OWNER").map((m) => ({ value: m.id, label: m.name })), required: true }]}
          onSubmit={(v) => api.post(`${base}/transfer-ownership`, v)} onClose={() => setDialog(null)} />
      )}
    </Page>
  );
}

type SessionRow = { id: string; userAgent: string | null; createdAt: string };

export function Profile() {
  const t = useT();
  const user = useStore((s) => s.user)!;
  const [dialog, setDialog] = useState<"profile" | "password" | null>(null);
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api.get<SessionRow[]>("/users/me/sessions") });
  const revoke = useMutation({ mutationFn: (id: string) => api.delete(`/users/me/sessions/${id}`), onSuccess: () => sessions.refetch() });
  const save = async (body: object) => {
    const updated = await api.patch<typeof user>("/users/me", body);
    useStore.setState({ user: updated });
  };

  return (
    <Page title={t("Profile")}>
      <Card title="Account" extra={<span className="flex gap-2"><button className="btn btn-sm" onClick={() => setDialog("profile")}>Edit</button><button className="btn btn-sm" onClick={() => setDialog("password")}>Change password</button></span>}>
        <dl className="grid gap-1 text-sm sm:grid-cols-[8rem_1fr]">
          <dt className="text-muted">Name</dt><dd>{user.name}</dd>
          <dt className="text-muted">Email</dt><dd>{user.email} {!user.emailVerified && <Badge tone="warn">not verified</Badge>}</dd>
          <dt className="text-muted">Mobile</dt><dd className="num">{user.phone ?? "—"}</dd>
        </dl>
      </Card>
      <Card title="Signed-in devices" pad={false}>
        <table className="table">
          <tbody>
            {(sessions.data ?? []).map((s) => (
              <tr key={s.id}>
                <td className="max-w-md truncate">{s.userAgent ?? "Unknown device"}</td>
                <td className="text-muted">{dateTimeText(s.createdAt)}</td>
                <td className="text-right"><button className="btn btn-sm" onClick={() => revoke.mutate(s.id)}>Sign out</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {dialog === "profile" && (
        <FormDialog title="Edit profile" fields={[{ name: "name", label: "Name", value: user.name, required: true }, { name: "phone", label: "Mobile", value: user.phone ?? "" }]}
          onSubmit={save} onClose={() => setDialog(null)} />
      )}
      {dialog === "password" && (
        <FormDialog title="Change password" fields={[{ name: "currentPassword", label: "Current password", type: "password", required: true }, { name: "newPassword", label: "New password", type: "password", required: true }]}
          onSubmit={save} onClose={() => setDialog(null)} />
      )}
    </Page>
  );
}

export function Notifications() {
  const t = useT();
  const { base } = useWorkspace();
  const { data } = useTenantQuery<{ items: { id: string; message: string; createdAt: string; readAt: string | null }[]; unread: number }>("/notifications");
  const read = useAction(() => api.post(`${base}/notifications/read`));
  if (!data) return <Skeleton />;
  return (
    <Page title={t("Notifications")} actions={!!data.unread && <button className="btn" onClick={() => read.mutate()}>Mark all read</button>}>
      <Card pad={false}>
        {data.items.length ? (
          <ul>
            {data.items.map((n) => (
              <li key={n.id} className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
                <span className={n.readAt ? "text-muted" : "font-medium"}>{n.message}</span>
                <span className="text-xs whitespace-nowrap text-muted">{dateTimeText(n.createdAt)}</span>
              </li>
            ))}
          </ul>
        ) : <Empty>Nothing yet.</Empty>}
      </Card>
    </Page>
  );
}

export type AuditRow = { id: string; userName: string; action: string; entity: string; reason: string | null; createdAt: string; viaSuperAdmin: boolean; before: unknown; after: unknown; tenantId: string | null };
export type AuditPage = { items: AuditRow[]; nextCursor: string | null };

export function AuditTable({ rows }: { rows: AuditRow[] }) {
  return rows.length ? (
    <table className="table">
      <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Reason</th><th>Details</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>{dateTimeText(r.createdAt)}</td>
            <td>{r.userName} {r.viaSuperAdmin && <Badge tone="warn">platform admin</Badge>}</td>
            <td><Badge>{r.action}</Badge></td>
            <td className="max-w-48 truncate text-muted">{r.reason ?? "—"}</td>
            <td className="whitespace-normal!">
              {r.before || r.after ? (
                <details><summary className="cursor-pointer text-xs text-primary">View</summary>
                  <pre className="mt-1 max-h-48 max-w-md overflow-auto rounded bg-surface-2 p-2 text-[11px]">{JSON.stringify({ before: r.before, after: r.after }, null, 1)}</pre>
                </details>
              ) : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  ) : <Empty>No activity.</Empty>;
}

export function ActivityLog() {
  const t = useT();
  const { base } = useWorkspace();
  const tenantId = useStore((s) => s.tenantId);
  const [action, setAction] = useState("");
  const log = useInfiniteQuery({
    queryKey: ["t", tenantId, "activity", action],
    queryFn: ({ pageParam }) => api.get<AuditPage>(`${base}/activity?action=${action}&cursor=${pageParam}`),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  return (
    <Page title={t("Activity log")} hint="A permanent record of important changes.">
      <select className="input w-auto" aria-label="Filter by action" value={action} onChange={(e) => setAction(e.target.value)}>
        <option value="">Everything</option>
        {["meal", "transaction", "bazar", "bill", "manager", "period", "member", "tenant"].map((a) => <option key={a} value={a}>{a}</option>)}
      </select>
      <ErrorText error={log.error} />
      <Card pad={false}>{log.data ? <AuditTable rows={log.data.pages.flatMap((p) => p.items)} /> : <Empty>Loading…</Empty>}</Card>
      {log.hasNextPage && <button className="btn" onClick={() => log.fetchNextPage()}>Load older</button>}
    </Page>
  );
}
