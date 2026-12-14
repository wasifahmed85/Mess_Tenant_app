import "@fontsource-variable/inter";
import "@fontsource/hind-siliguri/400.css";
import "@fontsource/hind-siliguri/600.css";
import "./index.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, createRoutesFromElements, Navigate, Route, RouterProvider } from "react-router";
import { Shell } from "./components/shell";
import { Skeleton } from "./components/ui";
import { api, queryClient } from "./lib/api";
import { useStore } from "./lib/store";
import { Forgot, Login, Register, Reset, Verify } from "./pages/auth";
import { Landing, Privacy, Terms } from "./pages/public";

const page = <T extends Record<string, any>>(load: () => Promise<T>, name: keyof T) =>
  lazy(async () => ({ default: (await load())[name] }));

const Start = page(() => import("./pages/settings"), "Start");
const Settings = page(() => import("./pages/settings"), "Settings");
const Profile = page(() => import("./pages/settings"), "Profile");
const Notifications = page(() => import("./pages/settings"), "Notifications");
const Activity = page(() => import("./pages/settings"), "ActivityLog");
const Dashboard = page(() => import("./pages/dashboard"), "Dashboard");
const Members = page(() => import("./pages/members"), "Members");
const MemberDetail = page(() => import("./pages/members"), "MemberDetail");
const MyAccount = page(() => import("./pages/members"), "MyAccount");
const Meals = page(() => import("./pages/meals"), "Meals");
const Bazar = page(() => import("./pages/bazar"), "Bazar");
const Ledger = page(() => import("./pages/money"), "Ledger");
const Bills = page(() => import("./pages/money"), "Bills");
const Reports = page(() => import("./pages/accounts"), "Reports");
const Accounts = page(() => import("./pages/accounts"), "MonthlyAccounts");
const Handover = page(() => import("./pages/accounts"), "Handover");
const Admin = page(() => import("./pages/admin"), "Admin");

function Private({ children }: { children: React.ReactNode }) {
  const user = useStore((s) => s.user);
  return user ? children : <Navigate to="/login" replace />;
}
function SignedOut({ children }: { children: React.ReactNode }) {
  const user = useStore((s) => s.user);
  return user ? <Navigate to="/app" replace /> : children;
}
function SuperOnly({ children }: { children: React.ReactNode }) {
  const user = useStore((s) => s.user);
  return user?.isSuperAdmin ? children : <Navigate to="/app" replace />;
}

const router = createBrowserRouter(
  createRoutesFromElements(
    <Route>
        <Route path="/" element={<Landing />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/login" element={<SignedOut><Login /></SignedOut>} />
        <Route path="/register" element={<SignedOut><Register /></SignedOut>} />
        <Route path="/forgot-password" element={<Forgot />} />
        <Route path="/reset-password" element={<Reset />} />
        <Route path="/verify-email" element={<Verify />} />
        <Route path="/app" element={<Private><Shell /></Private>}>
          <Route index element={<Dashboard />} />
          <Route path="start" element={<Start />} />
          <Route path="account" element={<MyAccount />} />
          <Route path="members" element={<Members />} />
          <Route path="members/:id" element={<MemberDetail />} />
          <Route path="meals" element={<Meals />} />
          <Route path="bazar" element={<Bazar />} />
          <Route path="deposits" element={<Ledger key="deposits" depositsOnly />} />
          <Route path="transactions" element={<Ledger key="all" />} />
          <Route path="rent" element={<Bills key="RENT" kind="RENT" />} />
          <Route path="utilities" element={<Bills key="UTILITY" kind="UTILITY" />} />
          <Route path="bua" element={<Bills key="BUA" kind="BUA" />} />
          <Route path="expenses" element={<Bills key="OTHER" kind="OTHER" />} />
          <Route path="reports" element={<Reports />} />
          <Route path="accounts" element={<Accounts />} />
          <Route path="handover" element={<Handover />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="activity" element={<Activity />} />
          <Route path="settings" element={<Settings />} />
          <Route path="profile" element={<Profile />} />
          <Route path="admin" element={<SuperOnly><Admin /></SuperOnly>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
    </Route>,
  ),
);

function App() {
  const ready = useStore((s) => s.ready);
  useEffect(() => {
    void api.refresh().finally(() => useStore.setState({ ready: true }));
  }, []);
  if (!ready) return <div className="mx-auto max-w-xl p-10"><Skeleton /></div>;
  return (
    <Suspense fallback={<div className="p-6"><Skeleton /></div>}>
      <RouterProvider router={router} />
    </Suspense>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
