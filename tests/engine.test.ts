import { beforeEach, describe, expect, it } from "vitest";
import { all, closeDb, run } from "@/lib/db";
import { commitImport, previewImport } from "@/lib/import/service";
import { spendingPower } from "@/lib/engine/spending";
import { detectSubscriptions, cutSuggestions } from "@/lib/engine/insights";
import { categoryBudgets } from "@/lib/engine/budget";
import { goalPlans, projection } from "@/lib/engine/projection";
import type { ETx } from "@/lib/engine/types";

const tx = (p: Partial<ETx>): ETx => ({
  date: "2026-11-01T12:00:00.000Z", competencia: "2026-11", description: "x", merchant: "x", amountCents: -1000,
  categoryId: 1, categoryName: "Delivery", categoryKind: "ESTILO_VIDA", projected: false, ignored: false,
  installmentNumber: null, installmentTotal: null, cardId: null, ...p,
});

describe("quanto posso gastar", () => {
  it("desconta gasto, parcelas, fixos pendentes e poupança", () => {
    const txs = [
      tx({ amountCents: 500000, categoryKind: "RECEITA", categoryName: "Salário" }),
      tx({ amountCents: -100000 }),
      tx({ amountCents: -30000, projected: true, installmentTotal: 5, installmentNumber: 3 }),
      tx({ amountCents: -150000, ignored: true, description: "pagamento de fatura" }),
      tx({ amountCents: -150000, description: "ALUGUEL NOV" }),
    ];
    const recs = [
      { id: 1, description: "Aluguel", matchPattern: "aluguel", amountCents: -150000, active: true, categoryId: null, dayOfMonth: 5 },
      { id: 2, description: "Internet", matchPattern: "vivo fibra", amountCents: -10000, active: true, categoryId: null, dayOfMonth: 20 },
    ];
    const p = spendingPower(txs, recs, { savingsRatePct: 20, expectedIncomeCents: null }, "2026-11", "2026-11-21");
    expect(p.incomeCents).toBe(500000);
    expect(p.spentCents).toBe(250000); // 1000 + aluguel 1500 (pagamento de fatura ignorado)
    expect(p.installmentsCents).toBe(30000);
    expect(p.pendingFixedCents).toBe(10000); // só a internet (aluguel já saiu)
    expect(p.savingsTargetCents).toBe(100000);
    expect(p.freeCents).toBe(500000 - 250000 - 30000 - 10000 - 100000);
    expect(p.daysLeft).toBe(10);
    expect(p.dailyCents).toBe(11000);
  });
});

describe("insights", () => {
  it("detecta assinatura e não confunde delivery frequente", () => {
    const txs: ETx[] = [];
    for (const m of ["2026-09", "2026-10", "2026-11"]) {
      txs.push(tx({ competencia: m, merchant: "netflix.com", amountCents: -5590, categoryName: "Assinaturas" }));
      for (let i = 0; i < 8; i++) txs.push(tx({ competencia: m, merchant: "ifood", amountCents: -4000 - i * 500 }));
    }
    const subs = detectSubscriptions(txs, "2026-11", []);
    expect(subs.map((s) => s.merchant)).toEqual(["netflix.com"]);
    const budgets = categoryBudgets(txs, [{ id: 1, name: "Delivery", kind: "ESTILO_VIDA", color: "#000", monthlyLimitCents: 20000 }], "2026-11", 500000, "2026-11-30");
    const sug = cutSuggestions(txs, "2026-11", 500000, budgets, subs);
    expect(sug.some((s) => s.id === "limite-1")).toBe(true);
    expect(sug.some((s) => s.id === "assinaturas")).toBe(true);
    expect(sug.some((s) => s.id.startsWith("pequenas-"))).toBe(true);
  });
  it("metas: valor mensal e viabilidade por prioridade", () => {
    const g = goalPlans(
      [
        { id: 1, name: "Reserva", targetCents: 1200000, savedCents: 0, deadline: "2027-11-30", priority: 1 },
        { id: 2, name: "Viagem", targetCents: 600000, savedCents: 0, deadline: "2027-05-30", priority: 2 },
      ],
      120000,
      "2026-11",
    );
    expect(g[0].monthlyNeededCents).toBe(100000);
    expect(g[0].feasible).toBe(true);
    expect(g[1].monthlyNeededCents).toBe(100000);
    expect(g[1].feasible).toBe(false);
  });
});

