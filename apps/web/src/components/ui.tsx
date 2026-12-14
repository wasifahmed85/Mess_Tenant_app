import { X } from "lucide-react";
import { ReactNode, useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { useAction } from "../lib/api";
import { useT } from "../lib/i18n";
import { taka } from "../lib/format";

export function Page({ title, hint, actions, children }: { title: string; hint?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="page space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
        </div>
        {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export function Card({ title, extra, children, pad = true, className = "" }: { title?: string; extra?: ReactNode; children: ReactNode; pad?: boolean; className?: string }) {
  const t = useT();
  return (
    <section className={`card min-w-0 ${className}`}>
      {title && (
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <h2 className="text-sm font-semibold">{t(title)}</h2>
          {extra}
        </div>
      )}
      <div className={pad ? "p-4" : "overflow-x-auto"}>{children}</div>
    </section>
  );
}

export const Stat = ({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) => (
  <div className="bg-surface px-4 py-3">
    <div className="text-xs text-muted">{label}</div>
    <div className="num mt-1 text-lg font-semibold tracking-tight">{value}</div>
    {note && <div className="mt-0.5 text-xs text-muted">{note}</div>}
  </div>
);

/** Figures share one bordered sheet with hairlines between them, like a ledger. */
export const StatGrid = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-4 [&>:last-child:nth-child(odd)]:col-span-2 md:[&>:last-child:nth-child(odd)]:col-span-1">
    {children}
  </div>
);

export const Money = ({ value, signed }: { value: number; signed?: boolean }) => (
  <span className={`num ${signed ? (value < 0 ? "text-danger" : value > 0 ? "text-success" : "") : ""}`}>{taka(value)}</span>
);

const tones = {
  neutral: "bg-surface-2 text-muted",
  good: "bg-accent-soft text-success",
  warn: "bg-surface-2 text-warning",
  bad: "bg-surface-2 text-danger",
};
export const Badge = ({ tone = "neutral", children }: { tone?: keyof typeof tones; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>
);

export const Empty = ({ children }: { children: ReactNode }) => <p className="px-4 py-10 text-center text-sm text-muted">{children}</p>;
export const Skeleton = () => (
  <div className="space-y-3" aria-busy="true" aria-label="Loading">
    {[20, 40, 28].map((h) => (
      <div key={h} className="animate-pulse rounded-lg bg-surface-2" style={{ height: h * 4 }} />
    ))}
  </div>
);
export const ErrorText = ({ error }: { error: unknown }) =>
  error ? (
    <p role="alert" className="text-sm text-danger">
      {(error as Error).message}
    </p>
  ) : null;

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}>
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="font-semibold">{title}</h2>
        <button type="button" className="btn btn-sm border-0" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>
      <div className="p-4">{children}</div>
    </dialog>
  );
}

export type Field = {
  name: string;
  label: string;
  type?: "text" | "number" | "date" | "time" | "select" | "textarea" | "password" | "email" | "checkbox";
  options?: { value: string; label: string }[];
  required?: boolean;
  value?: unknown;
  step?: string;
  min?: string;
  hint?: string;
  wide?: boolean;
};

/** A dialog form built from a field list; the server validates and its message is shown. */
export function FormDialog({
  title,
  fields,
  submitLabel = "Save",
  onSubmit,
  onClose,
}: {
  title: string;
  fields: Field[];
  submitLabel?: string;
  onSubmit: (values: Record<string, any>) => Promise<unknown>;
  onClose: () => void;
}) {
  const t = useT();
  const { register, handleSubmit } = useForm<Record<string, any>>({
    defaultValues: Object.fromEntries(fields.map((f) => [f.name, f.value ?? (f.type === "checkbox" ? false : "")])),
  });
  const action = useAction(onSubmit, onClose);
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="grid grid-cols-2 gap-3"
        onSubmit={handleSubmit((values) => {
          // Empty optional inputs are left out rather than sent as "".
          action.mutate(Object.fromEntries(Object.entries(values).filter(([, v]) => v !== "")));
        })}
      >
        {fields.map((f) => (
          <label key={f.name} className={f.wide || f.type === "textarea" ? "col-span-2" : "col-span-2 sm:col-span-1"}>
            {f.type === "checkbox" ? (
              <span className="flex items-center gap-2 py-2 text-sm">
                <input type="checkbox" {...register(f.name)} /> {f.label}
              </span>
            ) : (
              <>
                <span className="label">{f.label}</span>
                {f.type === "select" ? (
                  <select className="input" {...register(f.name, { required: f.required })}>
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : f.type === "textarea" ? (
                  <textarea className="input" rows={2} {...register(f.name)} required={f.required} />
                ) : (
                  <input className="input" type={f.type ?? "text"} step={f.step} min={f.min} required={f.required} {...register(f.name)} />
                )}
              </>
            )}
            {f.hint && <span className="mt-1 block text-xs text-muted">{f.hint}</span>}
          </label>
        ))}
        <div className="col-span-2 mt-1 flex items-center justify-between gap-3">
          <ErrorText error={action.error} />
          <div className="ml-auto flex gap-2">
            <button type="button" className="btn" onClick={onClose}>
              {t("Cancel")}
            </button>
            <button className="btn btn-primary" disabled={action.isPending}>
              {action.isPending ? "Saving…" : t(submitLabel)}
            </button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
