import { deleteAccountAction, deleteCardAction, saveAccountAction, saveCardAction } from "@/app/actions";
import { PageHeader, Progress } from "@/components/ui";
import { all, type AccountRow, type CardRow } from "@/lib/db";
import { addMonths, currentMonth, labelMonth } from "@/lib/dates";
import { fmt } from "@/lib/money";
import { isAuthenticated } from "@/lib/auth";

export default async function Cartoes() {
  // o Next renderiza a página junto com o layout: sem sessão, não lê nenhum dado
  if (!(await isAuthenticated())) return null;
  const accounts = all<AccountRow>("SELECT * FROM account ORDER BY name");
  const cards = all<CardRow>("SELECT * FROM card ORDER BY name");
  const month = currentMonth();
  const months = Array.from({ length: 6 }, (_, i) => addMonths(month, i));
  const invoices = all<{ cardId: number; competencia: string; total: number; projected: number }>(
    `SELECT cardId, competencia, -SUM(amountCents) AS total, -SUM(CASE WHEN projected = 1 THEN amountCents ELSE 0 END) AS projected
     FROM tx WHERE cardId IS NOT NULL AND ignored = 0 AND competencia >= ? GROUP BY cardId, competencia`,
    month,
  );
  const inv = (cardId: number, m: string) => invoices.find((i) => i.cardId === cardId && i.competencia === m);
  // limite usado = tudo que ainda não venceu (fatura atual em diante)
  const used = (cardId: number) => invoices.filter((i) => i.cardId === cardId).reduce((a, i) => a + i.total, 0);

  return (
    <>
      <PageHeader title="Contas e cartões" subtitle="Fechamento e vencimento definem em qual fatura cada compra cai" />

      <div className="grid gap-4 lg:grid-cols-2">
        {cards.map((c) => (
          <div key={c.id} className="card" style={{ borderTop: `4px solid ${c.color}` }}>
            <div className="flex items-start justify-between">
              <div>
                <div className="text-lg font-semibold">{c.name}</div>
                <div className="text-xs text-slate-500">fecha dia {c.closingDay} · vence dia {c.dueDay}</div>
              </div>
              <form action={deleteCardAction.bind(null, c.id)}>
                <button className="btn btn-sm btn-danger" title="Exclui o cartão e todos os lançamentos dele">Excluir</button>
              </form>
            </div>
            {c.limitCents > 0 && (
              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs text-slate-600">
                  <span>Limite comprometido</span>
                  <span className="tabular-nums">{fmt(used(c.id))} de {fmt(c.limitCents)}</span>
                </div>
                <Progress value={used(c.id)} max={c.limitCents} />
              </div>
            )}
            <table className="table mt-4">
              <thead><tr><th>Fatura</th><th className="num">Total</th><th className="num">já parcelado</th></tr></thead>
              <tbody>
                {months.map((m) => {
                  const i = inv(c.id, m);
                  return (
                    <tr key={m}>
                      <td >{labelMonth(m)}</td>
                      <td className="num font-medium">{fmt(i?.total ?? 0)}</td>
                      <td className="num text-slate-500">{fmt(i?.projected ?? 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <details className="mt-3">
              <summary className="cursor-pointer text-xs text-brand-700">Editar cartão</summary>
              <CardForm card={c} />
            </details>
          </div>
        ))}
        <div className="card">
          <div className="card-title">Novo cartão</div>
          <CardForm />
        </div>
      </div>

      <div className="card mt-6">
        <div className="card-title">Contas</div>
        <ul className="mb-4 divide-y divide-slate-100">
          {accounts.map((a) => (
            <li key={a.id} className="flex items-center justify-between py-2">
              <form action={saveAccountAction} className="flex flex-1 flex-wrap items-center gap-2">
                <input type="hidden" name="id" value={a.id} />
                <input className="input max-w-64" name="name" defaultValue={a.name} />
                <select className="input max-w-44" name="type" defaultValue={a.type}>
                  <option value="CORRENTE">Conta corrente</option>
                  <option value="POUPANCA">Poupança</option>
                  <option value="CARTEIRA">Carteira / dinheiro</option>
                  <option value="INVESTIMENTO">Investimento</option>
                </select>
                <button className="btn btn-sm">Salvar</button>
              </form>
              <form action={deleteAccountAction.bind(null, a.id)}>
                <button className="btn btn-sm btn-danger">Excluir</button>
              </form>
            </li>
          ))}
        </ul>
        <form action={saveAccountAction} className="flex flex-wrap items-end gap-2">
          <div><label className="label">Nova conta</label><input className="input" name="name" placeholder="Ex.: Nubank, Inter, Caixa" required /></div>
          <select className="input max-w-44" name="type">
            <option value="CORRENTE">Conta corrente</option>
            <option value="POUPANCA">Poupança</option>
            <option value="CARTEIRA">Carteira / dinheiro</option>
            <option value="INVESTIMENTO">Investimento</option>
          </select>
          <button className="btn btn-primary">Adicionar</button>
        </form>
      </div>
    </>
  );
}

function CardForm({ card }: { card?: CardRow }) {
  return (
    <form action={saveCardAction} className="mt-2 grid grid-cols-2 gap-3">
      {card && <input type="hidden" name="id" value={card.id} />}
      <div className="col-span-2"><label className="label">Nome</label><input className="input" name="name" defaultValue={card?.name} placeholder="Ex.: Nubank" required /></div>
      <div><label className="label">Limite (R$)</label><input className="input" name="limit" defaultValue={card ? (card.limitCents / 100).toFixed(2).replace(".", ",") : ""} placeholder="5.000,00" /></div>
      <div><label className="label">Cor</label><input className="input h-9 p-1" type="color" name="color" defaultValue={card?.color ?? "#7c3aed"} /></div>
      <div><label className="label">Dia de fechamento</label><input className="input" type="number" min={1} max={31} name="closingDay" defaultValue={card?.closingDay ?? 1} /></div>
      <div><label className="label">Dia de vencimento</label><input className="input" type="number" min={1} max={31} name="dueDay" defaultValue={card?.dueDay ?? 10} /></div>
      <div className="col-span-2"><button className="btn btn-primary">{card ? "Salvar" : "Adicionar cartão"}</button></div>
    </form>
  );
}
