const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Formata centavos como R$ 1.234,56 */
export function fmt(cents: number): string {
  return brl.format(Math.round(cents || 0) / 100);
}

/** Formata sem sinal (útil para despesas exibidas como valor positivo) */
export function fmtAbs(cents: number): string {
  return fmt(Math.abs(cents || 0));
}

/**
 * Converte texto monetário em centavos. Aceita formatos BR e US:
 * "1.234,56" | "-45,90" | "R$ 10,00" | "1234.56" | "(12,30)" | "12,30-" | "12.30 D"
 */
export function parseMoney(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Math.round(raw * 100);
  let s = String(raw).trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
  if (/-\s*$/.test(s)) { negative = true; s = s.replace(/-\s*$/, ""); }
  if (/\s[dD]$/.test(s)) { negative = true; s = s.replace(/\s[dD]$/, ""); }
  s = s.replace(/\s[cC]$/, "");
  s = s.replace(/R\$|\s/g, "");
  if (s.startsWith("-")) { negative = !negative; s = s.slice(1); }
  if (s.startsWith("+")) s = s.slice(1);
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > lastDot) {
    s = s.replace(/\./g, "").replace(",", "."); // formato BR
  } else if (lastDot > lastComma && lastComma !== -1) {
    s = s.replace(/,/g, ""); // formato US com milhar
  } else if (lastDot !== -1 && lastComma === -1) {
    // "1.234.567" (milhar BR, vários pontos) vs "12.34" (decimal com ponto)
    if (s.split(".").length > 2) s = s.replace(/\./g, "");
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  const cents = Math.round(n * 100);
  return negative ? -cents : cents;
}

export function pct(part: number, total: number): number {
  if (!total) return 0;
  return Math.round((part / total) * 1000) / 10;
}
