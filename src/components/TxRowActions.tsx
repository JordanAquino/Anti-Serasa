"use client";
import { useState, useTransition } from "react";
import { deleteTxAction, setCategoryAction, setPersonAction, toggleIgnoredAction } from "@/app/actions";

type Cat = { id: number; name: string };

export function CategorySelect({ txId, value, merchant, categories }: { txId: number; value: number | null; merchant: string; categories: Cat[] }) {
  const [pending, start] = useTransition();
  const [asked, setAsked] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  return (
    <div className="min-w-44">
      <select
        className="input py-1 text-xs"
        disabled={pending}
        value={value ?? ""}
        onChange={(e) => {
          const v = e.target.value ? Number(e.target.value) : null;
          start(async () => {
            await setCategoryAction(txId, v, false);
            setAsked(v);
            setMsg("");
          });
        }}
      >
        <option value="">— sem categoria —</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
      </select>
      {asked && !msg && (
        <button
          className="mt-1 block text-left text-[11px] text-brand-700 hover:underline"
          onClick={() =>
            start(async () => {
              const r = await setCategoryAction(txId, asked, true);
              setMsg(`✓ ${r.updated} lançamento(s) atualizados e regra salva`);
            })
          }
        >
          Aplicar a todos de “{merchant}” e lembrar
        </button>
      )}
      {msg && <div className="mt-1 text-[11px] text-emerald-700">{msg}</div>}
    </div>
  );
}

export function TxActions({ txId, ignored }: { txId: number; ignored: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex justify-end gap-1">
      <button className="btn btn-sm" disabled={pending} title={ignored ? "Voltar a contar nos totais" : "Não contar nos totais (transferência, pagamento de fatura...)"} onClick={() => start(() => toggleIgnoredAction(txId))}>
        {ignored ? "Contar" : "Ignorar"}
      </button>
      <button
        className="btn btn-sm btn-danger"
        disabled={pending}
        onClick={() => {
          if (confirm("Excluir este lançamento?")) start(() => deleteTxAction(txId));
        }}
      >
        ✕
      </button>
    </div>
  );
}

export function PersonSelect({ txId, value, people, installment }: { txId: number; value: number | null; people: { id: number; name: string }[]; installment: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  return (
    <div className="min-w-32">
      <select
        className={`input py-1 text-xs ${value ? "border-amber-400 bg-amber-50 font-medium text-amber-800" : ""}`}
        disabled={pending}
        value={value ?? ""}
        onChange={(e) => {
          const v = e.target.value ? Number(e.target.value) : null;
          start(async () => {
            const r = await setPersonAction(txId, v);
            setMsg(installment && r.updated > 1 ? `✓ ${r.updated} parcelas` : "");
          });
        }}
      >
        <option value="">Eu</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>{p.name}</option>
        ))}
      </select>
      {msg && <div className="mt-1 text-[11px] text-emerald-700">{msg}</div>}
    </div>
  );
}
