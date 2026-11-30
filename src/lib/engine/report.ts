import { fmt, fmtAbs } from "../money";
import { labelMonth } from "../dates";
import type { SpendingPower } from "./spending";
import type { CategoryBudget } from "./budget";
import type { Subscription, Suggestion } from "./insights";
import type { GoalPlan, ProjectionMonth } from "./projection";

export type Snapshot = {
  month: string;
  power: SpendingPower;
  budgets: CategoryBudget[];
  rule: { essencial: { cents: number; pct: number }; estilo: { cents: number; pct: number }; poupanca: { cents: number; pct: number } };
  subscriptions: Subscription[];
  suggestions: Suggestion[];
  projection: ProjectionMonth[];
  goals: GoalPlan[];
  topMerchants: { merchant: string; totalCents: number; count: number }[];
  cards: { name: string; invoiceCents: number; nextInvoiceCents: number; limitCents: number }[];
  /** quem usou seu cartão e quanto deve */
  receivables?: { name: string; balanceCents: number; upcomingCents: number }[];
};

/** Resumo em Markdown: base do assistente local e do botão "copiar para o Claude". */
export function buildReport(s: Snapshot): string {
  const p = s.power;
  const lines: string[] = [];
  lines.push(`# Minhas finanças — ${labelMonth(s.month, true)}`);
  lines.push("");
  lines.push("## Situação do mês");
  lines.push(`- Renda esperada: ${fmt(p.incomeCents)}`);
  lines.push(`- Já gasto: ${fmt(p.spentCents)}`);
  lines.push(`- Parcelas ainda a cobrar no mês: ${fmt(p.installmentsCents)}`);
  lines.push(`- Fixos ainda não pagos: ${fmt(p.pendingFixedCents)}${p.pendingFixed.length ? ` (${p.pendingFixed.map((f) => `${f.description} ${fmtAbs(f.amountCents)}`).join(", ")})` : ""}`);
  lines.push(`- Meta de poupança reservada: ${fmt(p.savingsTargetCents)}`);
  lines.push(`- **Livre para gastar: ${fmt(p.freeCents)}** — ${fmt(p.dailyCents)}/dia nos ${p.daysLeft} dias restantes`);
  lines.push("");
  lines.push("## Regra 50/30/20");
  lines.push(`- Essenciais: ${fmt(s.rule.essencial.cents)} (${s.rule.essencial.pct}% — ideal até 50%)`);
  lines.push(`- Estilo de vida: ${fmt(s.rule.estilo.cents)} (${s.rule.estilo.pct}% — ideal até 30%)`);
  lines.push(`- Sobra/poupança: ${fmt(s.rule.poupanca.cents)} (${s.rule.poupanca.pct}% — ideal 20%+)`);
  lines.push("");
  lines.push("## Gastos por categoria (mês | média 3 meses | limite)");
  for (const b of s.budgets.slice(0, 15)) {
    lines.push(`- ${b.name}: ${fmt(b.spentCents)} | ${fmt(b.avgCents)} | ${b.limitCents ? fmt(b.limitCents) : "sem limite"}${b.status === "estourado" ? " ⚠ estourado" : ""}`);
  }
  if (s.cards.length) {
    lines.push("");
    lines.push("## Cartões");
    for (const c of s.cards) lines.push(`- ${c.name}: fatura do mês ${fmt(c.invoiceCents)}, próxima fatura até agora ${fmt(c.nextInvoiceCents)}, limite ${fmt(c.limitCents)}`);
  }
  const rec = (s.receivables ?? []).filter((r) => r.balanceCents !== 0 || r.upcomingCents > 0);
  if (rec.length) {
    lines.push("");
    lines.push("## Gastos de terceiros no meu cartão (fora dos meus totais)");
    for (const r of rec) lines.push(`- ${r.name}: deve ${fmt(r.balanceCents)} agora${r.upcomingCents ? ` + ${fmt(r.upcomingCents)} em parcelas a vencer` : ""}`);
  }
  if (s.subscriptions.length) {
    lines.push("");
    lines.push("## Cobranças recorrentes detectadas");
    for (const x of s.subscriptions) lines.push(`- ${x.label}: ${fmt(x.monthlyCents)}/mês (visto em ${x.months} meses)`);
  }
  lines.push("");
  lines.push("## Maiores estabelecimentos do mês");
  for (const m of s.topMerchants.slice(0, 10)) lines.push(`- ${m.merchant}: ${fmt(m.totalCents)} em ${m.count} compra(s)`);
  if (s.suggestions.length) {
    lines.push("");
    lines.push("## Alertas e sugestões automáticas");
    for (const x of s.suggestions) lines.push(`- [${x.severity}] ${x.title}. ${x.detail}${x.monthlySavingsCents > 0 ? ` (economia estimada ${fmt(x.monthlySavingsCents)}/mês)` : ""}`);
  }
  lines.push("");
  lines.push("## Projeção (próximos 6 meses)");
  for (const m of s.projection.slice(0, 6)) lines.push(`- ${m.label}: renda ${fmt(m.incomeCents)}, fixos ${fmt(m.fixedCents)}, parcelas ${fmt(m.installmentsCents)}, variável ${fmt(m.variableCents)} → saldo ${fmt(m.balanceCents)} (acumulado ${fmt(m.cumulativeCents)})`);
  if (s.goals.length) {
    lines.push("");
    lines.push("## Metas");
    for (const g of s.goals) lines.push(`- ${g.name}: ${fmt(g.savedCents)} de ${fmt(g.targetCents)} (${g.progressPct}%)${g.monthlyNeededCents !== null ? `, precisa de ${fmt(g.monthlyNeededCents)}/mês — ${g.feasible ? "cabe na sobra" : "NÃO cabe na sobra atual"}` : ""}`);
  }
  return lines.join("\n");
}

export const CLAUDE_PROMPT = `Você é meu consultor financeiro pessoal. Abaixo está o resumo das minhas finanças gerado pelo meu sistema.
Analise e me responda de forma direta:
1. Diagnóstico em 3 frases.
2. Os 5 cortes com maior impacto, com valor estimado de economia mensal.
3. Limites que eu deveria adotar por categoria no próximo mês.
4. Se minhas metas são realistas e o que ajustar.
5. Um plano simples para as próximas 4 semanas.`;
