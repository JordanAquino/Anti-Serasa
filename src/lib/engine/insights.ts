import { titleCase } from "../text";
import { fmt } from "../money";
import { addMonths, historyMonths, inMonth, isExpense, median, monthTotals, sum } from "./core";
import type { CategoryBudget } from "./budget";
import type { ERecurring, ETx } from "./types";
import { normalize } from "../text";

export type Subscription = {
  merchant: string;
  label: string;
  monthlyCents: number;
  months: number;
  categoryName: string | null;
  essential: boolean;
  registered: boolean;
};

/** Detecta cobranças que se repetem (mesmo estabelecimento, valor parecido) em meses diferentes. */
export function detectSubscriptions(txs: ETx[], month: string, recurrings: ERecurring[]): Subscription[] {
  const window = [addMonths(month, -3), addMonths(month, -2), addMonths(month, -1), month];
  const groups = new Map<string, ETx[]>();
  for (const t of txs) {
    if (t.projected || !isExpense(t) || t.installmentTotal || !window.includes(t.competencia)) continue;
    const g = groups.get(t.merchant) ?? [];
    g.push(t);
    groups.set(t.merchant, g);
  }
  const out: Subscription[] = [];
  for (const [merchant, list] of groups) {
    const months = new Set(list.map((t) => t.competencia));
    const isSubscriptionCat = normalize(list[0].categoryName ?? "") === "assinaturas";
    if (months.size < (isSubscriptionCat ? 2 : 3) || merchant.startsWith("iof")) continue;
    const perMonth = [...months].map((m) => 0 - sum(list.filter((t) => t.competencia === m).map((t) => t.amountCents)));
    const med = median(perMonth);
    const stable = perMonth.every((v) => Math.abs(v - med) <= med * 0.15);
    const fewPerMonth = list.length <= months.size * 1.5; // assinatura = ~1 cobrança por mês
    if (!stable || !fewPerMonth) continue;
    const registered = recurrings.some((r) => normalize(r.matchPattern) && merchant.includes(normalize(r.matchPattern)));
    out.push({ merchant, label: titleCase(merchant), monthlyCents: med, months: months.size, categoryName: list[0].categoryName, essential: list[0].categoryKind === "ESSENCIAL", registered });
  }
  return out.sort((a, b) => b.monthlyCents - a.monthlyCents);
}

export type Suggestion = {
  id: string;
  severity: "alta" | "media" | "baixa";
  title: string;
  detail: string;
  monthlySavingsCents: number;
};

const FEE_WORDS = ["juros", "iof", "multa", "anuidade", "tarifa", "encargo", "mora", "rotativo", "cesta de servicos", "seguro cartao"];
const SMALL_TICKET_CATEGORIES = ["delivery", "restaurantes", "lanches", "cafe", "conveniencia", "apps de transporte", "transporte por app"];

