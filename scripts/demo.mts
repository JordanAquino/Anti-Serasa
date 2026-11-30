/**
 * Popula o cofre com ~4 meses de dados fictícios para você explorar o sistema.
 * Uso: npm run demo   (pede a senha; se o cofre não existir, cria um novo com ela)
 * Só roda com o app FECHADO e o cofre vazio.
 */
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { all, get, run } from "../src/lib/db";
import { addMonths, currentMonth } from "../src/lib/dates";
import { commitImport } from "../src/lib/import/service";
import { createVault, lockVault, unlockVault, vaultPath, VaultError } from "../src/lib/vault";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* sem .env.local: usa o caminho padrão */
}

function askHidden(question: string): Promise<string> {
  return new Promise((ok) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      ok(answer);
    });
    out._writeToOutput = (s: string) => process.stdout.write(s.startsWith(question) ? question : "");
  });
}

try {
  const pw = await askHidden(`Senha do cofre (${vaultPath()}): `);
  if (existsSync(vaultPath())) await unlockVault(pw);
  else await createVault(pw, await askHidden("Confirme a senha: "));
} catch (e) {
  console.error(e instanceof VaultError ? e.message : e);
  process.exit(1);
}

if (get<{ n: number }>("SELECT COUNT(*) AS n FROM tx")!.n > 0) {
  console.error("O cofre já tem lançamentos. A demonstração só roda num cofre vazio.");
  lockVault();
  process.exit(1);
}

let seed = 42;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const between = (a: number, b: number) => a + rnd() * (b - a);
const money = (v: number) => v.toFixed(2);
const pad = (n: number) => String(n).padStart(2, "0");

const accountId = run("INSERT INTO account (name, type) VALUES ('Conta Nubank', 'CORRENTE')").id;
const nubank = run("INSERT INTO card (name, limitCents, closingDay, dueDay, color) VALUES ('Nubank', 800000, 3, 10, '#8a05be')").id;
const inter = run("INSERT INTO card (name, limitCents, closingDay, dueDay, color) VALUES ('Inter', 400000, 25, 5, '#ff7a00')").id;

const now = currentMonth();
const months = [-3, -2, -1, 0].map((i) => addMonths(now, i));

