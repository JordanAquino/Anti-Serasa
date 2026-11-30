/**
 * Banco SQLite usando o módulo nativo do Node (node:sqlite) — sem dependências nativas para instalar.
 * O banco fica só na memória e é gravado cifrado no cofre (ver vault.ts, VAULT_PATH).
 * DATABASE_PATH=":memory:" usa um banco temporário sem cofre (testes).
 *
 * Convenções:
 *  - valores monetários SEMPRE em centavos (INTEGER); negativo = saída, positivo = entrada
 *  - datas em TEXT ISO (ao meio-dia UTC); competência em TEXT "YYYY-MM"
 *  - booleanos em INTEGER 0/1
 */
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { DEFAULT_CATEGORIES } from "./defaults";
import { vaultDb } from "./vault";

const MIGRATIONS: string[] = [
  `
  CREATE TABLE account (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'CORRENTE',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE card (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    limitCents INTEGER NOT NULL DEFAULT 0,
    closingDay INTEGER NOT NULL DEFAULT 1,
    dueDay INTEGER NOT NULL DEFAULT 10,
    color TEXT NOT NULL DEFAULT '#7c3aed',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- kind: ESSENCIAL | ESTILO_VIDA | INVESTIMENTO | RECEITA | TRANSFERENCIA (fora dos totais)
  CREATE TABLE category (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL DEFAULT 'ESTILO_VIDA',
    color TEXT NOT NULL DEFAULT '#64748b',
    monthlyLimitCents INTEGER
  );
  -- se a descrição normalizada contém "pattern", aplica a categoria; APRENDIDA = criada ao recategorizar
  CREATE TABLE category_rule (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pattern TEXT NOT NULL UNIQUE,
    categoryId INTEGER NOT NULL REFERENCES category(id) ON DELETE CASCADE,
    source TEXT NOT NULL DEFAULT 'PADRAO'
  );
  CREATE TABLE import_batch (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fileName TEXT NOT NULL,
    format TEXT NOT NULL,
    target TEXT NOT NULL,
    rowCount INTEGER NOT NULL,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE tx (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    competencia TEXT NOT NULL,          -- cartão: mês de vencimento da fatura
    description TEXT NOT NULL,
    merchant TEXT NOT NULL,             -- descrição normalizada (regras/recorrência)
    amountCents INTEGER NOT NULL,
    categoryId INTEGER REFERENCES category(id) ON DELETE SET NULL,
    accountId INTEGER REFERENCES account(id) ON DELETE CASCADE,
    cardId INTEGER REFERENCES card(id) ON DELETE CASCADE,
    installmentGroup TEXT,
    installmentNumber INTEGER,
    installmentTotal INTEGER,
    projected INTEGER NOT NULL DEFAULT 0, -- parcela futura ainda não cobrada
    ignored INTEGER NOT NULL DEFAULT 0,   -- pagamento de fatura, transferência...
    notes TEXT,
    hash TEXT NOT NULL UNIQUE,
    importBatchId INTEGER REFERENCES import_batch(id) ON DELETE CASCADE,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX tx_competencia ON tx(competencia);
  CREATE INDEX tx_group ON tx(installmentGroup);
  CREATE TABLE recurring (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    description TEXT NOT NULL,
    matchPattern TEXT NOT NULL,
    amountCents INTEGER NOT NULL,       -- negativo = despesa fixa, positivo = receita fixa
    dayOfMonth INTEGER NOT NULL DEFAULT 5,
    active INTEGER NOT NULL DEFAULT 1,
    categoryId INTEGER REFERENCES category(id) ON DELETE SET NULL
  );
  CREATE TABLE goal (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    targetCents INTEGER NOT NULL,
    savedCents INTEGER NOT NULL DEFAULT 0,
    deadline TEXT,
    priority INTEGER NOT NULL DEFAULT 2
  );
  CREATE TABLE settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    savingsRatePct INTEGER NOT NULL DEFAULT 20,
    expectedIncomeCents INTEGER,
    ollamaUrl TEXT NOT NULL DEFAULT 'http://localhost:11434',
    ollamaModel TEXT NOT NULL DEFAULT 'qwen2.5:7b'
  );
  INSERT INTO settings (id) VALUES (1);
  `,
  // v2: compras de terceiros no seu cartão/conta (quem te deve)
  `
  CREATE TABLE person (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    phone TEXT,                         -- opcional, para o link de cobrança no WhatsApp
    notes TEXT,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- lançamento com personId = gasto de outra pessoa: fica na fatura, mas sai dos SEUS totais
  ALTER TABLE tx ADD COLUMN personId INTEGER REFERENCES person(id) ON DELETE SET NULL;
  CREATE INDEX tx_person ON tx(personId);
  CREATE TABLE person_payment (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    personId INTEGER NOT NULL REFERENCES person(id) ON DELETE CASCADE,
    amountCents INTEGER NOT NULL,       -- valor recebido (positivo)
    date TEXT NOT NULL,
    note TEXT,
    txId INTEGER REFERENCES tx(id) ON DELETE SET NULL -- Pix/transferência do extrato vinculada (fica fora dos totais)
  );
  `,
];

