import { saveRecurringAction, saveSettingsAction } from "@/app/actions";
import { AssistantChat, CopyReport } from "@/components/Assistant";
import { Empty, PageHeader, SeverityBadge } from "@/components/ui";
import { getSettings, getSnapshot } from "@/lib/data";
import { fmt } from "@/lib/money";
import { isAuthenticated } from "@/lib/auth";

export default async function Assistente() {
  // o Next renderiza a página junto com o layout: sem sessão, não lê nenhum dado
  if (!(await isAuthenticated())) return null;
  const s = getSnapshot();
  const settings = getSettings();
  const totalSavings = s.suggestions.reduce((a, x) => a + Math.max(0, x.monthlySavingsCents), 0);

  return (
    <>
      <PageHeader title="Assistente" subtitle="Diagnóstico automático, cortes sugeridos e perguntas sobre o seu dinheiro" />

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <div className="card">
            <div className="mb-3 flex items-center justify-between">
              <div className="card-title mb-0">Cortes e alertas</div>
              {totalSavings > 0 && <span className="text-sm text-emerald-700">soma das sugestões: <b>{fmt(totalSavings)}/mês</b></span>}
            </div>
            {s.suggestions.length === 0 ? (
              <Empty>Nada fora do padrão. Importe mais meses para comparações melhores.</Empty>
            ) : (
              <ul className="divide-y divide-slate-100">
                {s.suggestions.map((x) => (
                  <li key={x.id} className="py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2 text-sm font-medium"><SeverityBadge s={x.severity} /> {x.title}</div>
                      {x.monthlySavingsCents > 0 && <div className="num text-sm font-semibold text-emerald-700">+{fmt(x.monthlySavingsCents)}</div>}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">{x.detail}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <div className="card-title">Cobranças recorrentes detectadas</div>
            {s.subscriptions.length === 0 ? (
              <Empty>Preciso de pelo menos 2–3 meses de extrato para detectar.</Empty>
            ) : (
              <table className="table">
                <thead><tr><th>Estabelecimento</th><th>Categoria</th><th className="num">Por mês</th><th className="num">Por ano</th><th></th></tr></thead>
                <tbody>
                  {s.subscriptions.map((x) => (
                    <tr key={x.merchant}>
                      <td>{x.label} {x.essential && <span className="badge bg-slate-100 text-slate-500">essencial</span>}</td>
                      <td className="text-xs text-slate-500">{x.categoryName ?? "—"}</td>
                      <td className="num">{fmt(x.monthlyCents)}</td>
                      <td className="num text-slate-500">{fmt(x.monthlyCents * 12)}</td>
                      <td className="text-right">
                        {x.registered ? (
                          <span className="text-xs text-slate-400">nos fixos</span>
                        ) : (
                          <form action={saveRecurringAction}>
                            <input type="hidden" name="description" value={x.label} />
                            <input type="hidden" name="matchPattern" value={x.merchant} />
                            <input type="hidden" name="amount" value={(x.monthlyCents / 100).toFixed(2)} />
                            <input type="hidden" name="type" value="DESPESA" />
                            <button className="btn btn-sm" title="Passa a ser descontado do 'pode gastar' até aparecer no extrato">+ fixos</button>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-2">
          <AssistantChat />
          <CopyReport />
          <details className="card">
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">IA local gratuita (Ollama)</summary>
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs text-slate-600">
              <li>Instale o Ollama em ollama.com (Windows).</li>
              <li>No terminal: <code className="rounded bg-slate-100 px-1">ollama pull {settings.ollamaModel}</code></li>
              <li>Marque “usar IA local” no chat. Seus dados não saem do PC.</li>
            </ol>
            <form action={saveSettingsAction} className="mt-3 grid gap-2">
              <input type="hidden" name="savingsRatePct" value={settings.savingsRatePct} />
              <input type="hidden" name="expectedIncome" value={settings.expectedIncomeCents ? (settings.expectedIncomeCents / 100).toFixed(2) : ""} />
              <div><label className="label">Endereço</label><input className="input" name="ollamaUrl" defaultValue={settings.ollamaUrl} /></div>
              <div><label className="label">Modelo</label><input className="input" name="ollamaModel" defaultValue={settings.ollamaModel} /></div>
              <button className="btn">Salvar</button>
            </form>
          </details>
        </div>
      </div>
    </>
  );
}
