import { addManualTxAction, assignPersonBulkAction } from "@/app/actions";
import { CategorySelect, PersonSelect, TxActions } from "@/components/TxRowActions";
import { Empty, MonthNav, PageHeader } from "@/components/ui";
import { all, type AccountRow, type CardRow, type CategoryRow, type PersonRow, type TxRow } from "@/lib/db";
import { currentMonth, fmtDate, today } from "@/lib/dates";
import { fmt } from "@/lib/money";
import { normalize } from "@/lib/text";
import { isAuthenticated } from "@/lib/auth";

type Search = { mes?: string; q?: string; cat?: string; origem?: string; tipo?: string; pessoa?: string };

export default async function Lancamentos({ searchParams }: { searchParams: Promise<Search> }) {
  // o Next renderiza a página junto com o layout: sem sessão, não lê nenhum dado
  if (!(await isAuthenticated())) return null;
  const sp = await searchParams;
  const month = sp.mes && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : currentMonth();
  const categories = all<CategoryRow>("SELECT * FROM category ORDER BY name");
  const accounts = all<AccountRow>("SELECT * FROM account ORDER BY name");
  const cards = all<CardRow>("SELECT * FROM card ORDER BY name");
  const people = all<PersonRow>("SELECT * FROM person ORDER BY name");

  let rows = all<TxRow>("SELECT * FROM tx WHERE competencia = ? ORDER BY date DESC, id DESC", month);
  if (sp.q) rows = rows.filter((r) => normalize(r.description).includes(normalize(sp.q!)));
  if (sp.cat) rows = rows.filter((r) => (sp.cat === "none" ? r.categoryId === null : r.categoryId === Number(sp.cat)));
  if (sp.origem) rows = rows.filter((r) => `${r.cardId ? "card:" + r.cardId : "account:" + r.accountId}` === sp.origem);
  if (sp.pessoa === "eu") rows = rows.filter((r) => !r.personId);
  else if (sp.pessoa === "terceiros") rows = rows.filter((r) => r.personId);
  else if (sp.pessoa) rows = rows.filter((r) => r.personId === Number(sp.pessoa));
  if (sp.tipo === "saida") rows = rows.filter((r) => r.amountCents < 0);
  if (sp.tipo === "entrada") rows = rows.filter((r) => r.amountCents > 0);

  const counted = rows.filter((r) => !r.ignored && !r.personId);
  const thirdParty = rows.filter((r) => !r.ignored && r.personId).reduce((a, r) => a - r.amountCents, 0);
  const personName = (id: number | null) => people.find((p) => p.id === id)?.name;
  const out = counted.filter((r) => r.amountCents < 0).reduce((a, r) => a - r.amountCents, 0);
  const inn = counted.filter((r) => r.amountCents > 0).reduce((a, r) => a + r.amountCents, 0);
  const uncategorized = rows.filter((r) => !r.categoryId && !r.ignored).length;
  const origin = (r: TxRow) => (r.cardId ? cards.find((c) => c.id === r.cardId)?.name : accounts.find((a) => a.id === r.accountId)?.name) ?? "—";
  const extra = ["q", "cat", "origem", "tipo", "pessoa"].map((k) => (sp[k as keyof Search] ? `&${k}=${encodeURIComponent(sp[k as keyof Search]!)}` : "")).join("");

  return (
    <>
      <PageHeader title="Lançamentos" subtitle="Por mês de competência (cartão = mês de vencimento da fatura)">
        <MonthNav month={month} basePath="/lancamentos" extra={extra} />
      </PageHeader>

      <form className="card mb-4 grid gap-3 md:grid-cols-7" action="/lancamentos">
        <input type="hidden" name="mes" value={month} />
        <div className="md:col-span-2">
          <label className="label">Buscar</label>
          <input className="input" name="q" defaultValue={sp.q} placeholder="ifood, uber, mercado..." />
        </div>
        <div>
          <label className="label">Categoria</label>
          <select className="input" name="cat" defaultValue={sp.cat ?? ""}>
            <option value="">Todas</option>
            <option value="none">Sem categoria</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Origem</label>
          <select className="input" name="origem" defaultValue={sp.origem ?? ""}>
            <option value="">Todas</option>
            {accounts.map((a) => <option key={a.id} value={`account:${a.id}`}>{a.name}</option>)}
            {cards.map((c) => <option key={c.id} value={`card:${c.id}`}>Cartão {c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">De quem</label>
          <select className="input" name="pessoa" defaultValue={sp.pessoa ?? ""}>
            <option value="">Todos</option>
            <option value="eu">Só meus</option>
            <option value="terceiros">Só de terceiros</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div className="flex items-end gap-2 md:col-span-2">
          <select className="input" name="tipo" defaultValue={sp.tipo ?? ""}>
            <option value="">Entradas e saídas</option>
            <option value="saida">Só saídas</option>
            <option value="entrada">Só entradas</option>
          </select>
          <button className="btn btn-primary">Filtrar</button>
        </div>
      </form>

      <details className="card mb-4">
        <summary className="cursor-pointer text-sm font-semibold text-slate-700">+ Lançamento manual (dinheiro, Pix avulso...)</summary>
        <form action={addManualTxAction} className="mt-4 grid gap-3 md:grid-cols-6">
          <div><label className="label">Data</label><input className="input" type="date" name="date" defaultValue={today().toISOString().slice(0, 10)} required /></div>
          <div className="md:col-span-2"><label className="label">Descrição</label><input className="input" name="description" required /></div>
          <div><label className="label">Valor (R$)</label><input className="input" name="amount" placeholder="45,90" required /></div>
          <div>
            <label className="label">Tipo</label>
            <select className="input" name="type"><option value="DESPESA">Despesa</option><option value="RECEITA">Receita</option></select>
          </div>
          <div>
            <label className="label">Categoria</label>
            <select className="input" name="categoryId"><option value="">—</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </div>
          <div className="md:col-span-2">
            <label className="label">Conta / cartão</label>
            <select className="input" name="target">
              <option value="">Nenhum (dinheiro)</option>
              {accounts.map((a) => <option key={a.id} value={`account:${a.id}`}>{a.name}</option>)}
              {cards.map((c) => <option key={c.id} value={`card:${c.id}`}>Cartão {c.name}</option>)}
            </select>
          </div>
          <div className="flex items-end"><button className="btn btn-primary">Adicionar</button></div>
        </form>
      </details>

      <div className="mb-3 flex flex-wrap gap-4 text-sm">
        <span>{rows.length} lançamento(s)</span>
        <span className="text-emerald-700">Entradas: {fmt(inn)}</span>
        <span className="text-red-600">Minhas saídas: {fmt(out)}</span>
        {thirdParty !== 0 && <a className="text-amber-700 underline" href={`/lancamentos?mes=${month}&pessoa=terceiros`}>De terceiros: {fmt(thirdParty)}</a>}
        {uncategorized > 0 && <a className="text-amber-700 underline" href={`/lancamentos?mes=${month}&cat=none`}>{uncategorized} sem categoria</a>}
      </div>

      <form id="bulk" action={assignPersonBulkAction} className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
        <span className="text-amber-900">Marque os lançamentos e atribua a alguém:</span>
        <select className="input w-44 py-1 text-xs" name="personId" defaultValue="">
          <option value="">Eu (meu gasto)</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <span className="text-xs text-amber-800">ou nova pessoa:</span>
        <input className="input w-40 py-1 text-xs" name="newPerson" placeholder="Nome" />
        <button className="btn btn-sm btn-primary">Atribuir selecionados</button>
      </form>

      <div className="card overflow-x-auto p-0">
        {rows.length === 0 ? (
          <div className="p-5"><Empty>Nenhum lançamento encontrado.</Empty></div>
        ) : (
          <table className="table">
            <thead>
              <tr><th></th><th>Data</th><th>Descrição</th><th>Origem</th><th>Categoria</th><th>De quem</th><th className="num">Valor</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.ignored ? "opacity-50" : r.personId ? "bg-amber-50/60" : r.projected ? "bg-slate-50/70" : ""}>
                  <td><input type="checkbox" name="txIds" value={r.id} form="bulk" aria-label="Selecionar" /></td>
                  <td className="whitespace-nowrap text-slate-500">{fmtDate(r.date)}</td>
                  <td>
                    <div className="font-medium text-slate-800">{r.description}</div>
                    <div className="mt-0.5 flex gap-1">
                      {r.installmentTotal && <span className="badge bg-orange-100 text-orange-700">parcela {r.installmentNumber}/{r.installmentTotal}</span>}
                      {!!r.projected && <span className="badge bg-slate-200 text-slate-600">prevista</span>}
                      {!!r.ignored && <span className="badge bg-slate-200 text-slate-600">fora dos totais</span>}
                      {!!r.personId && <span className="badge bg-amber-100 text-amber-800">de {personName(r.personId)} — a cobrar</span>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap text-xs text-slate-500">{origin(r)}</td>
                  <td><CategorySelect txId={r.id} value={r.categoryId} merchant={r.merchant} categories={categories} /></td>
                  <td><PersonSelect txId={r.id} value={r.personId} people={people} installment={!!r.installmentGroup} /></td>
                  <td className={`num font-medium ${r.amountCents < 0 ? "text-slate-800" : "text-emerald-700"}`}>{fmt(r.amountCents)}</td>
                  <td><TxActions txId={r.id} ignored={!!r.ignored} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
