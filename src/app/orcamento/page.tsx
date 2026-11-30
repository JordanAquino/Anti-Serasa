import {
  addRuleAction, applySuggestedLimitsAction, deleteRecurringAction, deleteRuleAction, saveCategoryAction,
  saveRecurringAction, saveSettingsAction, setLimitAction, toggleRecurringAction,
} from "@/app/actions";
import { MonthNav, PageHeader, Progress } from "@/components/ui";
import { getSettings, getSnapshot } from "@/lib/data";
import { all, type CategoryRow, type RecurringRow } from "@/lib/db";
import { currentMonth } from "@/lib/dates";
import { fmt, fmtAbs } from "@/lib/money";
import { isAuthenticated } from "@/lib/auth";

const KIND_LABEL: Record<string, string> = { ESSENCIAL: "Essencial", ESTILO_VIDA: "Estilo de vida", INVESTIMENTO: "Investimento", RECEITA: "Receita", TRANSFERENCIA: "Transferência (fora dos totais)" };
const brInput = (c: number | null) => (c ? (Math.abs(c) / 100).toFixed(2).replace(".", ",") : "");

export default async function Orcamento({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  // o Next renderiza a página junto com o layout: sem sessão, não lê nenhum dado
  if (!(await isAuthenticated())) return null;
  const { mes } = await searchParams;
  const month = mes && /^\d{4}-\d{2}$/.test(mes) ? mes : currentMonth();
  const s = getSnapshot(month);
  const settings = getSettings();
  const categories = all<CategoryRow>("SELECT * FROM category ORDER BY name");
  const recurrings = all<RecurringRow & { categoryName: string | null }>("SELECT r.*, c.name AS categoryName FROM recurring r LEFT JOIN category c ON c.id = r.categoryId ORDER BY r.amountCents DESC");
  const rules = all<{ id: number; pattern: string; source: string; categoryName: string }>(
    "SELECT r.id, r.pattern, r.source, c.name AS categoryName FROM category_rule r JOIN category c ON c.id = r.categoryId ORDER BY r.source DESC, r.pattern",
  );
  const fixedOut = recurrings.filter((r) => r.active && r.amountCents < 0).reduce((a, r) => a - r.amountCents, 0);
  const fixedIn = recurrings.filter((r) => r.active && r.amountCents > 0).reduce((a, r) => a + r.amountCents, 0);
  const totalLimits = s.budgets.reduce((a, b) => a + (b.limitCents ?? 0), 0);

  return (
    <>
      <PageHeader title="Orçamento e fixos" subtitle="Limites por categoria, contas fixas e regras de categorização">
        <MonthNav month={month} basePath="/orcamento" />
      </PageHeader>

      <div className="card mb-4">
        <div className="card-title">Configuração do plano</div>
        <form action={saveSettingsAction} className="grid gap-3 md:grid-cols-4">
          <div>
            <label className="label">% da renda para poupar</label>
            <input className="input" type="number" min={0} max={90} name="savingsRatePct" defaultValue={settings.savingsRatePct} />
            <p className="mt-1 text-[11px] text-slate-500">Sai do “pode gastar” antes de tudo.</p>
          </div>
          <div>
            <label className="label">Renda mensal fixa (opcional)</label>
            <input className="input" name="expectedIncome" defaultValue={brInput(settings.expectedIncomeCents)} placeholder="automático" />
            <p className="mt-1 text-[11px] text-slate-500">Vazio = maior entre recebido, fixos de receita e média.</p>
          </div>
          <input type="hidden" name="ollamaUrl" value={settings.ollamaUrl} />
          <input type="hidden" name="ollamaModel" value={settings.ollamaModel} />
          <div className="flex items-end"><button className="btn btn-primary">Salvar</button></div>
          <div className="text-sm text-slate-600 md:text-right">
            Renda considerada: <b>{fmt(s.power.incomeCents)}</b><br />
            Soma dos limites: <b>{fmt(totalLimits)}</b>
          </div>
        </form>
      </div>

      <div className="card mb-4 p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-3">
          <div>
            <div className="card-title mb-0">Limites por categoria</div>
            <p className="text-xs text-slate-500">Sugestão = mediana dos últimos 3 meses (estilo de vida −10%), ajustada para caber nos 30% da regra 50/30/20.</p>
          </div>
          <form action={applySuggestedLimitsAction.bind(null, month)}>
            <button className="btn">Aplicar todas as sugestões</button>
          </form>
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Categoria</th><th className="num">Gasto</th><th className="w-48">Uso</th><th className="num">Média 3m</th><th className="num">Sugestão</th><th>Limite</th></tr>
            </thead>
            <tbody>
              {s.budgets.filter((b) => b.categoryId).map((b) => (
                <tr key={b.categoryId}>
                  <td>
                    <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: b.color }} />{b.name}</div>
                    <div className="text-[11px] text-slate-400">{KIND_LABEL[b.kind ?? ""]}</div>
                  </td>
                  <td className="num font-medium">{fmt(b.spentCents)}</td>
                  <td>
                    {b.limitCents ? (
                      <>
                        <Progress value={b.spentCents} max={b.limitCents} />
                        <div className={`mt-0.5 text-[11px] ${b.status === "estourado" ? "text-red-600" : b.status === "atencao" ? "text-amber-600" : "text-slate-500"}`}>
                          {Math.round((b.usedPct ?? 0) * 100)}% {b.status === "estourado" ? "· estourado" : b.status === "atencao" ? "· acima do ritmo" : ""}
                        </div>
                      </>
                    ) : (
                      <span className="text-xs text-slate-400">sem limite</span>
                    )}
                  </td>
                  <td className="num text-slate-500">{fmt(b.avgCents)}</td>
                  <td className="num text-slate-500">{fmt(b.suggestedLimitCents)}</td>
                  <td>
                    <form action={setLimitAction} className="flex gap-1">
                      <input type="hidden" name="categoryId" value={b.categoryId!} />
                      <input className="input w-28 py-1 text-xs" name="limit" defaultValue={brInput(b.limitCents)} placeholder="sem limite" />
                      <button className="btn btn-sm">OK</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card">
          <div className="card-title">Fixos (receitas e despesas que se repetem)</div>
          <p className="mb-3 text-xs text-slate-500">
            Despesas fixas ainda não encontradas no extrato do mês são descontadas do “pode gastar”. Texto de identificação = trecho que aparece na descrição do extrato.
          </p>
          <div className="mb-3 flex gap-4 text-sm"><span className="text-emerald-700">Receitas: {fmt(fixedIn)}</span><span className="text-red-600">Despesas: {fmt(fixedOut)}</span></div>
          <ul className="mb-4 divide-y divide-slate-100">
            {recurrings.map((r) => (
              <li key={r.id} className={`flex items-center justify-between gap-2 py-2 text-sm ${r.active ? "" : "opacity-50"}`}>
                <div>
                  <div className="font-medium">{r.description} <span className="text-xs font-normal text-slate-400">dia {r.dayOfMonth} · “{r.matchPattern}”</span></div>
                  <div className="text-xs text-slate-500">{r.categoryName ?? "sem categoria"}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`num font-medium ${r.amountCents > 0 ? "text-emerald-700" : ""}`}>{r.amountCents > 0 ? fmt(r.amountCents) : `− ${fmtAbs(r.amountCents)}`}</span>
                  <form action={toggleRecurringAction.bind(null, r.id)}><button className="btn btn-sm">{r.active ? "Pausar" : "Ativar"}</button></form>
                  <form action={deleteRecurringAction.bind(null, r.id)}><button className="btn btn-sm btn-danger">✕</button></form>
                </div>
              </li>
            ))}
          </ul>
          <form action={saveRecurringAction} className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3">
            <div className="col-span-2 text-xs font-semibold text-slate-600">Novo fixo</div>
            <input className="input" name="description" placeholder="Descrição (ex.: Aluguel)" required />
            <input className="input" name="matchPattern" placeholder="Texto no extrato (ex.: aluguel)" />
            <input className="input" name="amount" placeholder="Valor (ex.: 1.400,00)" required />
            <select className="input" name="type"><option value="DESPESA">Despesa</option><option value="RECEITA">Receita</option></select>
            <input className="input" type="number" min={1} max={31} name="dayOfMonth" placeholder="Dia do mês" defaultValue={5} />
            <select className="input" name="categoryId"><option value="">Categoria…</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <button className="btn btn-primary col-span-2">Adicionar fixo</button>
          </form>
        </div>

        <div className="card">
          <div className="card-title">Regras de categorização</div>
          <p className="mb-3 text-xs text-slate-500">Se a descrição contém o texto, aplica a categoria (a regra mais específica vence). Regras “aprendidas” nascem quando você recategoriza um lançamento.</p>
          <form action={addRuleAction} className="mb-3 grid grid-cols-2 gap-2">
            <input className="input" name="pattern" placeholder="texto (ex.: padaria do ze)" required />
            <select className="input" name="categoryId" required><option value="">Categoria…</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" name="applyAll" defaultChecked /> aplicar aos lançamentos existentes</label>
            <button className="btn btn-primary">Adicionar regra</button>
          </form>
          <div className="max-h-96 overflow-auto">
            <table className="table">
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono text-xs">{r.pattern}</td>
                    <td className="text-xs">{r.categoryName}</td>
                    <td>{r.source === "APRENDIDA" && <span className="badge bg-brand-50 text-brand-700">aprendida</span>}</td>
                    <td className="text-right"><form action={deleteRuleAction.bind(null, r.id)}><button className="btn btn-sm">✕</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details className="mt-4 border-t border-slate-100 pt-3">
            <summary className="cursor-pointer text-xs font-semibold text-slate-600">+ Nova categoria</summary>
            <form action={saveCategoryAction} className="mt-2 grid grid-cols-3 gap-2">
              <input className="input col-span-3" name="name" placeholder="Nome" required />
              <select className="input col-span-2" name="kind">{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <input className="input h-9 p-1" type="color" name="color" defaultValue="#64748b" />
              <button className="btn btn-primary col-span-3">Criar</button>
            </form>
          </details>
        </div>
      </div>
    </>
  );
}
