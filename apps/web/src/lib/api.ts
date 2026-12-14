import { createClient } from "@messmate/api-client";
import { QueryClient, useMutation, useQuery } from "@tanstack/react-query";
import { useStore } from "./store";

export const api = createClient({
  baseUrl: "/api/v1",
  getToken: () => useStore.getState().token,
  onSession: (session) => useStore.setState({ token: session?.accessToken ?? null, user: session?.user ?? null }),
});

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: true } },
});

export type Period = {
  id: string;
  year: number;
  month: number;
  status: "OPEN" | "REVIEW" | "CLOSED";
  managerId: string;
  rentAssigneeId?: string | null;
  buaAssigneeId?: string | null;
  closedAt: string | null;
};
export type Member = { id: string; name: string; code: number; room: string | null; phone: string | null; role: "OWNER" | "MEMBER"; joinedAt: string; leftAt: string | null; hasAccount: boolean };
export type MealType = { id: string; name: string; weight: number; active: boolean };
export type Workspace = {
  id: string;
  name: string;
  address: string | null;
  suspended: boolean;
  joinCode: string | null;
  me: { membershipId: string | null; isOwner: boolean; isSuperAdmin: boolean };
  periods: Period[];
  mealTypes: MealType[];
  members: Member[];
};
export type Row = {
  id: string; name: string; code: number; room: string | null; meals: number; bazarSpent: number;
  opening: number; deposits: number; credits: number; debits: number; adjustments: number;
  moneyIn: number; mealCost: number; shares: Record<"RENT" | "UTILITY" | "BUA" | "OTHER", number>;
  sharedCost: number; totalCost: number; balance: number; sharesBills: boolean;
};
export type Statement = {
  members: Row[]; totalMealUnits: number; mealExpense: number; mealRate: number | null;
  billTotals: Record<"RENT" | "UTILITY" | "BUA" | "OTHER", number>; totalBills: number;
  totalMoneyIn: number; totalBalance: number; cash: number; unallocatedMealExpense: number;
};

/** The selected mess and month, with what the current user may do in it. */
export function useWorkspace() {
  const tenantId = useStore((s) => s.tenantId);
  const periodId = useStore((s) => s.periodId);
  const query = useQuery({
    queryKey: ["t", tenantId, "workspace"],
    queryFn: () => api.get<Workspace>(`/tenants/${tenantId}`),
    enabled: !!tenantId,
  });
  const ws = query.data;
  // Default to the oldest month that is still open: that is the one being worked on.
  const period = ws?.periods.find((p) => p.id === periodId) ?? [...(ws?.periods ?? [])].reverse().find((p) => p.status !== "CLOSED") ?? ws?.periods[0];
  const manages = !!ws && !!period && (ws.me.isSuperAdmin || ws.me.membershipId === period.managerId);
  const open = period?.status !== "CLOSED";
  const me = ws?.me.membershipId;
  const canManageRent = !!ws && !!period && open && (manages || me === period.rentAssigneeId);
  const canManageBua = !!ws && !!period && open && (manages || me === period.buaAssigneeId);
  return {
    ...query,
    ws,
    period,
    manages,
    canWrite: manages && open,
    canManageRent,
    canManageBua,
    canManageBill: (kind: "RENT" | "UTILITY" | "BUA" | "OTHER") =>
      kind === "RENT" ? canManageRent : kind === "BUA" ? canManageBua : !!(manages && open),
    base: `/tenants/${tenantId}`,
    memberName: (id: string) => ws?.members.find((m) => m.id === id)?.name ?? "—",
  };
}

/** A GET scoped to the current mess; refetched when anything in the mess changes. */
export function useTenantQuery<T>(path: string | null | undefined) {
  const tenantId = useStore((s) => s.tenantId);
  return useQuery({
    queryKey: ["t", tenantId, path],
    queryFn: () => api.get<T>(`/tenants/${tenantId}${path}`),
    enabled: !!tenantId && !!path,
  });
}

export const refreshTenant = () => queryClient.invalidateQueries({ queryKey: ["t", useStore.getState().tenantId] });

export function useAction<V = void, R = unknown>(fn: (vars: V) => Promise<R>, onDone?: (result: R) => void) {
  return useMutation({
    mutationFn: fn,
    onSuccess: async (result) => {
      await refreshTenant();
      onDone?.(result);
    },
  });
}

export async function saveFile(path: string, filename: string) {
  const url = URL.createObjectURL(await api.download(path));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}
