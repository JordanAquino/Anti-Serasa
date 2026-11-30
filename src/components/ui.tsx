import Link from "next/link";
import { addMonths, labelMonth } from "@/lib/dates";
import { fmt } from "@/lib/money";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

export function MonthNav({ month, basePath, extra = "" }: { month: string; basePath: string; extra?: string }) {
  const href = (m: string) => `${basePath}?mes=${m}${extra}`;
  return (
    <div className="flex items-center gap-1">
      <Link className="btn btn-sm" href={href(addMonths(month, -1))} aria-label="Mês anterior">‹</Link>
      <span className="min-w-36 text-center text-sm font-semibold first-letter:uppercase">{labelMonth(month, true)}</span>
      <Link className="btn btn-sm" href={href(addMonths(month, 1))} aria-label="Próximo mês">›</Link>
    </div>
  );
}

export function Stat({ label, value, hint, tone = "default" }: { label: string; value: number; hint?: string; tone?: "default" | "good" | "bad" | "brand" }) {
  const color = { default: "text-slate-900", good: "text-emerald-600", bad: "text-red-600", brand: "text-brand-700" }[tone];
  return (
    <div className="card">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${color}`}>{fmt(value)}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function Progress({ value, max, color }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const auto = value > max ? "#dc2626" : pct > 85 ? "#f59e0b" : color || "#7c3aed";
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: auto }} />
    </div>
  );
}

export function SeverityBadge({ s }: { s: "alta" | "media" | "baixa" }) {
  const cls = { alta: "bg-red-100 text-red-700", media: "bg-amber-100 text-amber-700", baixa: "bg-slate-100 text-slate-600" }[s];
  return <span className={`badge ${cls}`}>{s === "media" ? "média" : s}</span>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{children}</div>;
}

export function Money({ cents, colored = false }: { cents: number; colored?: boolean }) {
  return <span className={`tabular-nums ${colored ? (cents < 0 ? "text-red-600" : "text-emerald-600") : ""}`}>{fmt(cents)}</span>;
}
