"use client";
import { useMemo, useState, useTransition } from "react";
import { commitImportAction, previewImportAction } from "@/app/actions";
import type { Preview } from "@/lib/import";

type Target = { value: string; label: string; isCard: boolean };
type Cat = { id: number; name: string };

const fmt = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Lê o arquivo respeitando a codificação: tenta UTF-8 e cai para Windows-1252 (comum em bancos). */
async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

export function ImportWizard({ targets, categories, people = [] }: { targets: Target[]; categories: Cat[]; people?: Cat[] }) {
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [target, setTarget] = useState(targets[0]?.value ?? "");
  const [invoiceMonth, setInvoiceMonth] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [overrides, setOverrides] = useState<Record<string, number | null>>({});
  const [personOv, setPersonOv] = useState<Record<string, number | null>>({});
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [pending, start] = useTransition();
  const isCard = targets.find((t) => t.value === target)?.isCard;

  const runPreview = (f = file, t = target, inv = invoiceMonth) => {
    if (!f || !t) return;
    setError("");
    setDone("");
    start(async () => {
      const r = await previewImportAction(f.text, f.name, t, inv || null);
      if (!r.ok) return setError(r.error);
      setPreview(r.preview);
      if (!inv && r.preview.suggestedInvoiceMonth) setInvoiceMonth(r.preview.suggestedInvoiceMonth);
      setOverrides({});
      setPersonOv({});
      setSkip(new Set());
    });
  };

  const stats = useMemo(() => {
    if (!preview) return null;
    const rows = preview.rows.filter((r) => !r.duplicate && !skip.has(r.hash));
    return {
      novos: rows.length,
      dup: preview.rows.filter((r) => r.duplicate).length,
      saidas: rows.filter((r) => r.amountCents < 0 && !r.ignored && !personOv[r.hash]).reduce((a, r) => a - r.amountCents, 0),
      terceiros: rows.filter((r) => !r.ignored && personOv[r.hash]).reduce((a, r) => a - r.amountCents, 0),
      entradas: rows.filter((r) => r.amountCents > 0 && !r.ignored).reduce((a, r) => a + r.amountCents, 0),
      semCat: rows.filter((r) => !r.ignored && !(r.hash in overrides ? overrides[r.hash] : r.categoryId)).length,
      parcelas: rows.filter((r) => r.installmentTotal).length,
    };
  }, [preview, skip, overrides, personOv]);

  if (!targets.length) {
    return <div className="card text-sm text-slate-600">Cadastre primeiro uma conta ou cartão em <a className="text-brand-700 underline" href="/cartoes">Contas e cartões</a>.</div>;
  }

  return (
    <div className="space-y-4">
      <div className="card grid gap-4 md:grid-cols-3">
        <div>
          <label className="label">1. Arquivo (OFX ou CSV)</label>
          <input
            type="file"
            accept=".ofx,.csv,.txt,.qfx"
            className="input"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const loaded = { name: f.name, text: await readText(f) };
              setFile(loaded);
              setInvoiceMonth("");
              runPreview(loaded, target, "");
            }}
          />
        </div>
        <div>
          <label className="label">2. De qual conta/cartão?</label>
          <select
            className="input"
            value={target}
            onChange={(e) => {
              setTarget(e.target.value);
              setInvoiceMonth("");
              runPreview(file, e.target.value, "");
            }}
          >
            {targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        {isCard && (
          <div>
            <label className="label">3. Mês de vencimento da fatura</label>
            <input
              type="month"
              className="input"
              value={invoiceMonth}
              onChange={(e) => {
                setInvoiceMonth(e.target.value);
                runPreview(file, target, e.target.value);
              }}
            />
            <p className="mt-1 text-[11px] text-slate-500">Arquivo com uma fatura inteira? Informe o mês. Vazio = calcula pela data de cada compra.</p>
          </div>
        )}
      </div>

      {pending && <div className="text-sm text-slate-500">Processando…</div>}
      {error && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {done && <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{done}</div>}

      {preview && stats && (
        <div className="card p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <div className="flex flex-wrap gap-4 text-sm">
              <span><b>{stats.novos}</b> novos</span>
              {stats.dup > 0 && <span className="text-slate-500">{stats.dup} já importados (serão pulados)</span>}
              <span className="text-red-600">minhas saídas {fmt(stats.saidas)}</span>
              {stats.terceiros > 0 && <span className="text-amber-700">de terceiros {fmt(stats.terceiros)}</span>}
              <span className="text-emerald-700">entradas {fmt(stats.entradas)}</span>
              {stats.parcelas > 0 && <span className="text-orange-700">{stats.parcelas} parcelada(s) → parcelas futuras serão previstas</span>}
              {stats.semCat > 0 && <span className="text-amber-700">{stats.semCat} sem categoria</span>}
            </div>
            <button
              className="btn btn-primary"
              disabled={pending || stats.novos === 0}
              onClick={() =>
                start(async () => {
                  const r = await commitImportAction(file!.text, file!.name, target, invoiceMonth || null, overrides, [...skip], personOv);
                  if (!r.ok) return setError(r.error);
                  setDone(`✓ ${r.imported} lançamento(s) importados${r.projectedCreated ? `, ${r.projectedCreated} parcela(s) futura(s) previstas` : ""}. Categorias escolhidas aqui viraram regras para as próximas importações.`);
                  setPreview(null);
                  setFile(null);
                })
              }
            >
              Importar {stats.novos} lançamento(s)
            </button>
          </div>
          {preview.warnings.length > 0 && (
            <ul className="border-b border-slate-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">
              {preview.warnings.slice(0, 6).map((w, i) => <li key={i}>• {w}</li>)}
            </ul>
          )}
          <div className="max-h-[60vh] overflow-auto">
            <table className="table">
              <thead className="sticky top-0 bg-white">
                <tr><th></th><th>Data</th><th>Descrição</th><th>Competência</th><th>Categoria</th>{people.length > 0 && <th>De quem</th>}<th className="num">Valor</th></tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => {
                  const cat = r.hash in overrides ? overrides[r.hash] : r.categoryId;
                  const skipped = r.duplicate || skip.has(r.hash);
                  return (
                    <tr key={r.hash} className={skipped ? "opacity-40" : ""}>
                      <td>
                        <input
                          type="checkbox"
                          disabled={r.duplicate}
                          checked={!skipped}
                          onChange={(e) => {
                            const n = new Set(skip);
                            if (e.target.checked) n.delete(r.hash);
                            else n.add(r.hash);
                            setSkip(n);
                          }}
                        />
                      </td>
                      <td className="whitespace-nowrap text-slate-500">{new Date(r.date).toLocaleDateString("pt-BR", { timeZone: "UTC" })}</td>
                      <td>
                        <div>{r.description}</div>
                        <div className="mt-0.5 flex gap-1">
                          {r.duplicate && <span className="badge bg-slate-200 text-slate-600">duplicado</span>}
                          {r.installmentTotal && <span className="badge bg-orange-100 text-orange-700">parcela {r.installmentNumber}/{r.installmentTotal}</span>}
                          {r.ignored && <span className="badge bg-slate-200 text-slate-600">pagamento/transferência — fora dos totais</span>}
                        </div>
                      </td>
                      <td className="text-xs text-slate-500">{r.competencia}</td>
                      <td>
                        {!r.ignored && (
                          <select
                            className={`input py-1 text-xs ${!cat ? "border-amber-400" : ""}`}
                            value={cat ?? ""}
                            onChange={(e) => setOverrides({ ...overrides, [r.hash]: e.target.value ? Number(e.target.value) : null })}
                          >
                            <option value="">— sem categoria —</option>
                            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </select>
                        )}
                      </td>
                      {people.length > 0 && (
                        <td>
                          {!r.ignored && (
                            <select
                              className={`input py-1 text-xs ${personOv[r.hash] ? "border-amber-400 bg-amber-50" : ""}`}
                              value={personOv[r.hash] ?? ""}
                              onChange={(e) => setPersonOv({ ...personOv, [r.hash]: e.target.value ? Number(e.target.value) : null })}
                            >
                              <option value="">Eu</option>
                              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                          )}
                        </td>
                      )}
                      <td className={`num ${r.amountCents < 0 ? "" : "text-emerald-700"}`}>{fmt(r.amountCents)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
