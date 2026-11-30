import { all, get, run, transaction, type CardRow, type CategoryRow } from "../db";
import { buildPreview, futureInstallments, parseFile, type ImportTarget, type Preview } from "./index";

export function resolveTarget(target: string): ImportTarget {
  const [type, idStr] = target.split(":");
  const id = Number(idStr);
  if (type === "card") {
    const c = get<CardRow>("SELECT * FROM card WHERE id = ?", id);
    if (!c) throw new Error("Cartão não encontrado");
    return { type: "card", id, closingDay: c.closingDay, dueDay: c.dueDay };
  }
  if (type === "account") {
    if (!get("SELECT id FROM account WHERE id = ?", id)) throw new Error("Conta não encontrada");
    return { type: "account", id };
  }
  throw new Error("Escolha a conta ou o cartão de destino");
}

export function previewImport(text: string, fileName: string, target: string, invoiceMonth?: string | null): Preview {
  const t = resolveTarget(target);
  const parsed = parseFile(text, fileName);
  const rules = all<{ pattern: string; categoryId: number }>("SELECT pattern, categoryId FROM category_rule");
  const hashes = new Set(all<{ hash: string }>("SELECT hash FROM tx").map((x) => x.hash));
  const inst = new Set(
    all<{ g: string; n: number }>("SELECT installmentGroup AS g, installmentNumber AS n FROM tx WHERE installmentGroup IS NOT NULL AND projected = 0").map((x) => `${x.g}#${x.n}`),
  );
  return buildPreview(parsed, t, rules, hashes, { invoiceMonth, existingInstallments: inst });
}

const INSERT_TX = `INSERT INTO tx (date, competencia, description, merchant, amountCents, categoryId, accountId, cardId,
  installmentGroup, installmentNumber, installmentTotal, projected, ignored, hash, importBatchId)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/**
 * Grava a importação. Reprocessa o arquivo no servidor (não confia nas linhas vindas do navegador).
 * - uma parcela real substitui a parcela projetada correspondente
 * - as parcelas futuras são criadas como "projetadas" (entram no "quanto posso gastar" e na projeção)
 */
export function commitImport(
  text: string,
  fileName: string,
  target: string,
  invoiceMonth: string | null,
  categoryOverrides: Record<string, number | null> = {},
  skipHashes: string[] = [],
  personOverrides: Record<string, number | null> = {},
) {
  const preview = previewImport(text, fileName, target, invoiceMonth);
  const t = resolveTarget(target);
  const rows = preview.rows.filter((r) => !r.duplicate && !skipHashes.includes(r.hash));
  const accountId = t.type === "account" ? t.id : null;
  const cardId = t.type === "card" ? t.id : null;
  const transfer = get<CategoryRow>("SELECT * FROM category WHERE kind = 'TRANSFERENCIA' LIMIT 1");

  return transaction(() => {
    const batchId = run("INSERT INTO import_batch (fileName, format, target, rowCount) VALUES (?, ?, ?, ?)", fileName, preview.format, target, rows.length).id;
    let projectedCreated = 0;
    for (const r of rows) {
      const categoryId = r.hash in categoryOverrides ? categoryOverrides[r.hash] : r.ignored ? (transfer?.id ?? null) : r.categoryId;
      // compra parcelada de terceiro: a pessoa marcada nas parcelas anteriores/previstas continua valendo
      let personId = personOverrides[r.hash] ?? null;
      if (!(r.hash in personOverrides) && r.installmentGroup) {
        personId = get<{ personId: number }>("SELECT personId FROM tx WHERE installmentGroup = ? AND personId IS NOT NULL LIMIT 1", r.installmentGroup)?.personId ?? null;
      }
      if (r.installmentGroup) {
        run("DELETE FROM tx WHERE installmentGroup = ? AND installmentNumber = ? AND projected = 1", r.installmentGroup, r.installmentNumber);
      }
      const realId = run(INSERT_TX, r.date, r.competencia, r.description, r.merchant, r.amountCents, categoryId, accountId, cardId,
        r.installmentGroup, r.installmentNumber, r.installmentTotal, 0, r.ignored ? 1 : 0, r.hash, batchId).id;
      if (personId) run("UPDATE tx SET personId = ? WHERE id = ?", personId, realId);

      for (const f of futureInstallments(r)) {
        if (get("SELECT id FROM tx WHERE installmentGroup = ? AND installmentNumber = ?", r.installmentGroup, f.number)) continue;
        const desc = r.description.replace(/(\d{1,2})(\s*(?:\/|de)\s*)(\d{1,2})(?!.*\d{1,2}\s*(?:\/|de)\s*\d)/i, `${f.number}$2$3`);
        const projId = run(INSERT_TX, r.date, f.competencia, desc, r.merchant, r.amountCents, categoryId, accountId, cardId,
          r.installmentGroup, f.number, r.installmentTotal, 1, 0, f.hash, batchId).id;
        if (personId) run("UPDATE tx SET personId = ? WHERE id = ?", personId, projId);
        projectedCreated++;
      }
    }
    return { batchId, imported: rows.length, skipped: preview.rows.length - rows.length, projectedCreated };
  });
}
