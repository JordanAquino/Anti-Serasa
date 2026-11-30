import { all, type PaymentRow, type PersonRow } from "./db";
import { currentMonth, fmtDate, labelMonth } from "./dates";
import { fmt } from "./money";

export type ReceivableItem = {
  id: number;
  date: string;
  competencia: string;
  description: string;
  amountCents: number; // valor que a pessoa deve (positivo = débito dela; negativo = estorno)
  projected: boolean;
  installmentNumber: number | null;
  installmentTotal: number | null;
  origin: string;
};

export type PersonBalance = PersonRow & {
  items: ReceivableItem[];
  payments: PaymentRow[];
  dueCents: number; // já cobrado em faturas até o mês atual
  paidCents: number;
  balanceCents: number; // devido − pago
  upcomingCents: number; // parcelas futuras ainda a vencer
  nextMonths: { month: string; cents: number }[];
};

/**
 * Saldo de cada pessoa que usou seu cartão/conta.
 * "Devido" considera tudo cuja fatura vence até o mês atual; parcelas de meses seguintes ficam em "a vencer".
 */
export function personBalances(month = currentMonth()): PersonBalance[] {
  const people = all<PersonRow>("SELECT * FROM person ORDER BY name");
  const items = all<Omit<ReceivableItem, "projected"> & { personId: number; projected: number }>(
    `SELECT t.id, t.personId, t.date, t.competencia, t.description, -t.amountCents AS amountCents, t.projected,
            t.installmentNumber, t.installmentTotal, COALESCE(c.name, a.name, 'Dinheiro') AS origin
     FROM tx t LEFT JOIN card c ON c.id = t.cardId LEFT JOIN account a ON a.id = t.accountId
     WHERE t.personId IS NOT NULL AND t.ignored = 0
     ORDER BY t.competencia, t.date`,
  );
  const payments = all<PaymentRow>("SELECT * FROM person_payment ORDER BY date");
  return people.map((p) => {
    const mine = items.filter((i) => i.personId === p.id).map((i) => ({ ...i, projected: !!i.projected }));
    const pays = payments.filter((x) => x.personId === p.id);
    const dueCents = mine.filter((i) => i.competencia <= month).reduce((a, i) => a + i.amountCents, 0);
    const upcoming = mine.filter((i) => i.competencia > month);
    const paidCents = pays.reduce((a, x) => a + x.amountCents, 0);
    const byMonth = new Map<string, number>();
    for (const i of upcoming) byMonth.set(i.competencia, (byMonth.get(i.competencia) ?? 0) + i.amountCents);
    return {
      ...p,
      items: mine,
      payments: pays,
      dueCents,
      paidCents,
      balanceCents: dueCents - paidCents,
      upcomingCents: upcoming.reduce((a, i) => a + i.amountCents, 0),
      nextMonths: [...byMonth.entries()].map(([m, cents]) => ({ month: m, cents })),
    };
  });
}

/** Texto de cobrança pronto para mandar no WhatsApp. */
export function chargeMessage(p: PersonBalance, month = currentMonth()): string {
  const due = p.items.filter((i) => i.competencia <= month);
  const lines = [`Oi, ${p.name.split(" ")[0]}! Segue o que ficou no meu cartão:`, ""];
  const byMonth = new Map<string, ReceivableItem[]>();
  for (const i of due) byMonth.set(i.competencia, [...(byMonth.get(i.competencia) ?? []), i]);
  for (const [m, list] of byMonth) {
    lines.push(`*Fatura ${labelMonth(m)}*`);
    for (const i of list) {
      const parc = i.installmentTotal ? ` (${i.installmentNumber}/${i.installmentTotal})` : "";
      lines.push(`• ${fmtDate(i.date)} ${i.description}${parc}: ${fmt(i.amountCents)}`);
    }
    lines.push("");
  }
  lines.push(`Total: ${fmt(p.dueCents)}`);
  if (p.paidCents > 0) lines.push(`Já recebi: ${fmt(p.paidCents)}`);
  lines.push(`*Falta pagar: ${fmt(p.balanceCents)}*`);
  if (p.upcomingCents > 0) {
    lines.push("");
    lines.push(`Ainda vêm parcelas nos próximos meses: ${p.nextMonths.map((n) => `${labelMonth(n.month)} ${fmt(n.cents)}`).join(", ")}.`);
  }
  return lines.join("\n");
}

export function totalReceivable() {
  const b = personBalances();
  return {
    balanceCents: b.reduce((a, p) => a + Math.max(0, p.balanceCents), 0),
    upcomingCents: b.reduce((a, p) => a + p.upcomingCents, 0),
    people: b.filter((p) => p.balanceCents > 0 || p.upcomingCents > 0).length,
  };
}