/** Sugestões de cortes e alertas, todas calculadas por regras — sem IA. */
export function cutSuggestions(
  txs: ETx[],
  month: string,
  incomeCents: number,
  budgets: CategoryBudget[],
  subs: Subscription[],
): Suggestion[] {
  const out: Suggestion[] = [];
  const current = inMonth(txs, month).filter((t) => !t.projected);
  const hist = historyMonths(txs, month);
  const lookback = [month, ...hist];

  // 1. Juros, IOF, multas, anuidade: dinheiro 100% evitável
  const fees = txs.filter((t) => lookback.includes(t.competencia) && !t.projected && isExpense(t) && FEE_WORDS.some((w) => normalize(t.description).includes(w)));
  if (fees.length) {
    const total = 0 - sum(fees.map((t) => t.amountCents));
    const perMonth = Math.round(total / lookback.length);
    out.push({
      id: "tarifas",
      severity: perMonth > incomeCents * 0.01 || fees.some((t) => /juros|rotativo|multa|mora/.test(normalize(t.description))) ? "alta" : "baixa",
      title: "Você está pagando juros, tarifas ou IOF",
      detail: `${fees.length} cobrança(s) nos últimos ${lookback.length} mês(es), total de ${fmt(total)}. Negocie isenção de anuidade/cesta de serviços, evite rotativo e compras internacionais no crédito.`,
      monthlySavingsCents: perMonth,
    });
  }

  // 2. Categorias com limite estourado ou acima do ritmo
  for (const b of budgets) {
    if (b.status === "estourado" && b.limitCents) {
      out.push({
        id: `limite-${b.categoryId}`,
        severity: "alta",
        title: `${b.name}: limite estourado`,
        detail: `Gasto de ${fmt(b.spentCents)} contra limite de ${fmt(b.limitCents)}. Congele essa categoria até o fim do mês.`,
        monthlySavingsCents: b.spentCents - b.limitCents,
      });
    } else if (b.status === "atencao" && b.limitCents) {
      out.push({
        id: `ritmo-${b.categoryId}`,
        severity: "media",
        title: `${b.name}: acima do ritmo`,
        detail: `Já usou ${Math.round((b.usedPct ?? 0) * 100)}% do limite. Mantendo o ritmo atual, vai estourar antes do fim do mês.`,
        monthlySavingsCents: 0,
      });
    }
  }

  // 3. Categorias de estilo de vida crescendo mais de 25% sobre a média
  for (const b of budgets) {
    if (b.kind !== "ESTILO_VIDA" || b.status === "estourado" || b.avgCents < 5000 || b.spentCents <= b.avgCents * 1.25) continue;
    out.push({
      id: `alta-${b.categoryId}`,
      severity: "media",
      title: `${b.name} subiu ${Math.round((b.spentCents / b.avgCents - 1) * 100)}% em relação à média`,
      detail: `Média dos últimos meses: ${fmt(b.avgCents)}. Voltar à média libera essa diferença.`,
      monthlySavingsCents: b.spentCents - b.avgCents,
    });
  }

  // 4. Assinaturas recorrentes
  const optional = subs.filter((s) => !s.essential);
  const subsTotal = sum(optional.map((s) => s.monthlyCents));
  if (optional.length) {
    const top = optional.slice(0, 6).map((s) => `${s.label} (${fmt(s.monthlyCents)})`).join(", ");
    out.push({
      id: "assinaturas",
      severity: subsTotal > incomeCents * 0.05 ? "media" : "baixa",
      title: `${optional.length} assinatura(s)/cobrança(s) recorrente(s) não essenciais somando ${fmt(subsTotal)}/mês`,
      detail: `${top}. Revise o que não usou no último mês — cancelar metade costuma ser fácil. Em 12 meses isso dá ${fmt(subsTotal * 12)}.`,
      monthlySavingsCents: Math.round(subsTotal * 0.5),
    });
  }

  // 5. Muitas compras pequenas (delivery, lanches, app de transporte)
  const small = current.filter((t) => isExpense(t) && t.categoryName && SMALL_TICKET_CATEGORIES.includes(normalize(t.categoryName)));
  const byCat = new Map<string, ETx[]>();
  for (const t of small) byCat.set(t.categoryName!, [...(byCat.get(t.categoryName!) ?? []), t]);
  for (const [cat, list] of byCat) {
    if (list.length < 6) continue;
    const total = 0 - sum(list.map((t) => t.amountCents));
    out.push({
      id: `pequenas-${cat}`,
      severity: "media",
      title: `${list.length} compras de ${cat} este mês`,
      detail: `Somam ${fmt(total)} (ticket médio ${fmt(total / list.length)}). Cortar pela metade a frequência economiza cerca de ${fmt(total / 2)}.`,
      monthlySavingsCents: Math.round(total / 2),
    });
  }

  // 6. Parcelas comprometendo a renda dos próximos meses
  if (incomeCents > 0) {
    const next = addMonths(month, 1);
    const inst = monthTotals(txs, next).projectedInstallments;
    const share = inst / incomeCents;
    if (share > 0.2) {
      out.push({
        id: "parcelas",
        severity: share > 0.35 ? "alta" : "media",
        title: `Parcelas já comprometem ${Math.round(share * 100)}% da renda do mês que vem`,
        detail: "Evite novas compras parceladas até essa fatia cair abaixo de 20%. Parcelamento longo esconde o custo real do mês.",
        monthlySavingsCents: 0,
      });
    }
  }

  const rank = { alta: 0, media: 1, baixa: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || b.monthlySavingsCents - a.monthlySavingsCents);
}
