import { historyMonths, inMonth, isExpense, median, monthProgress, sum } from "./core";
import type { ECategory, ETx, Kind } from "./types";

export type CategoryBudget = {
  categoryId: number | null;
  name: string;
  kind: Kind | null;
  color: string;
  spentCents: number; // realizado + parcelas já previstas no mês
  limitCents: number | null;
  avgCents: number; // mediana dos últimos 3 meses
  suggestedLimitCents: number;
  usedPct: number | null;
  /** gasto ÷ (limite proporcional aos dias decorridos). >1 = acima do ritmo */
  pace: number | null;
  status: "sem-limite" | "ok" | "atencao" | "estourado";
};

const roundUp10 = (cents: number) => Math.ceil(cents / 1000) * 1000; // arredonda para cima em R$ 10

export function categoryBudgets(txs: ETx[], categories: ECategory[], month: string, incomeCents: number, todayIso: string): CategoryBudget[] {
  const hist = historyMonths(txs, month);
  const progress = monthProgress(month, todayIso);
  const spentBy = (list: ETx[], id: number | null) => 0 - sum(list.filter((t) => isExpense(t) && t.categoryId === id).map((t) => t.amountCents));
  const current = inMonth(txs, month);

  const expenseCats = categories.filter((c) => c.kind === "ESSENCIAL" || c.kind === "ESTILO_VIDA");
  const rows: CategoryBudget[] = [...expenseCats, null].map((c) => {
    const id = c?.id ?? null;
    const spent = spentBy(current, id);
    const avg = median(hist.map((m) => spentBy(inMonth(txs, m), id)));
    // estilo de vida: sugere 10% abaixo da média; essencial: a própria média
    const base = c?.kind === "ESTILO_VIDA" ? avg * 0.9 : avg;
    const limit = c?.monthlyLimitCents ?? null;
    const usedPct = limit ? spent / limit : null;
    const pace = limit ? spent / Math.max(1, limit * progress) : null;
    const status: CategoryBudget["status"] = !limit ? "sem-limite" : spent > limit ? "estourado" : (pace ?? 0) > 1.1 || (usedPct ?? 0) > 0.85 ? "atencao" : "ok";
    return {
      categoryId: id,
      name: c?.name ?? "Sem categoria",
      kind: c?.kind ?? null,
      color: c?.color ?? "#94a3b8",
      spentCents: spent,
      limitCents: limit,
      avgCents: avg,
      suggestedLimitCents: roundUp10(base),
      usedPct,
      pace,
      status,
    };
  });

  // regra 50/30/20: se as sugestões de estilo de vida passarem de 30% da renda, reduz proporcionalmente
  if (incomeCents > 0) {
    const life = rows.filter((r) => r.kind === "ESTILO_VIDA");
    const total = sum(life.map((r) => r.suggestedLimitCents));
    const cap = incomeCents * 0.3;
    if (total > cap) for (const r of life) r.suggestedLimitCents = roundUp10((r.suggestedLimitCents * cap) / total);
  }

  return rows.filter((r) => r.spentCents > 0 || r.limitCents || r.avgCents > 0).sort((a, b) => b.spentCents - a.spentCents);
}

/** Distribuição do mês na regra 50/30/20 (necessidades / desejos / poupança). */
export function rule503020(txs: ETx[], month: string, incomeCents: number) {
  const list = inMonth(txs, month).filter(isExpense);
  const by = (k: Kind | null) => 0 - sum(list.filter((t) => t.categoryKind === k).map((t) => t.amountCents));
  const essencial = by("ESSENCIAL");
  const estilo = by("ESTILO_VIDA") + by(null);
  const sobra = incomeCents - essencial - estilo;
  const p = (v: number) => (incomeCents ? Math.round((v / incomeCents) * 1000) / 10 : 0);
  return {
    essencial: { cents: essencial, pct: p(essencial), ideal: 50 },
    estilo: { cents: estilo, pct: p(estilo), ideal: 30 },
    poupanca: { cents: sobra, pct: p(sobra), ideal: 20 },
  };
}
