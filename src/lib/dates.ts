/** Utilitários de data. Datas são guardadas ao meio-dia UTC para evitar deslocamento de fuso. */

export function makeDate(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}

/** Aceita YYYY-MM-DD, DD/MM/YYYY, DD/MM/YY, DD-MM-YYYY, YYYYMMDD[HHMMSS...] (OFX) */
export function parseDate(raw: string): Date | null {
  const s = (raw || "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return makeDate(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    let y = +m[3];
    if (y < 100) y += 2000;
    return makeDate(y, +m[2], +m[1]);
  }
  m = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (m) return makeDate(+m[1], +m[2], +m[3]);
  return null;
}

export function ym(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function addMonths(competencia: string, n: number): string {
  const [y, m] = competencia.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

export function monthDiff(from: string, to: string): number {
  const [y1, m1] = from.split("-").map(Number);
  const [y2, m2] = to.split("-").map(Number);
  return (y2 * 12 + m2) - (y1 * 12 + m1);
}

export function daysInMonth(competencia: string): number {
  const [y, m] = competencia.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export function labelMonth(competencia: string, long = false): string {
  const [y, m] = competencia.split("-").map(Number);
  return long ? `${MESES_LONGOS[m - 1]} de ${y}` : `${MESES[m - 1]}/${String(y).slice(2)}`;
}

/** "Hoje" no fuso de São Paulo, como Date ao meio-dia UTC */
export function today(): Date {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return parseDate(parts)!;
}

export function currentMonth(): string {
  return ym(today());
}

/**
 * Mês de vencimento da fatura em que uma compra cai.
 * Compras no dia do fechamento ou depois entram na fatura seguinte.
 */
export function invoiceMonthFor(purchase: Date, closingDay: number, dueDay: number): string {
  let closingMonth = ym(purchase);
  if (purchase.getUTCDate() >= closingDay) closingMonth = addMonths(closingMonth, 1);
  // se o vencimento é antes do fechamento no calendário, vence no mês seguinte ao fechamento
  return dueDay <= closingDay ? addMonths(closingMonth, 1) : closingMonth;
}

export function fmtDate(d: Date | string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return `${String(date.getUTCDate()).padStart(2, "0")}/${String(date.getUTCMonth() + 1).padStart(2, "0")}/${date.getUTCFullYear()}`;
}
