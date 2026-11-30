import { normalize } from "../text";

/** Detecta "Parcela 2/10", "2/10", "PARC 02/10", "2 de 10" na descrição. */
export function detectInstallment(description: string): { n: number; total: number } | null {
  const s = normalize(description);
  const patterns = [
    /parc(?:ela)?\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})/, // com prefixo: aceita em qualquer posição
    /(?:^|\s|-)(\d{1,2})\s*\/\s*(\d{1,2})\s*$/, // "2/10" no final da descrição
    /(?:^|\s)(\d{1,2})\s+de\s+(\d{1,2})\s*$/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const n = +m[1];
      const total = +m[2];
      if (n >= 1 && total >= 2 && n <= total && total <= 48) return { n, total };
    }
  }
  return null;
}

const PAYMENT_PATTERNS = [
  "pagamento recebido",
  "pagamento de fatura",
  "pagamento fatura",
  "pgto fatura",
  "pag fatura",
  "fatura do cartao",
  "fatura cartao",
  "pagto cartao",
  "pagamento cartao",
  "credito de pagamento",
  "transferencia entre contas",
  "aplicacao rdb",
  "resgate rdb",
  "aplicacao poupanca",
  "resgate poupanca",
];

/** Lançamentos que não são gasto/receita de verdade (evita contar a fatura duas vezes). */
export function isPaymentOrTransfer(description: string): boolean {
  const s = normalize(description);
  return PAYMENT_PATTERNS.some((p) => s.includes(p));
}
