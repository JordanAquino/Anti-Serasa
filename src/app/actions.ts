"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth";
import { all, get, run, transaction, type TxRow } from "@/lib/db";
import { commitImport, previewImport } from "@/lib/import/service";
import { parseMoney } from "@/lib/money";
import { parseDate, ym, currentMonth } from "@/lib/dates";
import { merchantKey, normalize } from "@/lib/text";
import { getSettings, getSnapshot } from "@/lib/data";
import { buildReport, CLAUDE_PROMPT } from "@/lib/engine/report";
import { askOllama, quickAnswer } from "@/lib/assistant";
import { createHash } from "node:crypto";

const refresh = () => revalidatePath("/", "layout");
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const int = (f: FormData, k: string, d = 0) => {
  const n = parseInt(str(f, k), 10);
  return Number.isFinite(n) ? n : d;
};
const cents = (f: FormData, k: string) => parseMoney(str(f, k));

// ---------------- importação ----------------
export async function previewImportAction(text: string, fileName: string, target: string, invoiceMonth: string | null) {
  await requireAuth();
  try {
    return { ok: true as const, preview: previewImport(text, fileName, target, invoiceMonth || null) };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function commitImportAction(
  text: string,
  fileName: string,
  target: string,
  invoiceMonth: string | null,
  overrides: Record<string, number | null>,
  skip: string[],
  personOverrides: Record<string, number | null> = {},
) {
  await requireAuth();
  try {
    const r = commitImport(text, fileName, target, invoiceMonth || null, overrides, skip, personOverrides);
    // categorias escolhidas manualmente na prévia viram regras aprendidas
    const preview = previewImport(text, fileName, target, invoiceMonth || null);
    for (const [hash, catId] of Object.entries(overrides)) {
      const row = preview.rows.find((x) => x.hash === hash);
      if (row && catId) learnRule(row.merchant, catId);
    }
    refresh();
    return { ok: true as const, ...r };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function deleteBatchAction(id: number) {
  await requireAuth();
  run("DELETE FROM import_batch WHERE id = ?", id);
  refresh();
}

// ---------------- lançamentos ----------------
function learnRule(merchant: string, categoryId: number) {
  const pattern = normalize(merchant).trim();
  if (pattern.length < 3) return;
  run(
    "INSERT INTO category_rule (pattern, categoryId, source) VALUES (?, ?, 'APRENDIDA') ON CONFLICT(pattern) DO UPDATE SET categoryId = excluded.categoryId, source = 'APRENDIDA'",
    pattern,
    categoryId,
  );
}

/** Muda a categoria; com `learn`, cria regra e aplica a todos os lançamentos do mesmo estabelecimento. */
export async function setCategoryAction(txId: number, categoryId: number | null, learn: boolean) {
  await requireAuth();
  const t = get<TxRow>("SELECT * FROM tx WHERE id = ?", txId);
  if (!t) return { updated: 0 };
  let updated = 0;
  transaction(() => {
    if (learn && categoryId) {
      learnRule(t.merchant, categoryId);
      updated = run("UPDATE tx SET categoryId = ? WHERE merchant = ?", categoryId, t.merchant).changes;
    } else {
      updated = run("UPDATE tx SET categoryId = ? WHERE id = ? OR (installmentGroup IS NOT NULL AND installmentGroup = ?)", categoryId, txId, t.installmentGroup).changes;
    }
    const kind = categoryId ? get<{ kind: string }>("SELECT kind FROM category WHERE id = ?", categoryId)?.kind : null;
    if (kind === "TRANSFERENCIA") run("UPDATE tx SET ignored = 1 WHERE id = ?", txId);
  });
  refresh();
  return { updated };
}

export async function toggleIgnoredAction(txId: number) {
  await requireAuth();
  run("UPDATE tx SET ignored = 1 - ignored WHERE id = ?", txId);
  refresh();
}

export async function deleteTxAction(txId: number) {
  await requireAuth();
  run("DELETE FROM tx WHERE id = ?", txId);
  refresh();
}

export async function addManualTxAction(f: FormData) {
  await requireAuth();
  const date = parseDate(str(f, "date"));
  const value = cents(f, "amount");
  const description = str(f, "description");
  if (!date || !value || !description) return;
  const signed = str(f, "type") === "RECEITA" ? Math.abs(value) : -Math.abs(value);
  const target = str(f, "target");
  const [type, id] = target.split(":");
  const categoryId = int(f, "categoryId") || null;
  run(
    "INSERT INTO tx (date, competencia, description, merchant, amountCents, categoryId, accountId, cardId, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    date.toISOString(),
    ym(date),
    description,
    merchantKey(description),
    signed,
    categoryId,
    type === "account" ? Number(id) : null,
    type === "card" ? Number(id) : null,
    "manual|" + createHash("sha1").update(`${Date.now()}|${Math.random()}`).digest("hex").slice(0, 20),
  );
  refresh();
}

// ---------------- contas e cartões ----------------
export async function saveAccountAction(f: FormData) {
  await requireAuth();
  const id = int(f, "id");
  const name = str(f, "name");
  if (!name) return;
  if (id) run("UPDATE account SET name = ?, type = ? WHERE id = ?", name, str(f, "type") || "CORRENTE", id);
  else run("INSERT INTO account (name, type) VALUES (?, ?)", name, str(f, "type") || "CORRENTE");
  refresh();
}

export async function deleteAccountAction(id: number) {
  await requireAuth();
  run("DELETE FROM account WHERE id = ?", id);
  refresh();
}

export async function saveCardAction(f: FormData) {
  await requireAuth();
  const id = int(f, "id");
  const name = str(f, "name");
  if (!name) return;
  const vals = [name, cents(f, "limit") ?? 0, Math.min(31, Math.max(1, int(f, "closingDay", 1))), Math.min(31, Math.max(1, int(f, "dueDay", 10))), str(f, "color") || "#7c3aed"] as const;
  if (id) run("UPDATE card SET name = ?, limitCents = ?, closingDay = ?, dueDay = ?, color = ? WHERE id = ?", ...vals, id);
  else run("INSERT INTO card (name, limitCents, closingDay, dueDay, color) VALUES (?, ?, ?, ?, ?)", ...vals);
  refresh();
}

export async function deleteCardAction(id: number) {
  await requireAuth();
  run("DELETE FROM card WHERE id = ?", id);
  refresh();
}

// ---------------- orçamento ----------------
export async function setLimitAction(f: FormData) {
  await requireAuth();
  const v = cents(f, "limit");
  run("UPDATE category SET monthlyLimitCents = ? WHERE id = ?", v && v > 0 ? Math.abs(v) : null, int(f, "categoryId"));
  refresh();
}

export async function applySuggestedLimitsAction(month: string) {
  await requireAuth();
  const s = getSnapshot(month);
  transaction(() => {
    for (const b of s.budgets) {
      if (b.categoryId && b.suggestedLimitCents > 0) run("UPDATE category SET monthlyLimitCents = ? WHERE id = ?", b.suggestedLimitCents, b.categoryId);
    }
  });
  refresh();
}

export async function saveCategoryAction(f: FormData) {
  await requireAuth();
  const name = str(f, "name");
  if (!name) return;
  const id = int(f, "id");
  if (id) run("UPDATE category SET name = ?, kind = ?, color = ? WHERE id = ?", name, str(f, "kind"), str(f, "color") || "#64748b", id);
  else run("INSERT OR IGNORE INTO category (name, kind, color) VALUES (?, ?, ?)", name, str(f, "kind") || "ESTILO_VIDA", str(f, "color") || "#64748b");
  refresh();
}

export async function addRuleAction(f: FormData) {
  await requireAuth();
  const pattern = normalize(str(f, "pattern"));
  const categoryId = int(f, "categoryId");
  if (pattern.length < 2 || !categoryId) return;
  run("INSERT INTO category_rule (pattern, categoryId, source) VALUES (?, ?, 'APRENDIDA') ON CONFLICT(pattern) DO UPDATE SET categoryId = excluded.categoryId", pattern, categoryId);
  if (str(f, "applyAll") === "on") {
    const rows = all<{ id: number; description: string }>("SELECT id, description FROM tx");
    for (const r of rows) if (normalize(r.description).includes(pattern)) run("UPDATE tx SET categoryId = ? WHERE id = ?", categoryId, r.id);
  }
  refresh();
}

export async function deleteRuleAction(id: number) {
  await requireAuth();
  run("DELETE FROM category_rule WHERE id = ?", id);
  refresh();
}

export async function saveRecurringAction(f: FormData) {
  await requireAuth();
  const description = str(f, "description");
  const value = cents(f, "amount");
  if (!description || !value) return;
  const signed = str(f, "type") === "RECEITA" ? Math.abs(value) : -Math.abs(value);
  const pattern = normalize(str(f, "matchPattern") || description);
  const id = int(f, "id");
  const vals = [description, pattern, signed, Math.min(31, Math.max(1, int(f, "dayOfMonth", 5))), int(f, "categoryId") || null] as const;
  if (id) run("UPDATE recurring SET description = ?, matchPattern = ?, amountCents = ?, dayOfMonth = ?, categoryId = ? WHERE id = ?", ...vals, id);
  else run("INSERT INTO recurring (description, matchPattern, amountCents, dayOfMonth, categoryId) VALUES (?, ?, ?, ?, ?)", ...vals);
  refresh();
}

export async function toggleRecurringAction(id: number) {
  await requireAuth();
  run("UPDATE recurring SET active = 1 - active WHERE id = ?", id);
  refresh();
}

export async function deleteRecurringAction(id: number) {
  await requireAuth();
  run("DELETE FROM recurring WHERE id = ?", id);
  refresh();
}

export async function saveSettingsAction(f: FormData) {
  await requireAuth();
  const income = cents(f, "expectedIncome");
  run(
    "UPDATE settings SET savingsRatePct = ?, expectedIncomeCents = ?, ollamaUrl = ?, ollamaModel = ? WHERE id = 1",
    Math.min(90, Math.max(0, int(f, "savingsRatePct", 20))),
    income && income > 0 ? income : null,
    str(f, "ollamaUrl") || getSettings().ollamaUrl,
    str(f, "ollamaModel") || getSettings().ollamaModel,
  );
  refresh();
}

// ---------------- metas ----------------
export async function saveGoalAction(f: FormData) {
  await requireAuth();
  const name = str(f, "name");
  const target = cents(f, "target");
  if (!name || !target) return;
  const deadline = str(f, "deadline") ? parseDate(str(f, "deadline"))?.toISOString() ?? null : null;
  const id = int(f, "id");
  const vals = [name, Math.abs(target), Math.abs(cents(f, "saved") ?? 0), deadline, int(f, "priority", 2)] as const;
  if (id) run("UPDATE goal SET name = ?, targetCents = ?, savedCents = ?, deadline = ?, priority = ? WHERE id = ?", ...vals, id);
  else run("INSERT INTO goal (name, targetCents, savedCents, deadline, priority) VALUES (?, ?, ?, ?, ?)", ...vals);
  refresh();
}

export async function depositGoalAction(f: FormData) {
  await requireAuth();
  const v = cents(f, "amount");
  if (!v) return;
  run("UPDATE goal SET savedCents = MAX(0, savedCents + ?) WHERE id = ?", v, int(f, "id"));
  refresh();
}

export async function deleteGoalAction(id: number) {
  await requireAuth();
  run("DELETE FROM goal WHERE id = ?", id);
  refresh();
}

// ---------------- assistente ----------------
export async function getReportAction(month?: string) {
  await requireAuth();
  const report = buildReport(getSnapshot(month || currentMonth()));
  return { report, prompt: `${CLAUDE_PROMPT}\n\n${report}` };
}

export async function askAssistantAction(question: string, useAi: boolean) {
  await requireAuth();
  const snap = getSnapshot();
  const quick = quickAnswer(question, snap);
  if (quick && !useAi) return { source: "regras" as const, answer: quick };
  const s = getSettings();
  try {
    const answer = await askOllama(s.ollamaUrl, s.ollamaModel, question, buildReport(snap));
    return { source: "ollama" as const, answer };
  } catch (e) {
    if (quick) return { source: "regras" as const, answer: quick };
    return {
      source: "erro" as const,
      answer: `Não consegui falar com o Ollama em ${s.ollamaUrl} (${(e as Error).message}).\n\nPara ativar a IA local gratuita: instale o Ollama (ollama.com), rode \`ollama pull ${s.ollamaModel}\` e tente de novo. Enquanto isso, pergunte "quanto posso gastar", "onde cortar", "assinaturas", "parcelas" ou "metas" — essas eu respondo sem IA. Ou use o botão "Copiar relatório para o Claude".`,
    };
  }
}

// ---------------- terceiros (cartão emprestado) ----------------
export async function savePersonAction(f: FormData) {
  await requireAuth();
  const name = str(f, "name");
  if (!name) return;
  const phone = str(f, "phone").replace(/\D/g, "") || null;
  const id = int(f, "id");
  if (id) run("UPDATE person SET name = ?, phone = ?, notes = ? WHERE id = ?", name, phone, str(f, "notes") || null, id);
  else run("INSERT OR IGNORE INTO person (name, phone, notes) VALUES (?, ?, ?)", name, phone, str(f, "notes") || null);
  refresh();
}

export async function deletePersonAction(id: number) {
  await requireAuth();
  // os lançamentos voltam a ser seus (personId = NULL via ON DELETE SET NULL)
  run("UPDATE tx SET ignored = 0 WHERE id IN (SELECT txId FROM person_payment WHERE personId = ? AND txId IS NOT NULL)", id);
  run("DELETE FROM person WHERE id = ?", id);
  refresh();
}

/** Marca de quem é a compra. Em compra parcelada, vale para todas as parcelas (inclusive as futuras). */
function assignPerson(txId: number, personId: number | null): number {
  const t = get<TxRow>("SELECT * FROM tx WHERE id = ?", txId);
  if (!t) return 0;
  if (t.installmentGroup) return run("UPDATE tx SET personId = ? WHERE installmentGroup = ?", personId, t.installmentGroup).changes;
  return run("UPDATE tx SET personId = ? WHERE id = ?", personId, txId).changes;
}

export async function setPersonAction(txId: number, personId: number | null) {
  await requireAuth();
  const updated = assignPerson(txId, personId);
  refresh();
  return { updated };
}

export async function assignPersonBulkAction(f: FormData) {
  await requireAuth();
  const ids = f.getAll("txIds").map((x) => Number(x)).filter(Boolean);
  let personId: number | null = int(f, "personId") || null;
  const newName = str(f, "newPerson");
  if (newName) {
    run("INSERT OR IGNORE INTO person (name) VALUES (?)", newName);
    personId = get<{ id: number }>("SELECT id FROM person WHERE name = ?", newName)!.id;
  }
  transaction(() => ids.forEach((id) => assignPerson(id, personId)));
  refresh();
}

export async function addPaymentAction(f: FormData) {
  await requireAuth();
  const personId = int(f, "personId");
  if (!personId) return;
  const txId = int(f, "txId") || null;
  let amount = cents(f, "amount");
  let date = parseDate(str(f, "date"))?.toISOString() ?? new Date().toISOString();
  if (txId) {
    const t = get<TxRow>("SELECT * FROM tx WHERE id = ?", txId);
    if (t) {
      amount = amount || t.amountCents;
      date = t.date;
      // o Pix que a pessoa te mandou não é renda sua: sai dos totais
      run("UPDATE tx SET ignored = 1 WHERE id = ?", txId);
    }
  }
  if (!amount) return;
  run("INSERT INTO person_payment (personId, amountCents, date, note, txId) VALUES (?, ?, ?, ?, ?)", personId, Math.abs(amount), date, str(f, "note") || null, txId);
  refresh();
}

export async function deletePaymentAction(id: number) {
  await requireAuth();
  const p = get<{ txId: number | null }>("SELECT txId FROM person_payment WHERE id = ?", id);
  if (p?.txId) run("UPDATE tx SET ignored = 0 WHERE id = ?", p.txId);
  run("DELETE FROM person_payment WHERE id = ?", id);
  refresh();
}
