import { parseDate } from "../dates";
import { parseMoney } from "../money";
import { normalize } from "../text";
import type { ParseResult, RawRow } from "./types";

/** Escolhe o separador mais frequente (fora de aspas) nas primeiras linhas. */
function detectDelimiter(lines: string[]): string {
  const counts: Record<string, number> = { ";": 0, ",": 0, "\t": 0, "|": 0 };
  for (const line of lines) {
    let inQ = false;
    for (const c of line) {
      if (c === '"') inQ = !inQ;
      else if (!inQ && c in counts) counts[c]++;
    }
  }
  const [best, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return n > 0 ? best : ",";
}

/** Parser CSV com suporte a aspas, aspas escapadas e quebras de linha dentro de campos. */
export function splitCsv(text: string, delimiter: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQ = false;
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === delimiter) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f.trim() !== "")) out.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) out.push(row);
  return out;
}

const RE_DATE = /^(data|date|dt)\b|data (da )?(compra|lancamento|transacao|movimento)/;
const RE_DESC = /(descri|histor|title|titulo|estabelecimento|lancamento|memo|detalhe|identifica)/;
const RE_AMOUNT = /^(valor|amount|value|quantia|valor \(r\$\)|valor r\$)/;
const RE_DEBIT = /(debito|saida)/;
const RE_CREDIT = /(credito|entrada)/;

type Cols = { date: number; desc: number; amount: number; debit: number; credit: number };

function findColumns(header: string[]): Cols | null {
  const h = header.map((x) => normalize(x).replace(/["']/g, ""));
  const used = new Set<number>();
  const pick = (re: RegExp, exclude?: RegExp) => {
    const i = h.findIndex((x, idx) => !used.has(idx) && re.test(x) && !(exclude && exclude.test(x)));
    if (i >= 0) used.add(i);
    return i;
  };
  const date = pick(RE_DATE);
  const amount = pick(RE_AMOUNT, /saldo/);
  const debit = amount < 0 ? pick(RE_DEBIT, /saldo/) : -1;
  const credit = amount < 0 ? pick(RE_CREDIT, /saldo/) : -1;
  // descrição: preferir "descrição"/"histórico"/"title"; "identificador" (Nubank) só se não houver outra
  let desc = pick(/(descri|histor|title|titulo|estabelecimento|memo|detalhe)/);
  if (desc < 0) desc = pick(RE_DESC, /saldo/);
  if (date < 0 || desc < 0 || (amount < 0 && debit < 0 && credit < 0)) return null;
  return { date, desc, amount, debit, credit };
}

export function parseCsv(text: string, fileName = ""): ParseResult {
  const warnings: string[] = [];
  const clean = text.replace(/^﻿/, "");
  const firstLines = clean.split(/\r?\n/).slice(0, 20);
  const delimiter = detectDelimiter(firstLines.slice(0, 10));
  const table = splitCsv(clean, delimiter);

  // alguns bancos colocam um "cabeçalho" com nome/conta antes da tabela: procura a linha de títulos
  let headerIdx = -1;
  let cols: Cols | null = null;
  for (let i = 0; i < Math.min(table.length, 20); i++) {
    cols = findColumns(table[i]);
    if (cols) { headerIdx = i; break; }
  }
  if (!cols) {
    return { format: "CSV", hint: "UNKNOWN", rows: [], warnings: ["Não encontrei as colunas de data, descrição e valor. Verifique se o arquivo tem cabeçalho (ex.: Data;Descrição;Valor)."] };
  }

  const header = table[headerIdx].map((x) => normalize(x));
  const fname = normalize(fileName);
  // Nubank fatura: "date,title,amount"; nomes de arquivo com "fatura"/"invoice"/"cartao"
  const hint: ParseResult["hint"] =
    header.includes("title") || /fatura|invoice|cartao|card/.test(fname) ? "CARD" : header.some((x) => x.includes("saldo")) || /extrato|conta/.test(fname) ? "ACCOUNT" : "UNKNOWN";

  const rows: RawRow[] = [];
  for (const r of table.slice(headerIdx + 1)) {
    const rawDate = r[cols.date] ?? "";
    const date = parseDate(rawDate);
    const description = (r[cols.desc] ?? "").trim();
    let amount: number | null = null;
    if (cols.amount >= 0) amount = parseMoney(r[cols.amount]);
    else {
      const d = parseMoney(r[cols.debit]);
      const c = parseMoney(r[cols.credit]);
      if (d) amount = -Math.abs(d);
      else if (c) amount = Math.abs(c);
    }
    if (!date) {
      if (rawDate.trim() && !/total|saldo/i.test(r.join(" "))) warnings.push(`Linha ignorada (data inválida): ${r.join(delimiter).slice(0, 80)}`);
      continue;
    }
    if (amount === null || amount === 0) continue;
    if (/^saldo/i.test(normalize(description))) continue; // linhas "SALDO DO DIA"
    rows.push({ date, description: description || "Sem descrição", amountCents: amount });
  }
  if (!rows.length) warnings.push("Nenhuma transação válida encontrada no CSV.");
  return { format: "CSV", hint, rows, warnings };
}
