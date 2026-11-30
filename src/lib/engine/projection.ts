import { addMonths, expectedIncome, historyMonths, inMonth, isExpense, median, monthTotals, recurringMatched, sum } from "./core";
import { monthDiff } from "../dates";
import type { EGoal, ERecurring, ESettings, ETx } from "./types";
import { labelMonth } from "../dates";

export type ProjectionMonth = {
  month: string;
  label: string;
  incomeCents: number;
  fixedCents: number;
  installmentsCents: number;
  variableCents: number;
  balanceCents: number;
  cumulativeCents: number;
};

/**
 * Projeta os próximos meses:
 *   despesa = fixos cadastrados + parcelas já previstas + gasto variável típico (mediana dos últimos meses)
 */
export function projection(txs: ETx[], recurrings: ERecurring[], settings: ESettings, fromMonth: string, months = 12): ProjectionMonth[] {
  const hist = historyMonths(txs, fromMonth);
  const fixed = 0 - sum(recurrings.filter((r) => r.active && r.amountCents < 0).map((r) => r.amountCents));
  // variável histórico = total gasto − parcelas − fixos identificados naquele mês
  const variableHist = hist.map((m) => {
    const t = monthTotals(txs, m);
    const fixedThatMonth = 0 - sum(recurrings.filter((r) => r.active && r.amountCents < 0 && recurringMatched(r, txs, m)).map((r) => r.amountCents));
    return Math.max(0, t.spent - t.realInstallments - fixedThatMonth);
  });
  const variable = median(variableHist);
  const income = expectedIncome(txs, recurrings, settings, fromMonth);

  let cumulative = 0;
  const out: ProjectionMonth[] = [];
  for (let i = 0; i < months; i++) {
    const m = addMonths(fromMonth, i);
    const installments = 0 - sum(inMonth(txs, m).filter((t) => isExpense(t) && t.installmentTotal).map((t) => t.amountCents));
    const balance = income - fixed - installments - variable;
    cumulative += balance;
    out.push({ month: m, label: labelMonth(m), incomeCents: income, fixedCents: fixed, installmentsCents: installments, variableCents: variable, balanceCents: balance, cumulativeCents: cumulative });
  }
  return out;
}

export type GoalPlan = EGoal & {
  remainingCents: number;
  monthsLeft: number | null;
  monthlyNeededCents: number | null;
  progressPct: number;
  feasible: boolean | null;
};

/** Quanto guardar por mês para cada meta e se cabe na sobra projetada (por ordem de prioridade). */
export function goalPlans(goals: EGoal[], monthlySurplusCents: number, currentMonth: string): GoalPlan[] {
  let available = monthlySurplusCents;
  return [...goals]
    .sort((a, b) => a.priority - b.priority || (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"))
    .map((g) => {
      const remaining = Math.max(0, g.targetCents - g.savedCents);
      const monthsLeft = g.deadline ? Math.max(1, monthDiff(currentMonth, g.deadline.slice(0, 7))) : null;
      const monthly = monthsLeft ? Math.ceil(remaining / monthsLeft) : null;
      let feasible: boolean | null = null;
      if (monthly !== null) {
        feasible = monthly <= available;
        available -= monthly;
      }
      return {
        ...g,
        remainingCents: remaining,
        monthsLeft,
        monthlyNeededCents: monthly,
        progressPct: g.targetCents ? Math.min(100, Math.round((g.savedCents / g.targetCents) * 100)) : 0,
        feasible,
      };
    });
}
