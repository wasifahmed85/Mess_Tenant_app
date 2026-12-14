/** Typed fetch wrapper shared by the web app and (later) the mobile app. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  isSuperAdmin: boolean;
  emailVerified: boolean;
};
export type Session = { accessToken: string; user: SessionUser; refreshToken?: string };

export type ClientOptions = {
  baseUrl: string;
  getToken: () => string | null;
  onSession: (session: Session | null) => void;
};

export function createClient({ baseUrl, getToken, onSession }: ClientOptions) {
  let refreshing: Promise<boolean> | null = null;

  const send = (method: string, path: string, body?: unknown) => {
    const token = getToken();
    return fetch(baseUrl + path, {
      method,
      credentials: "include",
      headers: {
        "X-Requested-With": "messmate",
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };

  /** Single flight: many failing requests trigger one refresh. */
  const refresh = () =>
    (refreshing ??= (async () => {
      let res = await send("POST", "/auth/refresh");
      // Another tab may have rotated the cookie a moment ago; try once with the new one.
      if (res.status === 401) {
        await new Promise((r) => setTimeout(r, 400));
        res = await send("POST", "/auth/refresh");
      }
      onSession(res.ok ? ((await res.json()).data as Session) : null);
      return res.ok;
    })().finally(() => (refreshing = null)));

  async function raw(method: string, path: string, body?: unknown) {
    let res = await send(method, path, body);
    if (res.status === 401 && !path.startsWith("/auth/") && (await refresh())) res = await send(method, path, body);
    if (!res.ok) {
      const payload = await res.json().catch(() => null);
      throw new ApiError(res.status, payload?.error?.code ?? "ERROR", payload?.error?.message ?? "Cannot reach the server");
    }
    return res;
  }

  const json = async <T>(method: string, path: string, body?: unknown) =>
    ((await (await raw(method, path, body)).json()) as { data: T }).data;

  return {
    refresh,
    get: <T>(path: string) => json<T>("GET", path),
    post: <T>(path: string, body: unknown = {}) => json<T>("POST", path, body),
    put: <T>(path: string, body: unknown) => json<T>("PUT", path, body),
    patch: <T>(path: string, body: unknown) => json<T>("PATCH", path, body),
    delete: <T>(path: string) => json<T>("DELETE", path),
    download: async (path: string) => (await raw("GET", path)).blob(),
  };
}
