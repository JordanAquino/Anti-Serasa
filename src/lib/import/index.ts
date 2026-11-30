import { createHash } from "crypto";
import { addMonths, invoiceMonthFor, ym } from "../dates";
import { merchantKey, normalize } from "../text";
import { categorize, type Rule } from "./categorize";
import { detectInstallment, isPaymentOrTransfer } from "./detect";
import { looksLikeOfx, parseOfx } from "./parse-ofx";
import { parseCsv } from "./parse-csv";
import type { ParseResult } from "./types";

export type ImportTarget = { type: "card"; id: number; closingDay: number; dueDay: number } | { type: "account"; id: number };

export type PreviewRow = {
  date: string; // ISO
  competencia: string;
  description: string;
  merchant: string;
  amountCents: number; // já normalizado: negativo = despesa
  categoryId: number | null;
  installmentNumber: number | null;
  installmentTotal: number | null;
  installmentGroup: string | null;
  ignored: boolean;
  hash: string;
  duplicate: boolean;
};

export type Preview = {
  format: "OFX" | "CSV";
  hint: ParseResult["hint"];
  invertedSign: boolean;
  suggestedInvoiceMonth: string | null;
  rows: PreviewRow[];
  warnings: string[];
};

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 24);

export function parseFile(text: string, fileName: string): ParseResult {
  return looksLikeOfx(text) || /\.ofx$/i.test(fileName) ? parseOfx(text) : parseCsv(text, fileName);
}

export function targetKey(t: ImportTarget) {
  return `${t.type}:${t.id}`;
}

export function installmentGroupId(target: ImportTarget, merchant: string, total: number, absCents: number, originCompetencia: string) {
  return sha1(`${targetKey(target)}|${merchant}|${total}|${absCents}|${originCompetencia}`);
}

/**
 * Transforma o arquivo em linhas prontas para gravar.
 * - cartão: se a maioria dos valores vier positiva, o arquivo usa "positivo = compra" → inverte o sinal
 * - competência: conta = mês da data; cartão = mês da fatura (informado ou calculado pelo fechamento)
 */
export function buildPreview(
  parsed: ParseResult,
  target: ImportTarget,
  rules: Rule[],
  existingHashes: Set<string>,
  opts: { invoiceMonth?: string | null; existingInstallments?: Set<string> } = {},
): Preview {
  const warnings = [...parsed.warnings];
  const positives = parsed.rows.filter((r) => r.amountCents > 0).length;
  const invertedSign = target.type === "card" && positives > parsed.rows.length / 2;

  // sugestão de mês da fatura: mês de fatura da compra (não parcelada) mais recente
  let suggestedInvoiceMonth: string | null = null;
  if (target.type === "card" && parsed.rows.length) {
    const nonInst = parsed.rows.filter((r) => !detectInstallment(r.description));
    const ref = (nonInst.length ? nonInst : parsed.rows).reduce((a, b) => (a.date > b.date ? a : b));
    suggestedInvoiceMonth = invoiceMonthFor(ref.date, target.closingDay, target.dueDay);
  }

  const seen = new Map<string, number>();
  const rows: PreviewRow[] = parsed.rows.map((r) => {
    const amountCents = invertedSign ? -r.amountCents : r.amountCents;
    const merchant = merchantKey(r.description);
    const competencia =
      target.type === "card"
        ? opts.invoiceMonth || invoiceMonthFor(r.date, target.closingDay, target.dueDay)
        : ym(r.date);

    const inst = amountCents < 0 ? detectInstallment(r.description) : null;
    const installmentGroup = inst
      ? installmentGroupId(target, merchant, inst.total, Math.abs(amountCents), addMonths(competencia, -(inst.n - 1)))
      : null;

    // hash estável: FITID do OFX quando existir; senão data+valor+descrição+ocorrência no arquivo
    const base = r.externalId
      ? `${targetKey(target)}|fitid|${r.externalId}|${r.amountCents}`
      : `${targetKey(target)}|${r.date.toISOString().slice(0, 10)}|${r.amountCents}|${normalize(r.description)}`;
    const occ = (seen.get(base) ?? 0) + 1;
    seen.set(base, occ);
    const hash = sha1(`${base}|${occ}`);

    const ignored = isPaymentOrTransfer(r.description);
    const duplicate =
      existingHashes.has(hash) || (!!installmentGroup && !!opts.existingInstallments?.has(`${installmentGroup}#${inst!.n}`));

    return {
      date: r.date.toISOString(),
      competencia,
      description: r.description,
      merchant,
      amountCents,
      categoryId: ignored ? null : categorize(r.description, rules),
      installmentNumber: inst?.n ?? null,
      installmentTotal: inst?.total ?? null,
      installmentGroup,
      ignored,
      hash,
      duplicate,
    };
  });

  if (invertedSign) warnings.push("Arquivo de cartão com compras em valor positivo: sinais invertidos automaticamente (compras = saída).");
  return { format: parsed.format, hint: parsed.hint, invertedSign, suggestedInvoiceMonth, rows, warnings };
}

/** Parcelas futuras a projetar a partir de uma parcela real. */
export function futureInstallments(row: PreviewRow) {
  if (!row.installmentGroup || !row.installmentNumber || !row.installmentTotal) return [];
  const out = [];
  for (let k = row.installmentNumber + 1; k <= row.installmentTotal; k++) {
    out.push({
      number: k,
      competencia: addMonths(row.competencia, k - row.installmentNumber),
      hash: sha1(`proj|${row.installmentGroup}|${k}`),
    });
  }
  return out;
}
