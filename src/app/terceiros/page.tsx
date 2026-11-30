import Link from "next/link";
import { addPaymentAction, deletePaymentAction, deletePersonAction, savePersonAction } from "@/app/actions";
import { ChargeButton } from "@/components/ChargeButton";
import { Empty, PageHeader, Stat } from "@/components/ui";
import { all } from "@/lib/db";
import { currentMonth, fmtDate, labelMonth, today } from "@/lib/dates";
import { fmt } from "@/lib/money";
import { chargeMessage, personBalances } from "@/lib/receivables";
import { isAuthenticated } from "@/lib/auth";

export default async function Terceiros() {
  // o Next renderiza a página junto com o layout: sem sessão, não lê nenhum dado
  if (!(await isAuthenticated())) return null;
  const month = currentMonth();
  const people = personBalances(month);
  const since = new Date(today().getTime() - 90 * 86400000).toISOString();
  // entradas recentes que podem ser o Pix de devolução (para vincular ao pagamento)
  const incoming = all<{ id: number; date: string; description: string; amountCents: number }>(
    "SELECT id, date, description, amountCents FROM tx WHERE amountCents > 0 AND ignored = 0 AND projected = 0 AND date >= ? ORDER BY date DESC LIMIT 40",
    since,
  );
  const totalBalance = people.reduce((a, p) => a + Math.max(0, p.balanceCents), 0);
  const totalUpcoming = people.reduce((a, p) => a + p.upcomingCents, 0);

  return (
    <>
      <PageHeader title="Quem me deve" subtitle="Compras de outras pessoas no seu cartão: ficam na fatura, mas saem dos seus gastos e viram valor a receber" />

      <div className="mb-4 grid gap-4 md:grid-cols-3">
        <Stat label="A receber agora" value={totalBalance} tone={totalBalance > 0 ? "bad" : "good"} hint="já cobrado em faturas até este mês, menos o que já te pagaram" />
        <Stat label="Parcelas a vencer" value={totalUpcoming} hint="parcelas futuras de compras de terceiros" />
        <Stat label="Total em aberto" value={totalBalance + totalUpcoming} tone="brand" />
      </div>

      <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
        <b>Como marcar:</b> em <Link className="text-brand-700 underline" href="/lancamentos">Lançamentos</Link>, use a coluna “De quem” em cada compra, ou marque várias e clique em “Atribuir selecionados”. Na importação também dá para escolher. Em compras parceladas, todas as parcelas (inclusive as futuras) vão para a mesma pessoa.
      </div>

      {people.length === 0 && <Empty>Nenhuma pessoa cadastrada ainda. Cadastre abaixo quem usou seu cartão.</Empty>}

      <div className="space-y-4">
        {people.map((p) => {
          const due = p.items.filter((i) => i.competencia <= month);
          return (
            <div key={p.id} className="card">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-lg font-semibold">{p.name}</div>
                  <div className="text-xs text-slate-500">{p.phone ? `WhatsApp ${p.phone}` : "sem telefone"}{p.notes ? ` · ${p.notes}` : ""}</div>
                </div>
                <div className="text-right">
                  <div className="text-xs uppercase tracking-wide text-slate-500">Falta pagar</div>
                  <div className={`text-2xl font-bold tabular-nums ${p.balanceCents > 0 ? "text-red-600" : "text-emerald-600"}`}>{fmt(p.balanceCents)}</div>
                  {p.upcomingCents > 0 && <div className="text-xs text-slate-500">+ {fmt(p.upcomingCents)} a vencer</div>}
                </div>
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-3">
                <div className="lg:col-span-2">
                  <table className="table">
                    <thead><tr><th>Fatura</th><th>Data</th><th>Compra</th><th>Origem</th><th className="num">Valor</th></tr></thead>
                    <tbody>
                      {p.items.map((i) => (
                        <tr key={i.id} className={i.competencia > month ? "text-slate-400" : ""}>
                          <td className="whitespace-nowrap">{labelMonth(i.competencia)}{i.competencia > month && <span className="ml-1 text-[10px]">(a vencer)</span>}</td>
                          <td className="whitespace-nowrap">{fmtDate(i.date)}</td>
                          <td>{i.description}{i.installmentTotal ? <span className="badge ml-1 bg-orange-100 text-orange-700">{i.installmentNumber}/{i.installmentTotal}</span> : null}</td>
                          <td className="text-xs">{i.origin}</td>
                          <td className="num">{fmt(i.amountCents)}</td>
                        </tr>
                      ))}
                      {p.items.length === 0 && <tr><td colSpan={5} className="text-center text-xs text-slate-400">Nenhuma compra atribuída ainda.</td></tr>}
                    </tbody>
                  </table>
                  <div className="mt-2 flex flex-wrap gap-4 text-sm">
                    <span>Cobrado até agora: <b>{fmt(p.dueCents)}</b> ({due.length} item(ns))</span>
                    <span className="text-emerald-700">Recebido: <b>{fmt(p.paidCents)}</b></span>
                  </div>
                </div>

                <div className="space-y-3">
                  {p.balanceCents > 0 && <ChargeButton message={chargeMessage(p, month)} phone={p.phone} />}

                  <form action={addPaymentAction} className="space-y-2 rounded-xl bg-slate-50 p-3">
                    <div className="text-xs font-semibold text-slate-600">Registrar pagamento recebido</div>
                    <input type="hidden" name="personId" value={p.id} />
                    {incoming.length > 0 && (
                      <select className="input text-xs" name="txId" defaultValue="">
                        <option value="">— digitar valor manualmente —</option>
                        {incoming.map((t) => (
                          <option key={t.id} value={t.id}>{fmtDate(t.date)} · {t.description.slice(0, 40)} · {fmt(t.amountCents)}</option>
                        ))}
                      </select>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <input className="input text-xs" name="amount" placeholder={incoming.length ? "ou valor (R$)" : "Valor (R$)"} />
                      <input className="input text-xs" type="date" name="date" defaultValue={today().toISOString().slice(0, 10)} />
                    </div>
                    <input className="input text-xs" name="note" placeholder="Observação (opcional)" />
                    <button className="btn btn-sm btn-primary w-full">Registrar</button>
                    <p className="text-[11px] text-slate-500">Escolher o Pix do extrato o tira dos seus totais, porque não é renda sua.</p>
                  </form>

                  {p.payments.length > 0 && (
                    <ul className="text-xs">
                      {p.payments.map((x) => (
                        <li key={x.id} className="flex items-center justify-between border-b border-slate-100 py-1">
                          <span>{fmtDate(x.date)} · {fmt(x.amountCents)}{x.note ? ` · ${x.note}` : ""}</span>
                          <form action={deletePaymentAction.bind(null, x.id)}><button className="text-red-500 hover:underline">desfazer</button></form>
                        </li>
                      ))}
                    </ul>
                  )}

                  <details className="text-xs">
                    <summary className="cursor-pointer text-brand-700">Editar / excluir pessoa</summary>
                    <form action={savePersonAction} className="mt-2 space-y-2">
                      <input type="hidden" name="id" value={p.id} />
                      <input className="input text-xs" name="name" defaultValue={p.name} />
                      <input className="input text-xs" name="phone" defaultValue={p.phone ?? ""} placeholder="WhatsApp com DDD" />
                      <input className="input text-xs" name="notes" defaultValue={p.notes ?? ""} placeholder="Observação" />
                      <button className="btn btn-sm">Salvar</button>
                    </form>
                    <form action={deletePersonAction.bind(null, p.id)} className="mt-2">
                      <button className="btn btn-sm btn-danger" title="As compras voltam a contar como suas">Excluir pessoa</button>
                    </form>
                  </details>
                </div>
              </div>
            </div>
          );
        })}

        <div className="card">
          <div className="card-title">Cadastrar pessoa</div>
          <form action={savePersonAction} className="grid gap-2 md:grid-cols-4">
            <input className="input" name="name" placeholder="Nome" required />
            <input className="input" name="phone" placeholder="WhatsApp com DDD (opcional)" />
            <input className="input" name="notes" placeholder="Observação (ex.: combinou pagar dia 15)" />
            <button className="btn btn-primary">Adicionar</button>
          </form>
        </div>
      </div>
    </>
  );
}
