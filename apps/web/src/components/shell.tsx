import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight, BarChart3, Bell, CalendarCheck, ChefHat, CookingPot, Flame, History, House, LayoutDashboard,
  Menu, Moon, PanelLeftClose, PanelLeftOpen, Plus, Receipt, Repeat, Settings, ShieldCheck, ShoppingBasket, Sun,
  UserRound, Users, Utensils, Wallet, X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { io } from "socket.io-client";
import { api, queryClient, useTenantQuery, useWorkspace } from "../lib/api";
import { monthName } from "../lib/format";
import { useT } from "../lib/i18n";
import { useStackedTables } from "../lib/stack-tables";
import { useStore } from "../lib/store";
import { Badge, Skeleton } from "./ui";

const groups = [
  { title: "Overview", links: [["", "Dashboard", LayoutDashboard], ["account", "My account", UserRound]] },
  { title: "Management", links: [["members", "Members", Users], ["meals", "Meals", Utensils], ["bazar", "Bazar", ShoppingBasket]] },
  {
    title: "Finance",
    links: [
      ["deposits", "Deposits", Wallet], ["transactions", "Transactions", ArrowLeftRight], ["rent", "House rent", House],
      ["utilities", "Utility bills", Flame], ["bua", "Bua bills", ChefHat], ["expenses", "Other expenses", Receipt],
    ],
  },
  {
    title: "Administration",
    links: [
      ["reports", "Reports", BarChart3], ["accounts", "Monthly accounts", CalendarCheck], ["handover", "Manager handover", Repeat],
      ["activity", "Activity log", History], ["settings", "Settings", Settings],
    ],
  },
] as const;

type Me = { workspaces: { id: string; name: string; role: string }[] };

