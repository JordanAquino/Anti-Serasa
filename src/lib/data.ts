import "server-only";
import { all, get, type CardRow, type CategoryRow, type GoalRow, type RecurringRow, type SettingsRow } from "./db";
import { addMonths, currentMonth, today } from "./dates";
import { categoryBudgets, rule503020 } from "./engine/budget";
import { isExpense, sum } from "./engine/core";
import { cutSuggestions, detectSubscriptions } from "./engine/insights";
import { goalPlans, projection } from "./engine/projection";
import type { Snapshot } from "./engine/report";
import { personBalances } from "./receivables";
import { spendingPower } from "./engine/spending";
import type { ECategory, ERecurring, ESettings, ETx, Kind } from "./engine/types";

export function getSettings(): SettingsRow {
  return get<SettingsRow>("SELECT * FROM settings WHERE id = 1")!;
}

type TxJoin = {
  date: string; competencia: string; description: string; merchant: string; amountCents: number;
  categoryId: number | null; categoryName: string | null; categoryKind: string | null;
  projected: number; ignored: number; installmentNumber: number | null; installmentTotal: number | null; cardId: number | null; personId: number | null;
};

export function loadEngineData() {
  const txRows = all<TxJoin>(`SELECT t.date, t.competencia, t.description, t.merchant, t.amountCents, t.categoryId,
      c.name AS categoryName, c.kind AS categoryKind, t.projected, t.ignored, t.installmentNumber, t.installmentTotal, t.cardId, t.personId
    FROM tx t LEFT JOIN category c ON c.id = t.categoryId ORDER BY t.date`);
  const settings = getSettings();
  const txs: ETx[] = txRows.map((t) => ({ ...t, categoryKind: t.categoryKind as Kind | null, projected: !!t.projected, ignored: !!t.ignored }));
  const categories: ECategory[] = all<CategoryRow>("SELECT * FROM category ORDER BY name").map((c) => ({ ...c, kind: c.kind as Kind }));
  const recurrings: ERecurring[] = all<RecurringRow>("SELECT * FROM recurring").map((r) => ({ ...r, active: !!r.active }));
  const eSettings: ESettings = { savingsRatePct: settings.savingsRatePct, expectedIncomeCents: settings.expectedIncomeCents };
  const goals = all<GoalRow>("SELECT * FROM goal");
  const cards = all<CardRow>("SELECT * FROM card ORDER BY name");
  return { txs, categories, recurrings, settings, eSettings, goals, cards };
}

/** Calcula tudo do mês: painel, orçamento, cortes, projeção, metas. */
export function getSnapshot(month = currentMonth()): Snapshot & { categories: ECategory[] } {
  const d = loadEngineData();
  const todayIso = today().toISOString().slice(0, 10);
  const power = spendingPower(d.txs, d.recurrings, d.eSettings, month, todayIso);
  const budgets = categoryBudgets(d.txs, d.categories, month, power.incomeCents, todayIso);
  const rule = rule503020(d.txs, month, power.incomeCents);
  const subscriptions = detectSubscriptions(d.txs, month, d.recurrings);
  const suggestions = cutSuggestions(d.txs, month, power.incomeCents, budgets, subscriptions);
  const proj = projection(d.txs, d.recurrings, d.eSettings, month, 12);
  const surplus = proj.length ? Math.round(sum(proj.slice(1, 7).map((m) => m.balanceCents)) / Math.max(1, proj.slice(1, 7).length)) : 0;
  // a poupança do mês reservada também conta como dinheiro disponível para metas
  const goals = goalPlans(
    d.goals,
    Math.max(0, surplus),
    month,
  );

  const merchants = new Map<string, { merchant: string; totalCents: number; count: number }>();
  for (const t of d.txs.filter((t) => t.competencia === month && !t.projected && isExpense(t))) {
    const m = merchants.get(t.merchant) ?? { merchant: t.merchant, totalCents: 0, count: 0 };
    m.totalCents -= t.amountCents;
    m.count++;
    merchants.set(t.merchant, m);
  }
  const cards = d.cards.map((c) => {
    const inv = (m: string) => 0 - sum(d.txs.filter((t) => t.cardId === c.id && t.competencia === m && !t.ignored).map((t) => t.amountCents));
    return { name: c.name, invoiceCents: inv(month), nextInvoiceCents: inv(addMonths(month, 1)), limitCents: c.limitCents };
  });

  return {
    month,
    power,
    budgets,
    rule,
    subscriptions,
    suggestions,
    projection: proj,
    goals,
    topMerchants: [...merchants.values()].sort((a, b) => b.totalCents - a.totalCents),
    cards,
    receivables: personBalances(month).map((p) => ({ name: p.name, balanceCents: p.balanceCents, upcomingCents: p.upcomingCents })),
    categories: d.categories,
  };
}

/** Receitas x despesas dos últimos N meses (gráfico de evolução). */
export function monthlyHistory(month: string, n = 6) {
  const d = loadEngineData();
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = addMonths(month, -i);
    const list = d.txs.filter((t) => t.competencia === m && !t.ignored && t.categoryKind !== "TRANSFERENCIA" && !t.personId);
    out.push({
      month: m,
      receitas: sum(list.filter((t) => !t.projected && t.amountCents > 0 && t.categoryKind !== "INVESTIMENTO").map((t) => t.amountCents)) / 100,
      despesas: 0 - sum(list.filter((t) => t.amountCents < 0).map((t) => t.amountCents)) / 100,
    });
  }
  return out;
}