function migrate(db: DatabaseSync) {
  const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = user_version; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
}

function seedDefaults(db: DatabaseSync) {
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM category").get() as { n: number };
  if (n > 0) return;
  const insCat = db.prepare("INSERT INTO category (name, kind, color) VALUES (?, ?, ?)");
  const insRule = db.prepare("INSERT OR IGNORE INTO category_rule (pattern, categoryId, source) VALUES (?, ?, 'PADRAO')");
  db.exec("BEGIN");
  for (const c of DEFAULT_CATEGORIES) {
    const { lastInsertRowid } = insCat.run(c.name, c.kind, c.color);
    for (const p of c.patterns) insRule.run(p, Number(lastInsertRowid));
  }
  db.exec("COMMIT");
}

const g = globalThis as unknown as { __financasDb?: DatabaseSync };

/** Ativa chaves estrangeiras, aplica migrações e categorias padrão. */
export function setupDb(db: DatabaseSync) {
  db.exec("PRAGMA foreign_keys = ON;");
  migrate(db);
  seedDefaults(db);
}

export function getDb(): DatabaseSync {
  if (process.env.DATABASE_PATH !== ":memory:") return vaultDb();
  if (g.__financasDb) return g.__financasDb;
  const db = new DatabaseSync(":memory:");
  setupDb(db);
  g.__financasDb = db;
  return db;
}

type P = SQLInputValue;

// node:sqlite devolve objetos sem protótipo; convertemos para objetos comuns
// (necessário para passar dados a Client Components do React)
export function all<T>(sql: string, ...params: P[]): T[] {
  return getDb().prepare(sql).all(...params).map((r) => ({ ...r })) as T[];
}

export function get<T>(sql: string, ...params: P[]): T | undefined {
  const r = getDb().prepare(sql).get(...params);
  return r ? ({ ...r } as T) : undefined;
}

export function run(sql: string, ...params: P[]) {
  const r = getDb().prepare(sql).run(...params);
  return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
}

/** Executa várias operações de forma atômica. */
export function transaction<T>(fn: () => T): T {
  const db = getDb();
  db.exec("BEGIN");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Fecha e esquece a conexão (usado em testes/scripts). */
export function closeDb() {
  g.__financasDb?.close();
  g.__financasDb = undefined;
}

// ---------- tipos das linhas ----------
export type AccountRow = { id: number; name: string; type: string };
export type CardRow = { id: number; name: string; limitCents: number; closingDay: number; dueDay: number; color: string };
export type CategoryRow = { id: number; name: string; kind: string; color: string; monthlyLimitCents: number | null };
export type TxRow = {
  id: number;
  date: string;
  competencia: string;
  description: string;
  merchant: string;
  amountCents: number;
  categoryId: number | null;
  accountId: number | null;
  cardId: number | null;
  installmentGroup: string | null;
  installmentNumber: number | null;
  installmentTotal: number | null;
  projected: number;
  ignored: number;
  notes: string | null;
  hash: string;
  importBatchId: number | null;
  personId: number | null;
};
export type PersonRow = { id: number; name: string; phone: string | null; notes: string | null };
export type PaymentRow = { id: number; personId: number; amountCents: number; date: string; note: string | null; txId: number | null };
export type RecurringRow = { id: number; description: string; matchPattern: string; amountCents: number; dayOfMonth: number; active: number; categoryId: number | null };
export type GoalRow = { id: number; name: string; targetCents: number; savedCents: number; deadline: string | null; priority: number };
export type SettingsRow = { id: 1; savingsRatePct: number; expectedIncomeCents: number | null; ollamaUrl: string; ollamaModel: string };
export type BatchRow = { id: number; fileName: string; format: string; target: string; rowCount: number; createdAt: string };
