import { addMonths, daysInMonth, monthDiff } from "../dates";
import { normalize } from "../text";
import type { ERecurring, ESettings, ETx } from "./types";

/** Entra nos SEUS totais? (exclui pagamento de fatura, transferências, ignorados e gastos de terceiros) */
export const countable = (t: ETx) => !t.ignored && t.categoryKind !== "TRANSFERENCIA" && !t.personId;
export const isExpense = (t: ETx) => countable(t) && t.amountCents < 0;
export const isIncome = (t: ETx) => countable(t) && t.amountCents > 0 && t.categoryKind !== "INVESTIMENTO";

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

export const inMonth = (txs: ETx[], m: string) => txs.filter((t) => t.competencia === m);

/** Meses anteriores a `month` que têm lançamentos reais (até `n`). */
export function historyMonths(txs: ETx[], month: string, n = 3): string[] {
  const months = new Set(txs.filter((t) => !t.projected && t.competencia < month).map((t) => t.competencia));
  return [...months].sort().reverse().slice(0, n);
}

export function monthTotals(txs: ETx[], month: string) {
  const list = inMonth(txs, month);
  const real = list.filter((t) => !t.projected);
  const income = sum(real.filter(isIncome).map((t) => t.amountCents));
  const spent = 0 - sum(real.filter(isExpense).map((t) => t.amountCents));
  const projectedInstallments = 0 - sum(list.filter((t) => t.projected && isExpense(t)).map((t) => t.amountCents));
  const realInstallments = 0 - sum(real.filter((t) => isExpense(t) && t.installmentTotal).map((t) => t.amountCents));
  const invested = 0 - sum(real.filter((t) => countable(t) && t.categoryKind === "INVESTIMENTO" && t.amountCents < 0).map((t) => t.amountCents));
  return { income, spent, projectedInstallments, realInstallments, invested };
}

export function recurringMatched(r: ERecurring, txs: ETx[], month: string): boolean {
  const p = normalize(r.matchPattern || r.description);
  if (!p) return false;
  return inMonth(txs, month).some(
    (t) => !t.projected && Math.sign(t.amountCents) === Math.sign(r.amountCents) && normalize(t.description).includes(p),
  );
}

/** Fixos de despesa ainda não lançados no mês (vão sair até o fim do mês). */
export function pendingFixed(recurrings: ERecurring[], txs: ETx[], month: string): ERecurring[] {
  return recurrings.filter((r) => r.active && r.amountCents < 0 && !recurringMatched(r, txs, month));
}

/** Renda esperada do mês: valor configurado > maior entre (realizada, fixos de receita, mediana dos últimos 3 meses). */
export function expectedIncome(txs: ETx[], recurrings: ERecurring[], settings: ESettings, month: string): number {
  if (settings.expectedIncomeCents) return settings.expectedIncomeCents;
  const realized = monthTotals(txs, month).income;
  const fixedIncome = sum(recurrings.filter((r) => r.active && r.amountCents > 0).map((r) => r.amountCents));
  const hist = median(historyMonths(txs, month).map((m) => monthTotals(txs, m).income));
  return Math.max(realized, fixedIncome, hist);
}

export function daysLeftInMonth(month: string, todayIso: string): number {
  const todayMonth = todayIso.slice(0, 7);
  const diff = monthDiff(todayMonth, month);
  if (diff < 0) return 0;
  if (diff > 0) return daysInMonth(month);
  return daysInMonth(month) - Number(todayIso.slice(8, 10)) + 1; // inclui hoje
}

/** Fração do mês já decorrida (0..1), para medir o "ritmo" de gasto. */
export function monthProgress(month: string, todayIso: string): number {
  const total = daysInMonth(month);
  return Math.min(1, Math.max(0, (total - daysLeftInMonth(month, todayIso) + 1) / total));
}

export { addMonths };