describe("importação ponta a ponta (SQLite em memória)", () => {
  beforeEach(() => {
    closeDb();
    run("INSERT INTO card (name, limitCents, closingDay, dueDay) VALUES ('Nubank', 500000, 3, 10)");
  });
  it("grava, projeta parcelas, substitui a projeção e não duplica", () => {
    const nov = "date,title,amount\n2026-10-20,Ifood,45.90\n2026-10-21,Kabum - Parcela 1/3,300.00\n2026-10-25,Pagamento recebido,-1500.00\n";
    const r1 = commitImport(nov, "Nubank_2026-11.csv", "card:1", "2026-11");
    expect(r1).toMatchObject({ imported: 3, projectedCreated: 2 });
    const cats = all<{ description: string; name: string | null }>("SELECT t.description, c.name FROM tx t LEFT JOIN category c ON c.id = t.categoryId WHERE projected = 0 ORDER BY t.id");
    expect(cats.map((c) => c.name)).toEqual(["Delivery", "Compras online", "Transferências e fatura"]);

    // reimportar o mesmo arquivo não duplica nada
    expect(previewImport(nov, "Nubank_2026-11.csv", "card:1", "2026-11").rows.every((r) => r.duplicate)).toBe(true);
    expect(commitImport(nov, "x.csv", "card:1", "2026-11").imported).toBe(0);

    // fatura seguinte traz a parcela 2/3 real → a projetada é substituída
    commitImport("date,title,amount\n2026-11-21,Kabum - Parcela 2/3,300.00\n", "dez.csv", "card:1", "2026-12");
    const kabum = all<{ installmentNumber: number; projected: number; competencia: string; description: string }>(
      "SELECT installmentNumber, projected, competencia, description FROM tx WHERE merchant = 'kabum' ORDER BY installmentNumber",
    );
    expect(kabum).toEqual([
      { installmentNumber: 1, projected: 0, competencia: "2026-11", description: "Kabum - Parcela 1/3" },
      { installmentNumber: 2, projected: 0, competencia: "2026-12", description: "Kabum - Parcela 2/3" },
      { installmentNumber: 3, projected: 1, competencia: "2027-01", description: "Kabum - Parcela 3/3" },
    ]);
  });
  it("compra de terceiro sai dos meus totais e a pessoa acompanha as parcelas", async () => {
    const { personBalances } = await import("@/lib/receivables");
    const lucas = run("INSERT INTO person (name) VALUES ('Lucas')").id;
    const nov = "date,title,amount\n2026-10-20,Ifood,45.90\n2026-10-21,Mercado Livre - Parcela 1/3,200.00\n";
    const pv = previewImport(nov, "n.csv", "card:1", "2026-11");
    const ml = pv.rows.find((r) => r.description.startsWith("Mercado"))!;
    commitImport(nov, "n.csv", "card:1", "2026-11", {}, [], { [ml.hash]: lucas });
    // parcela 2 chega na fatura seguinte sem ninguém marcar: continua sendo do Lucas
    commitImport("date,title,amount\n2026-11-21,Mercado Livre - Parcela 2/3,200.00\n", "d.csv", "card:1", "2026-12");
    const owners = all<{ installmentNumber: number; personId: number | null; projected: number }>(
      "SELECT installmentNumber, personId, projected FROM tx WHERE installmentGroup IS NOT NULL ORDER BY installmentNumber",
    );
    expect(owners).toEqual([
      { installmentNumber: 1, personId: lucas, projected: 0 },
      { installmentNumber: 2, personId: lucas, projected: 0 },
      { installmentNumber: 3, personId: lucas, projected: 1 },
    ]);
    run("INSERT INTO person_payment (personId, amountCents, date) VALUES (?, 15000, '2026-11-25T12:00:00.000Z')", lucas);
    const [b] = personBalances("2026-11");
    expect(b).toMatchObject({ dueCents: 20000, paidCents: 15000, balanceCents: 5000, upcomingCents: 40000 });

    const txs = all<{ competencia: string; amountCents: number; personId: number | null }>("SELECT * FROM tx").map((t) =>
      tx({ competencia: t.competencia, amountCents: t.amountCents, personId: t.personId }),
    );
    const p = spendingPower(txs, [], { savingsRatePct: 0, expectedIncomeCents: 100000 }, "2026-11", "2026-11-10");
    expect(p.spentCents).toBe(4590); // só o iFood é meu
  });
  it("projeção usa parcelas futuras", () => {
    commitImport("date,title,amount\n2026-10-21,Kabum - Parcela 1/3,300.00\n", "a.csv", "card:1", "2026-11");
    const txs = all<{ competencia: string; amountCents: number; installmentTotal: number; projected: number }>("SELECT * FROM tx").map((t) =>
      tx({ competencia: t.competencia, amountCents: t.amountCents, installmentTotal: t.installmentTotal, projected: !!t.projected }),
    );
    const p = projection(txs, [], { savingsRatePct: 20, expectedIncomeCents: 500000 }, "2026-11", 4);
    expect(p.map((m) => m.installmentsCents)).toEqual([30000, 30000, 30000, 0]);
  });
});
