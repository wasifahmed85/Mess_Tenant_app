import { create } from "zustand";
import type { SessionUser } from "@messmate/api-client";

type State = {
  /** Access token stays in memory only; the refresh token is an httpOnly cookie. */
  token: string | null;
  user: SessionUser | null;
  ready: boolean;
  tenantId: string | null;
  periodId: string | null;
  theme: "light" | "dark";
  lang: "en" | "bn";
  /** Set by screens holding unsaved input, so switching mess or month asks first. */
  unsaved: boolean;
  setTenant: (id: string | null) => void;
  setPeriod: (id: string | null) => void;
  toggleTheme: () => void;
  toggleLang: () => void;
};

const saved = (key: string) => localStorage.getItem(`mm:${key}`);
const save = (key: string, value: string | null) =>
  value === null ? localStorage.removeItem(`mm:${key}`) : localStorage.setItem(`mm:${key}`, value);

const apply = (theme: string, lang: string) => {
  document.documentElement.dataset.theme = theme;
  document.documentElement.lang = lang;
};

const theme = (saved("theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) as State["theme"];
const lang = (saved("lang") ?? "en") as State["lang"];
apply(theme, lang);

export const useStore = create<State>((set, get) => ({
  token: null,
  user: null,
  ready: false,
  tenantId: saved("tenant"),
  periodId: null,
  theme,
  lang,
  unsaved: false,
  setTenant: (id) => {
    save("tenant", id);
    set({ tenantId: id, periodId: null });
  },
  setPeriod: (id) => set({ periodId: id }),
  toggleTheme: () => {
    const next = get().theme === "dark" ? "light" : "dark";
    save("theme", next);
    apply(next, get().lang);
    set({ theme: next });
  },
  toggleLang: () => {
    const next = get().lang === "en" ? "bn" : "en";
    save("lang", next);
    apply(get().theme, next);
    set({ lang: next });
  },
}));
