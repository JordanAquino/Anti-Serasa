import Link from "next/link";
import { getSnapshot, monthlyHistory } from "@/lib/data";
import { currentMonth, labelMonth } from "@/lib/dates";
import { fmt, fmtAbs } from "@/lib/money";
import { get } from "@/lib/db";
import { totalReceivable } from "@/lib/receivables";
import { CategoryChart, HistoryChart } from "@/components/charts";
import { Empty, MonthNav, PageHeader, Progress, SeverityBadge, Stat } from "@/components/ui";
import { isAuthenticated } from "@/lib/auth";

export default async function Painel({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  // o Next renderiza a página junto com o layout: sem sessão, não lê nenhum dado
  if (!(await isAuthenticated())) return null;
  const { mes } = await searchParams;
  const month = mes && /^\d{4}-\d{2}$/.test(mes) ? mes : currentMonth();
  const hasData = get<{ n: number }>("SELECT COUNT(*) AS n FROM tx")!.n > 0;

  if (!hasData) {
    return (
      <>
        <PageHeader title="Bem-vindo, Jordan" subtitle="Seu assistente financeiro pessoal" />
        <div className="card space-y-4">
          <p className="text-slate-700">Para começar:</p>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-600">
            <li>Cadastre suas <Link className="text-brand-700 underline" href="/cartoes">contas e cartões</Link> (com dia de fechamento e vencimento).</li>
            <li><Link className="text-brand-700 underline" href="/importar">Importe</Link> o extrato da conta (OFX/CSV) e as faturas do cartão (CSV/OFX).</li>
            <li>Cadastre seus <Link className="text-brand-700 underline" href="/orcamento">fixos</Link> (salário, aluguel, assinaturas) e defina limites.</li>
          </ol>
          <p className="text-sm text-slate-500">Quer só explorar? Rode <code className="rounded bg-slate-100 px-1">npm run demo</code> para carregar 4 meses de dados fictícios.</p>
        </div>
      </>
    );
  }

  const s = getSnapshot(month);
  const p = s.power;
  const history = monthlyHistory(month).map((h) => ({ ...h, label: labelMonth(h.month) }));
  const chartCats = s.budgets.slice(0, 10).map((b) => ({ name: b.name, gasto: b.spentCents / 100, limite: b.limitCents ? b.limitCents / 100 : null }));
  const rec = totalReceivable();
  const tone = p.status === "estourado" ? "bad" : p.status === "atencao" ? "default" : "good";

  return (
    <>
      <PageHeader title="Painel" subtitle="Quanto você pode gastar, já descontando o que vai sair">
        <MonthNav month={month} basePath="/" />
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-500">{p.daysLeft > 0 ? "Você pode gastar por dia" : "Resultado do mês"}</div>
              <div className={`mt-1 text-4xl font-bold tabular-nums ${tone === "bad" ? "text-red-600" : "text-brand-700"}`}>
                {p.daysLeft > 0 ? fmt(p.dailyCents) : fmt(p.freeCents)}
              </div>
              <div className="mt-1 text-sm text-slate-500">
                {p.daysLeft > 0 ? <>até {fmt(p.weeklyCents)} nesta semana · {p.daysLeft} dia(s) restantes</> : "mês encerrado"}
              </div>
            </div>
            <div className={`badge text-sm ${p.status === "estourado" ? "bg-red-100 text-red-700" : p.status === "atencao" ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"}`}>
              {p.status === "estourado" ? "✕ Acima do planejado" : p.status === "atencao" ? "! Pouca folga" : "✓ Dentro do plano"}
            </div>
          </div>

          <div className="mt-5 grid gap-1 text-sm">
            {[
              ["Renda esperada", p.incomeCents, ""],
              ["Já gasto no mês", -p.spentCents, ""],
              ["Parcelas a cobrar", -p.installmentsCents, ""],
              ["Fixos ainda não pagos", -p.pendingFixedCents, p.pendingFixed.map((f) => f.description).join(", ")],
              [`Poupança (${Math.round((p.savingsTargetCents / Math.max(1, p.incomeCents)) * 100)}% da renda)`, -p.savingsTargetCents, ""],
            ].map(([label, v, hint]) => (
              <div key={label as string} className="flex items-center justify-between border-b border-slate-100 py-1.5">
                <span className="text-slate-600">
                  {label as string} {hint ? <span className="text-xs text-slate-400">({hint as string})</span> : null}
                </span>
                <span className={`num font-medium ${(v as number) > 0 ? "text-emerald-700" : (v as number) < 0 ? "text-slate-700" : "text-slate-400"}`}>{(v as number) < 0 ? `− ${fmtAbs(v as number)}` : fmt(v as number)}</span>
              </div>
            ))}
            <div className="flex items-center justify-between pt-2 text-base font-semibold">
              <span>Livre para gastar</span>
              <span className={`num ${p.freeCents < 0 ? "text-red-600" : "text-brand-700"}`}>{fmt(p.freeCents)}</span>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-title">Regra 50/30/20</div>
          {[
            ["Essenciais", s.rule.essencial, 50, "até"],
            ["Estilo de vida", s.rule.estilo, 30, "até"],
            ["Sobra / poupança", s.rule.poupanca, 20, "mín."],
          ].map(([label, r, ideal, dir]) => {
            const v = r as { cents: number; pct: number };
            const bad = dir === "até" ? v.pct > (ideal as number) : v.pct < (ideal as number);
            return (
              <div key={label as string} className="mb-4">
                <div className="mb-1 flex justify-between text-sm">
                  <span>{label as string}</span>
                  <span className={`tabular-nums ${bad ? "font-semibold text-red-600" : "text-slate-600"}`}>
                    {v.pct}% <span className="text-xs text-slate-400">({dir as string} {ideal as number}%)</span>
                  </span>
                </div>
                <Progress value={Math.max(0, v.pct)} max={100} color={bad ? "#dc2626" : "#7c3aed"} />
                <div className="mt-0.5 text-xs text-slate-500">{fmt(v.cents)}</div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-4">
        <Stat label="Receitas realizadas" value={history.at(-1)!.receitas * 100} tone="good" />
        <Stat label="Despesas do mês" value={history.at(-1)!.despesas * 100} hint="inclui parcelas previstas" />
        <Stat label="Fatura(s) do mês" value={s.cards.reduce((a, c) => a + c.invoiceCents, 0)} hint={s.cards.map((c) => `${c.name}: ${fmt(c.invoiceCents)}`).join(" · ")} />
        <Stat label="Próximas faturas" value={s.cards.reduce((a, c) => a + c.nextInvoiceCents, 0)} hint="já lançado/parcelado" tone="brand" />
      </div>

      {rec.balanceCents + rec.upcomingCents > 0 && (
        <Link href="/terceiros" className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900 hover:bg-amber-100">
          <span>⇄ <b>{rec.people} pessoa(s)</b> te devem <b>{fmt(rec.balanceCents)}</b>{rec.upcomingCents > 0 && <> + {fmt(rec.upcomingCents)} em parcelas a vencer</>}. Esses gastos não entram nos seus totais.</span>
          <span className="font-medium">cobrar →</span>
        </Link>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="card">
          <div className="card-title">Gastos por categoria</div>
          {chartCats.length ? <CategoryChart data={chartCats} /> : <Empty>Sem gastos neste mês.</Empty>}
        </div>
        <div className="card">
          <div className="card-title">Receitas x despesas (6 meses)</div>
          <HistoryChart data={history} />
        </div>
      </div>

      <div className="mt-4 card">
        <div className="mb-3 flex items-center justify-between">
          <div className="card-title mb-0">O que cortar / ficar de olho</div>
          <Link href="/assistente" className="text-sm text-brand-700 hover:underline">ver tudo →</Link>
        </div>
        {s.suggestions.length ? (
          <ul className="divide-y divide-slate-100">
            {s.suggestions.slice(0, 4).map((x) => (
              <li key={x.id} className="flex items-start justify-between gap-3 py-2.5">
                <div>
                  <div className="flex items-center gap-2 text-sm font-medium"><SeverityBadge s={x.severity} /> {x.title}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{x.detail}</div>
                </div>
                {x.monthlySavingsCents > 0 && <div className="num text-sm font-semibold text-emerald-700">+{fmt(x.monthlySavingsCents)}/mês</div>}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Nada fora do padrão neste mês.</Empty>
        )}
      </div>
    </>
  );
}
