import { deleteBatchAction } from "@/app/actions";
import { ImportWizard } from "@/components/ImportWizard";
import { PageHeader } from "@/components/ui";
import { all, type AccountRow, type BatchRow, type CardRow, type CategoryRow, type PersonRow } from "@/lib/db";
import { isAuthenticated } from "@/lib/auth";

export default async function Importar() {
  // o Next renderiza a página junto com o layout: sem sessão, não lê nenhum dado
  if (!(await isAuthenticated())) return null;
  const accounts = all<AccountRow>("SELECT * FROM account ORDER BY name");
  const cards = all<CardRow>("SELECT * FROM card ORDER BY name");
  const categories = all<CategoryRow>("SELECT * FROM category WHERE kind != 'TRANSFERENCIA' ORDER BY name");
  const people = all<PersonRow>("SELECT * FROM person ORDER BY name");
  const batches = all<BatchRow>("SELECT * FROM import_batch ORDER BY id DESC LIMIT 30");
  const targets = [
    ...cards.map((c) => ({ value: `card:${c.id}`, label: `Cartão ${c.name} (fecha dia ${c.closingDay}, vence dia ${c.dueDay})`, isCard: true })),
    ...accounts.map((a) => ({ value: `account:${a.id}`, label: `${a.name} (conta)`, isCard: false })),
  ];
  const targetName = (t: string) => targets.find((x) => x.value === t)?.label ?? t;

  return (
    <>
      <PageHeader title="Importar extrato ou fatura" subtitle="OFX (qualquer banco) ou CSV (Nubank, Inter, Itaú, Bradesco, C6, genérico). Reimportar o mesmo arquivo não duplica." />
      <ImportWizard targets={targets} categories={categories.map((c) => ({ id: c.id, name: c.name }))} people={people.map((p) => ({ id: p.id, name: p.name }))} />

      <div className="card mt-6">
        <div className="card-title">Como exportar</div>
        <ul className="grid gap-2 text-sm text-slate-600 md:grid-cols-2">
          <li><b>Nubank cartão:</b> app → Cartão → Faturas → escolha a fatura → “Exportar fatura” (CSV por e-mail).</li>
          <li><b>Nubank conta:</b> app → Conta → ícone de extrato → “Exportar extrato” (CSV ou OFX).</li>
          <li><b>Inter, Itaú, Bradesco, BB, C6, Santander:</b> internet banking → Extrato → exportar em <b>OFX</b> (melhor opção) ou CSV/Excel salvo como CSV.</li>
          <li><b>Pagamento de fatura</b> no extrato da conta é marcado como “fora dos totais” para não contar o gasto duas vezes (ele já está na fatura).</li>
        </ul>
      </div>

      <div className="card mt-6">
        <div className="card-title">Importações anteriores</div>
        {batches.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhuma ainda.</p>
        ) : (
          <table className="table">
            <thead><tr><th>Quando</th><th>Arquivo</th><th>Destino</th><th className="num">Linhas</th><th></th></tr></thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id}>
                  <td className="whitespace-nowrap text-slate-500">{new Date(b.createdAt + "Z").toLocaleString("pt-BR")}</td>
                  <td>{b.fileName} <span className="badge bg-slate-100 text-slate-600">{b.format}</span></td>
                  <td className="text-xs text-slate-500">{targetName(b.target)}</td>
                  <td className="num">{b.rowCount}</td>
                  <td className="text-right">
                    <form action={deleteBatchAction.bind(null, b.id)}>
                      <button className="btn btn-sm btn-danger" title="Remove todos os lançamentos desta importação">Desfazer</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