// ---------- extratos da conta (OFX) ----------
for (const m of months) {
  const [y, mo] = m.split("-").map(Number);
  const items: [number, number, string][] = [
    [5, 650000, "PAGAMENTO DE SALARIO - STANZA"],
    [10, -140000, "PIX ENVIADO - IMOBILIARIA ALUGUEL"],
    [12, -Math.round(between(15000, 21000)), "ENERGISA SE"],
    [12, -Math.round(between(8000, 11000)), "DESO AGUA"],
    [15, -9990, "CLARO INTERNET FIBRA"],
    [7, -11990, "SMARTFIT ACADEMIA"],
    [10, -Math.round(between(150000, 260000)), "PAGAMENTO DE FATURA NUBANK"],
  ];
  for (let i = 0; i < 4; i++) items.push([3 + i * 7, -Math.round(between(9000, 32000)), "COMPRA NO DEBITO - GBARBOSA SUPERMERCADO"]);
  if (rnd() > 0.5) items.push([20, Math.round(between(5000, 30000)), "PIX RECEBIDO - REEMBOLSO"]);
  const stmt = items
    .map(([d, v, desc], i) => `<STMTTRN><TRNTYPE>${v < 0 ? "DEBIT" : "CREDIT"}<DTPOSTED>${y}${pad(mo)}${pad(d)}<TRNAMT>${(v / 100).toFixed(2)}<FITID>${m}-${i}<MEMO>${desc}</STMTTRN>`)
    .join("\n");
  const ofx = `OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>\n${stmt}\n</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  commitImport(ofx, `extrato-${m}.ofx`, `account:${accountId}`, null);
}

// ---------- faturas Nubank (CSV no formato do app: date,title,amount) ----------
const kabumStart = addMonths(now, -4); // compra parcelada em 10x antes do período
const magaluStart = addMonths(now, -1); // compra parcelada em 6x no mês passado
for (const inv of [...months, addMonths(now, 1)]) {
  const purchaseMonth = addMonths(inv, -1);
  const [y, mo] = purchaseMonth.split("-").map(Number);
  const isFuture = inv > now; // fatura aberta (próximo vencimento)
  const lines = ["date,title,amount"];
  const add = (day: number, title: string, v: number) => lines.push(`${y}-${pad(mo)}-${pad(Math.min(28, Math.max(3, day)))},${title},${money(v)}`);
  const deliveries = inv === now ? 14 : Math.round(between(6, 9));
  for (let i = 0; i < (isFuture ? 5 : deliveries); i++) add(3 + Math.floor(rnd() * 25), "Ifood *Ifood", between(32, 78));
  for (let i = 0; i < (isFuture ? 3 : 7); i++) add(3 + Math.floor(rnd() * 25), "Uber *Trip", between(12, 34));
  add(6, "Netflix.com", 55.9);
  add(8, "Spotify", 21.9);
  add(9, "Youtubepremium", 24.9);
  add(11, "Openai *Chatgpt Subscr", 104.5);
  add(11, "IOF de \"Openai *Chatgpt Subscr\"", 3.66);
  add(14, "Shell Box Posto", between(180, 240));
  add(24, "Shell Box Posto", between(150, 220));
  add(16, "Drogasil", between(25, 90));
  if (!isFuture) add(19, "Restaurante Cariri", between(90, 180));
  if (rnd() > 0.4) add(21, "Amazon Marketplace", between(60, 220));
  if (rnd() > 0.5) add(22, "Steam Purchase", between(20, 80));
  const kn = Math.round((Number(inv.slice(0, 4)) * 12 + Number(inv.slice(5))) - (Number(kabumStart.slice(0, 4)) * 12 + Number(kabumStart.slice(5)))) + 1;
  if (kn >= 1 && kn <= 10) add(18, `Kabum - Parcela ${kn}/10`, 389.9);
  const mn = Math.round((Number(inv.slice(0, 4)) * 12 + Number(inv.slice(5))) - (Number(magaluStart.slice(0, 4)) * 12 + Number(magaluStart.slice(5)))) + 1;
  if (mn >= 1 && mn <= 6) add(15, `Magazine Luiza - Parcela ${mn}/6`, 249);
  add(10, "Pagamento recebido", -between(1500, 2600));
  commitImport(lines.join("\n"), `Nubank_${inv}.csv`, `card:${nubank}`, inv);
}

// ---------- cartão Inter: só uma compra parcelada e assinaturas ----------
for (const inv of months.slice(1)) {
  const [y, mo] = addMonths(inv, -1).split("-").map(Number);
  const n = months.indexOf(inv);
  const csv = [
    "Data;Descrição;Valor",
    `15/${pad(mo)}/${y};CENTAURO PARC ${pad(n)}/05;R$ 179,80`,
    `20/${pad(mo)}/${y};DISNEY PLUS;R$ 43,90`,
  ].join("\n");
  commitImport(csv, `fatura-inter-${inv}.csv`, `card:${inter}`, inv);
}

// ---------- fixos, limites e metas ----------
const cat = (name: string) => get<{ id: number }>("SELECT id FROM category WHERE name = ?", name)!.id;
const recs: [string, string, number, number, string][] = [
  ["Salário", "salario", 650000, 5, "Salário"],
  ["Aluguel", "aluguel", -140000, 10, "Moradia"],
  ["Internet Claro", "claro internet", -9990, 15, "Contas de casa"],
  ["Academia", "smartfit", -11990, 7, "Academia e esportes"],
  ["Netflix", "netflix", -5590, 6, "Assinaturas"],
  ["Spotify", "spotify", -2190, 8, "Assinaturas"],
];
for (const [d, p, v, day, c] of recs) run("INSERT INTO recurring (description, matchPattern, amountCents, dayOfMonth, categoryId) VALUES (?, ?, ?, ?, ?)", d, p, v, day, cat(c));

const limits: [string, number][] = [["Delivery", 45000], ["Transporte por app", 20000], ["Restaurantes", 25000], ["Mercado", 90000], ["Assinaturas", 25000], ["Compras online", 30000]];
for (const [c, v] of limits) run("UPDATE category SET monthlyLimitCents = ? WHERE id = ?", v, cat(c));

const y1 = Number(now.slice(0, 4)) + 1;
run("INSERT INTO goal (name, targetCents, savedCents, deadline, priority) VALUES (?, ?, ?, ?, ?)", "Reserva de emergência (6 meses)", 2400000, 350000, `${y1}-12-31T12:00:00.000Z`, 1);
run("INSERT INTO goal (name, targetCents, savedCents, deadline, priority) VALUES (?, ?, ?, ?, ?)", "Viagem de férias", 600000, 50000, `${y1}-07-31T12:00:00.000Z`, 2);
run("INSERT INTO goal (name, targetCents, savedCents, deadline, priority) VALUES (?, ?, ?, ?, ?)", "Trocar o notebook", 800000, 0, null, 3);

// ---------- cartão emprestado: compras de um amigo no Nubank ----------
const lucas = run("INSERT INTO person (name, phone, notes) VALUES ('Lucas', '79999990000', 'combinou pagar até o dia 15')").id;
const friendInv = addMonths(now, -1);
const [fy, fm] = addMonths(friendInv, -1).split("-").map(Number);
commitImport(
  `date,title,amount\n${fy}-${pad(fm)}-12,Mercado Livre - Parcela 1/4,180.00\n${fy}-${pad(fm)}-13,Burger King,42.90\n`,
  `Nubank_${friendInv}_lucas.csv`,
  `card:${nubank}`,
  friendInv,
);
run("UPDATE tx SET personId = ? WHERE merchant IN ('mercado livre', 'burger king') AND cardId = ?", lucas, nubank);
run("INSERT INTO person_payment (personId, amountCents, date, note) VALUES (?, 10000, ?, 'Pix parcial')", lucas, `${now}-05T12:00:00.000Z`);

const n = all("SELECT id FROM tx").length;
console.log(`✔ Demonstração criada: ${n} lançamentos, 1 conta, 2 cartões, ${recs.length} fixos e 3 metas.`);
lockVault(); // grava cifrado e libera a trava
