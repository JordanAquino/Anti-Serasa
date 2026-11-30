import { deleteGoalAction, depositGoalAction, saveGoalAction } from "@/app/actions";
import { CumulativeChart, ProjectionChart } from "@/components/charts";
import { PageHeader, Progress, Stat } from "@/components/ui";
import { getSnapshot } from "@/lib/data";
import { fmt, fmtAbs } from "@/lib/money";
import { isAuthenticated } from "@/lib/auth";

export default async function Projecao() {
  // o Next renderiza a página junto com o layout: sem sessão, não lê nenhum dado
  if (!(await isAuthenticated())) return null;
  const s = getSnapshot();
  const p = s.projection;
  const next6 = p.slice(1, 7);
  const avgBalance = next6.length ? Math.round(next6.reduce((a, m) => a + m.balanceCents, 0) / next6.length) : 0;
  const worst = [...p].sort((a, b) => a.balanceCents - b.balanceCents)[0];
  const lastInstallment = [...p].reverse().find((m) => m.installmentsCents > 0);

  return (
    <>
      <PageHeader title="Projeção e metas" subtitle="Próximos 12 meses = fixos + parcelas já contratadas + gasto variável típico" />

      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="Sobra média prevista" value={avgBalance} tone={avgBalance >= 0 ? "good" : "bad"} hint="por mês, próximos 6 meses" />
        <Stat label="Pior mês" value={worst?.balanceCents ?? 0} tone={(worst?.balanceCents ?? 0) >= 0 ? "default" : "bad"} hint={worst ? `em ${worst.label}` : ""} />
        <Stat label="Acumulado em 12 meses" value={p.at(-1)?.cumulativeCents ?? 0} tone="brand" hint={lastInstallment ? `parcelas até ${lastInstallment.label}` : "sem parcelas futuras"} />
      </div>

      <div className="card mt-4">
        <div className="card-title">Renda x despesas previstas</div>
        <ProjectionChart data={p.map((m) => ({ label: m.label, renda: m.incomeCents / 100, fixos: m.fixedCents / 100, parcelas: m.installmentsCents / 100, variavel: m.variableCents / 100 }))} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="card">
          <div className="card-title">Saldo acumulado se mantiver o padrão</div>
          <CumulativeChart data={p.map((m) => ({ label: m.label, acumulado: m.cumulativeCents / 100 }))} />
        </div>
        <div className="card overflow-x-auto">
          <div className="card-title">Mês a mês</div>
          <table className="table">
            <thead><tr><th>Mês</th><th className="num">Fixos</th><th className="num">Parcelas</th><th className="num">Variável</th><th className="num">Saldo</th></tr></thead>
            <tbody>
              {p.map((m) => (
                <tr key={m.month}>
                  <td>{m.label}</td>
                  <td className="num">{fmtAbs(m.fixedCents)}</td>
                  <td className="num">{fmtAbs(m.installmentsCents)}</td>
                  <td className="num">{fmtAbs(m.variableCents)}</td>
                  <td className={`num font-medium ${m.balanceCents < 0 ? "text-red-600" : "text-emerald-700"}`}>{fmt(m.balanceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <h2 className="mb-3 mt-8 text-lg font-semibold">Metas</h2>
      <p className="mb-4 text-sm text-slate-500">
        A sobra prevista ({fmt(Math.max(0, avgBalance))}/mês) é distribuída por prioridade. A poupança reservada no “pode gastar” ({fmt(s.power.savingsTargetCents)}/mês) é o caminho natural para alimentá-las.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {s.goals.map((g) => (
          <div key={g.id} className="card">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-semibold">{g.name}</div>
                <div className="text-xs text-slate-500">
                  prioridade {g.priority === 1 ? "alta" : g.priority === 2 ? "média" : "baixa"}
                  {g.deadline ? ` · até ${new Date(g.deadline).toLocaleDateString("pt-BR", { timeZone: "UTC" })}` : " · sem prazo"}
                </div>
              </div>
              {g.feasible !== null && (
                <span className={`badge ${g.feasible ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}>{g.feasible ? "✓ cabe na sobra" : "✕ não cabe"}</span>
              )}
            </div>
            <div className="mt-3 flex justify-between text-sm"><span className="tabular-nums">{fmt(g.savedCents)}</span><span className="tabular-nums text-slate-500">{fmt(g.targetCents)}</span></div>
            <Progress value={g.savedCents} max={g.targetCents} color="#059669" />
            <div className="mt-2 text-sm text-slate-600">
              {g.monthlyNeededCents !== null ? <>Guardar <b>{fmt(g.monthlyNeededCents)}/mês</b> por {g.monthsLeft} mês(es).</> : <>Faltam {fmt(g.remainingCents)}. Defina um prazo para calcular o valor mensal.</>}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <form action={depositGoalAction} className="flex gap-1">
                <input type="hidden" name="id" value={g.id} />
                <input className="input w-28 py-1 text-xs" name="amount" placeholder="+ R$ / −R$" />
                <button className="btn btn-sm">Registrar</button>
              </form>
              <form action={deleteGoalAction.bind(null, g.id)}><button className="btn btn-sm btn-danger">Excluir</button></form>
            </div>
          </div>
        ))}
        <div className="card">
          <div className="card-title">Nova meta</div>
          <form action={saveGoalAction} className="grid grid-cols-2 gap-2">
            <input className="input col-span-2" name="name" placeholder="Ex.: Reserva de emergência" required />
            <div><label className="label">Valor alvo</label><input className="input" name="target" placeholder="20.000,00" required /></div>
            <div><label className="label">Já guardado</label><input className="input" name="saved" placeholder="0,00" /></div>
            <div><label className="label">Prazo</label><input className="input" type="date" name="deadline" /></div>
            <div>
              <label className="label">Prioridade</label>
              <select className="input" name="priority" defaultValue={2}><option value={1}>Alta</option><option value={2}>Média</option><option value={3}>Baixa</option></select>
            </div>
            <button className="btn btn-primary col-span-2">Criar meta</button>
          </form>
          <p className="mt-3 text-[11px] text-slate-500">Dica: reserva de emergência ≈ 6× seus gastos essenciais mensais ({fmt(s.rule.essencial.cents * 6)}).</p>
        </div>
      </div>
    </>
  );
}
