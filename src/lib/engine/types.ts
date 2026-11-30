export type Kind = "ESSENCIAL" | "ESTILO_VIDA" | "INVESTIMENTO" | "RECEITA" | "TRANSFERENCIA";

export type ETx = {
  date: string;
  competencia: string;
  description: string;
  merchant: string;
  amountCents: number;
  categoryId: number | null;
  categoryName: string | null;
  categoryKind: Kind | null;
  projected: boolean;
  ignored: boolean;
  installmentNumber: number | null;
  installmentTotal: number | null;
  cardId: number | null;
  /** gasto de terceiro (cartão emprestado): fora dos seus totais */
  personId?: number | null;
};

export type ECategory = { id: number; name: string; kind: Kind; color: string; monthlyLimitCents: number | null };

export type ERecurring = {
  id: number;
  description: string;
  matchPattern: string;
  amountCents: number;
  active: boolean;
  categoryId: number | null;
  dayOfMonth: number;
};

export type ESettings = { savingsRatePct: number; expectedIncomeCents: number | null };

export type EGoal = { id: number; name: string; targetCents: number; savedCents: number; deadline: string | null; priority: number };
