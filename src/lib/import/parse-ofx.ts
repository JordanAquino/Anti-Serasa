import { parseDate } from "../dates";
import { parseMoney } from "../money";
import type { ParseResult, RawRow } from "./types";

function tag(block: string, name: string): string | undefined {
  // OFX 1.x (SGML, sem fechamento) e 2.x (XML)
  const re = new RegExp(`<${name}>([^<\\r\\n]*)`, "i");
  const m = block.match(re);
  return m ? m[1].trim() : undefined;
}

function decodeEntities(s: string): string {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

export function looksLikeOfx(text: string): boolean {
  return /<OFX>/i.test(text) || /OFXHEADER/i.test(text);
}

export function parseOfx(text: string): ParseResult {
  const warnings: string[] = [];
  const hint = /<CREDITCARDMSGSRSV1>|<CCSTMTRS>/i.test(text) ? "CARD" : /<BANKMSGSRSV1>|<STMTRS>/i.test(text) ? "ACCOUNT" : "UNKNOWN";
  const blocks = text.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>/i)[0]);
  const rows: RawRow[] = [];
  for (const b of blocks) {
    const date = parseDate(tag(b, "DTPOSTED") || tag(b, "DTUSER") || "");
    const amount = parseMoney((tag(b, "TRNAMT") || "").replace(",", "."));
    const memo = tag(b, "MEMO");
    const name = tag(b, "NAME");
    const description = decodeEntities([name, memo].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" - ") || "Sem descrição");
    if (!date || amount === null) {
      warnings.push(`Transação ignorada (data/valor inválido): ${description}`);
      continue;
    }
    rows.push({ date, description, amountCents: amount, externalId: tag(b, "FITID") });
  }
  if (!rows.length) warnings.push("Nenhuma transação encontrada no OFX.");
  return { format: "OFX", hint, rows, warnings };
}
