"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { lockAction } from "@/app/auth-actions";

const LINKS = [
  { href: "/", label: "Painel", icon: "◎" },
  { href: "/lancamentos", label: "Lançamentos", icon: "≡" },
  { href: "/importar", label: "Importar extrato", icon: "⇪" },
  { href: "/cartoes", label: "Contas e cartões", icon: "▭" },
  { href: "/orcamento", label: "Orçamento e fixos", icon: "%" },
  { href: "/projecao", label: "Projeção e metas", icon: "↗" },
  { href: "/terceiros", label: "Quem me deve", icon: "⇄" },
  { href: "/assistente", label: "Assistente", icon: "✦" },
  { href: "/seguranca", label: "Segurança", icon: "⚿" },
];

export function Sidebar() {
  const path = usePathname();
  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white px-3 py-5 md:flex">
      <div className="mb-6 px-3">
        <div className="text-lg font-bold text-brand-700">Anti-Serasa</div>
        <div className="text-xs text-slate-500">assistente financeiro pessoal</div>
      </div>
      <nav className="flex flex-col gap-1">
        {LINKS.map((l) => {
          const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${active ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-100"}`}
            >
              <span className="w-4 text-center">{l.icon}</span>
              {l.label}
            </Link>
          );
        })}
      </nav>
      <form action={lockAction} className="mt-auto px-3">
        <button className="btn w-full">Bloquear</button>
        <p className="mt-2 text-[11px] leading-snug text-slate-400">Dados cifrados com a sua senha.</p>
      </form>
    </aside>
  );
}

export function MobileNav() {
  const path = usePathname();
  return (
    <nav className="-mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-4 pb-2 md:hidden">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm ${(l.href === "/" ? path === "/" : path.startsWith(l.href)) ? "bg-brand-50 text-brand-700" : "text-slate-600"}`}>
          {l.label}
        </Link>
      ))}
      <form action={lockAction}>
        <button className="whitespace-nowrap rounded-lg px-3 py-1.5 text-sm text-slate-600">Bloquear</button>
      </form>
    </nav>
  );
}