export function Shell() {
  const t = useT();
  const { user, tenantId, setTenant, setPeriod, theme, lang, toggleTheme, toggleLang, token } = useStore();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const mainRef = useStackedTables();

  const me = useQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/users/me") });
  const { ws, period } = useWorkspace();
  const notifications = useTenantQuery<{ unread: number }>(tenantId ? "/notifications" : null);

  // Keep the selected mess valid: first one by default. A super admin may open any mess.
  useEffect(() => {
    const list = me.data?.workspaces;
    if (!list) return;
    const known = list.some((w) => w.id === tenantId);
    if (!tenantId || (!known && !user?.isSuperAdmin)) setTenant(list[0]?.id ?? null);
  }, [me.data, tenantId, user, setTenant]);

  useEffect(() => setDrawer(false), [location.pathname]);

  useEffect(() => {
    if (!token || !tenantId) return;
    const socket = io({ auth: { token } });
    socket.on("connect", () => socket.emit("join", tenantId));
    socket.on("changed", () => void queryClient.invalidateQueries({ queryKey: ["t", tenantId] }));
    return () => void socket.close();
  }, [token, tenantId]);

  const mayLeave = () => !useStore.getState().unsaved || confirm("You have unsaved changes. Discard them?");

  if (me.isPending) return <div className="p-8"><Skeleton /></div>;

  const section = location.pathname.split("/")[2] ?? "";
  const free = ["start", "profile", "admin"].includes(section);
  const current = groups.flatMap((g) => g.links as readonly (readonly [string, string, unknown])[]).find((l) => l[0] === section)?.[1];

  const signOut = async () => {
    await api.post("/auth/logout").catch(() => {});
    queryClient.clear();
    useStore.setState({ token: null, user: null, tenantId: null });
    navigate("/login");
  };

  const link = (to: string, label: string, Icon: typeof Users) => (
    <NavLink
      key={to}
      to={to ? `/app/${to}` : "/app"}
      end={!to}
      title={t(label)}
      className={({ isActive }) =>
        `flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm ${isActive ? "bg-accent-soft font-medium text-primary" : "text-muted hover:bg-surface-2 hover:text-ink"}`
      }
    >
      <Icon size={16} className="shrink-0" />
      <span className={collapsed ? "lg:hidden" : ""}>{t(label)}</span>
    </NavLink>
  );

  return (
    <div className="flex min-h-dvh">
      {drawer && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setDrawer(false)} />}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-line bg-surface transition-transform lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0 ${drawer ? "translate-x-0" : "-translate-x-full"} ${collapsed ? "lg:w-16" : ""}`}
      >
        <div className="flex h-14 items-center justify-between gap-2 px-3">
          <Link to="/app" className="flex items-center gap-2 font-semibold">
            <span className="grid size-8 place-items-center rounded-md bg-primary text-primary-ink"><CookingPot size={17} /></span>
            <span className={collapsed ? "lg:hidden" : ""}>MessMate</span>
          </Link>
          <button className="btn btn-sm border-0 lg:hidden" onClick={() => setDrawer(false)} aria-label="Close menu"><X size={16} /></button>
        </div>

        <div className={`px-3 pb-2 ${collapsed ? "lg:hidden" : ""}`}>
          <label className="label" htmlFor="workspace">Mess</label>
          <div className="flex gap-1.5">
            <select id="workspace" className="input" value={tenantId ?? ""} onChange={(e) => { if (mayLeave()) { useStore.setState({ unsaved: false }); setTenant(e.target.value); navigate("/app"); } }}>
              {me.data?.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              {ws && !me.data?.workspaces.some((w) => w.id === ws.id) && <option value={ws.id}>{ws.name} (admin)</option>}
              {!tenantId && <option value="">No mess yet</option>}
            </select>
            <Link to="/app/start" className="btn btn-sm" title="Create or join a mess"><Plus size={15} /></Link>
          </div>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-2">
          {groups.map((g) => (
            <div key={g.title}>
              <div className={`mb-1 px-2.5 text-[11px] font-medium tracking-wide text-muted uppercase ${collapsed ? "lg:hidden" : ""}`}>{t(g.title)}</div>
              <div className="space-y-0.5">{g.links.map(([to, label, Icon]) => link(to, label, Icon))}</div>
            </div>
          ))}
          {user?.isSuperAdmin && <div>{link("admin", "Platform", ShieldCheck)}</div>}
        </nav>

        <div className="border-t border-line p-2">
          {link("profile", user?.name ?? "Profile", UserRound)}
          <button className={`btn btn-sm mt-1 w-full border-0 text-muted ${collapsed ? "lg:hidden" : ""}`} onClick={signOut}>{t("Sign out")}</button>
          <button className="btn btn-sm mt-1 hidden w-full border-0 text-muted lg:flex" onClick={() => setCollapsed(!collapsed)} aria-label="Collapse sidebar">
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-1 border-b border-line bg-surface px-2 sm:gap-2 sm:px-3 md:px-5">
          <button className="btn btn-sm border-0 lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu"><Menu size={18} /></button>
          <div className="hidden min-w-0 truncate text-sm text-muted md:block">
            {ws?.name}
            <span className="px-1.5">/</span>
            <span className="text-ink">{current ? t(current) : section === "admin" ? t("Platform") : section === "profile" ? t("Profile") : ""}</span>
          </div>
          <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-1.5">
            {ws && period && (
              <>
                <span className="hidden text-xs text-muted xl:inline">
                  {t("Manager")}: <b className="font-medium text-ink">{ws.members.find((m) => m.id === period.managerId)?.name}</b>
                </span>
                {period.status === "CLOSED" && <Badge tone="warn">{t("Closed")}</Badge>}
                <select aria-label="Accounting month" className="input w-auto min-w-0 py-1.5" value={period.id} onChange={(e) => mayLeave() && setPeriod(e.target.value)}>
                  {ws.periods.map((p) => <option key={p.id} value={p.id}>{monthName(p, "short")}</option>)}
                </select>
              </>
            )}
            <button className="btn btn-sm" onClick={toggleLang} aria-label="Switch language">{lang === "en" ? "বাং" : "EN"}</button>
            <button className="btn btn-sm" onClick={toggleTheme} aria-label="Switch theme">{theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}</button>
            <Link to="/app/notifications" className="btn btn-sm relative" aria-label="Notifications">
              <Bell size={15} />
              {!!notifications.data?.unread && (
                <span className="num absolute -top-1.5 -right-1.5 min-w-4 rounded-full bg-danger px-1 text-[10px] leading-4 text-white">{notifications.data.unread}</span>
              )}
            </Link>
          </div>
        </header>

        <main ref={mainRef} className="mx-auto w-full max-w-[1400px] flex-1 p-3 pb-24 md:p-5 lg:pb-8">
          {ws?.suspended && <p className="mb-3 rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-warning">This mess is suspended and read-only.</p>}
          {!tenantId && !free ? (me.data?.workspaces.length ? <Skeleton /> : <Navigate to={user?.isSuperAdmin ? "/app/admin" : "/app/start"} replace />) : !free && (!ws || !period) ? <Skeleton /> : <Outlet key={`${tenantId}:${period?.id}`} />}
        </main>

        <nav className="no-print fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
          {([["", "Dashboard", LayoutDashboard], ["meals", "Meals", Utensils], ["bazar", "Bazar", ShoppingBasket], ["members", "Members", Users]] as const).map(([to, label, Icon]) => (
            <NavLink key={to} to={to ? `/app/${to}` : "/app"} end={!to} className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-[11px] ${isActive ? "text-primary" : "text-muted"}`}>
              <Icon size={19} />
              {t(label)}
            </NavLink>
          ))}
          <button className="flex flex-col items-center gap-0.5 py-2 text-[11px] text-muted" onClick={() => setDrawer(true)}>
            <Menu size={19} />{t("More")}
          </button>
        </nav>
      </div>
    </div>
  );
}
