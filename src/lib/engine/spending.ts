import { daysLeftInMonth, expectedIncome, monthTotals, pendingFixed, sum } from "./core";
import type { ERecurring, ESettings, ETx } from "./types";

export type SpendingPower = {
  month: string;
  incomeCents: number;
  spentCents: number;
  installmentsCents: number;
  pendingFixedCents: number;
  pendingFixed: { description: string; amountCents: number; dayOfMonth: number }[];
  savingsTargetCents: number;
  freeCents: number;
  daysLeft: number;
  dailyCents: number;
  weeklyCents: number;
  status: "folga" | "atencao" | "estourado";
};

/**
 * "Quanto posso gastar":
 *   livre = renda esperada − já gasto − parcelas a cobrar − fixos ainda não pagos − meta de poupança
 *   limite diário = livre ÷ dias restantes
 */
export function spendingPower(txs: ETx[], recurrings: ERecurring[], settings: ESettings, month: string, todayIso: string): SpendingPower {
  const income = expectedIncome(txs, recurrings, settings, month);
  const t = monthTotals(txs, month);
  const pend = pendingFixed(recurrings, txs, month);
  const pendingFixedCents = 0 - sum(pend.map((r) => r.amountCents));
  const savingsTargetCents = Math.round((income * settings.savingsRatePct) / 100);
  const freeCents = income - t.spent - t.projectedInstallments - pendingFixedCents - savingsTargetCents;
  const daysLeft = daysLeftInMonth(month, todayIso);
  const dailyCents = daysLeft > 0 ? Math.floor(Math.max(0, freeCents) / daysLeft) : 0;
  const status = freeCents < 0 ? "estourado" : income > 0 && freeCents < income * 0.05 ? "atencao" : "folga";
  return {
    month,
    incomeCents: income,
    spentCents: t.spent,
    installmentsCents: t.projectedInstallments,
    pendingFixedCents,
    pendingFixed: pend.map((r) => ({ description: r.description, amountCents: r.amountCents, dayOfMonth: r.dayOfMonth })),
    savingsTargetCents,
    freeCents,
    daysLeft,
    dailyCents,
    weeklyCents: Math.min(dailyCents * 7, Math.max(0, freeCents)),
    status,
  };
}
