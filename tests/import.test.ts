import { describe, expect, it } from "vitest";
import { parseMoney } from "@/lib/money";
import { invoiceMonthFor, parseDate } from "@/lib/dates";
import { merchantKey } from "@/lib/text";
import { parseCsv } from "@/lib/import/parse-csv";
import { parseOfx } from "@/lib/import/parse-ofx";
import { detectInstallment, isPaymentOrTransfer } from "@/lib/import/detect";
import { categorize } from "@/lib/import/categorize";
import { buildPreview, futureInstallments } from "@/lib/import";

describe("valores e datas", () => {
  it("converte formatos BR e US", () => {
    expect(parseMoney("1.234,56")).toBe(123456);
    expect(parseMoney("-45,90")).toBe(-4590);
    expect(parseMoney("R$ 10,00")).toBe(1000);
    expect(parseMoney("1234.56")).toBe(123456);
    expect(parseMoney("-12.3")).toBe(-1230);
    expect(parseMoney("1,234.56")).toBe(123456);
    expect(parseMoney("(12,30)")).toBe(-1230);
    expect(parseMoney("12,30 D")).toBe(-1230);
    expect(parseMoney("1.234.567")).toBe(123456700);
  });
  it("lê datas", () => {
    expect(parseDate("2026-11-05")!.toISOString().slice(0, 10)).toBe("2026-11-05");
    expect(parseDate("05/11/2026")!.toISOString().slice(0, 10)).toBe("2026-11-05");
    expect(parseDate("20261105120000[-3:BRT]")!.toISOString().slice(0, 10)).toBe("2026-11-05");
  });
  it("calcula o mês da fatura pelo fechamento", () => {
    // fecha dia 3, vence dia 10: compra em 02/11 → fatura de nov; compra em 03/11 → dez
    expect(invoiceMonthFor(parseDate("2026-11-02")!, 3, 10)).toBe("2026-11");
    expect(invoiceMonthFor(parseDate("2026-11-03")!, 3, 10)).toBe("2026-12");
    // fecha dia 25, vence dia 5 (mês seguinte)
    expect(invoiceMonthFor(parseDate("2026-11-20")!, 25, 5)).toBe("2026-12");
    expect(invoiceMonthFor(parseDate("2026-11-26")!, 25, 5)).toBe("2027-01");
  });
});

describe("detecção", () => {
  it("parcelas", () => {
    expect(detectInstallment("Magazine Luiza - Parcela 2/10")).toEqual({ n: 2, total: 10 });
    expect(detectInstallment("KABUM PARC 03/12")).toEqual({ n: 3, total: 12 });
    expect(detectInstallment("Loja X 1/3")).toEqual({ n: 1, total: 3 });
    expect(detectInstallment("Compra em 12/05 loja")).toBeNull();
    expect(detectInstallment("Uber *Trip")).toBeNull();
  });
  it("pagamentos de fatura/transferências", () => {
    expect(isPaymentOrTransfer("Pagamento recebido")).toBe(true);
    expect(isPaymentOrTransfer("PGTO FATURA NUBANK")).toBe(true);
    expect(isPaymentOrTransfer("iFood")).toBe(false);
  });
  it("chave do estabelecimento ignora ruído", () => {
    expect(merchantKey("IFD*IFOOD.COM AGENCIA DE")).toBe("ifood.com agencia de");
    expect(merchantKey("Netflix.com 12/05")).toBe("netflix.com");
    expect(merchantKey("Magazine Luiza - Parcela 2/10")).toBe("magazine luiza");
  });
  it("categoriza pela regra mais específica", () => {
    const rules = [
      { pattern: "amazon", categoryId: 1 },
      { pattern: "amazon prime", categoryId: 2 },
      { pattern: "uber", categoryId: 3 },
    ];
    expect(categorize("AMAZON PRIME CANAIS", rules)).toBe(2);
    expect(categorize("Amazon Marketplace", rules)).toBe(1);
    expect(categorize("UBER *TRIP", rules)).toBe(3);
    expect(categorize("SUBERBA LTDA", rules)).toBeNull();
  });
});

describe("parsers", () => {
  it("CSV da fatura Nubank", () => {
    const r = parseCsv("date,title,amount\n2026-11-02,Ifood,45.90\n2026-11-03,Pagamento recebido,-1200.00\n", "Nubank_2026-11-10.csv");
    expect(r.hint).toBe("CARD");
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0].amountCents).toBe(4590);
  });
  it("CSV de extrato Nubank conta", () => {
    const r = parseCsv("Data,Valor,Identificador,Descrição\n05/11/2026,-25.50,abc,Compra no débito - Padaria\n05/11/2026,5000.00,def,Transferência recebida - Empresa\n");
    expect(r.rows.map((x) => x.amountCents)).toEqual([-2550, 500000]);
    expect(r.rows[0].description).toBe("Compra no débito - Padaria");
  });
  it("CSV com ; e preâmbulo e coluna de saldo", () => {
    const r = parseCsv('Extrato Conta Corrente\nConta;12345\n\nData Lançamento;Descrição;Valor;Saldo\n01/11/2026;"PIX ENVIADO; JOAO";-1.234,56;100,00\n02/11/2026;SALDO DO DIA;0;100,00\n');
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].amountCents).toBe(-123456);
    expect(r.rows[0].description).toBe("PIX ENVIADO; JOAO");
  });
  it("CSV com colunas de débito e crédito", () => {
    const r = parseCsv("Data;Histórico;Débito;Crédito\n01/11/2026;Mercado;150,00;\n02/11/2026;Salário;;3.000,00\n");
    expect(r.rows.map((x) => x.amountCents)).toEqual([-15000, 300000]);
  });
  it("OFX 1.x", () => {
    const ofx = `OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105000000[-3:BRT]<TRNAMT>-89.90<FITID>A1<MEMO>NETFLIX.COM
</STMTTRN><STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261105<TRNAMT>5000,00<FITID>A2<MEMO>SALARIO
</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    const r = parseOfx(ofx);
    expect(r.hint).toBe("ACCOUNT");
    expect(r.rows.map((x) => x.amountCents)).toEqual([-8990, 500000]);
    expect(r.rows[0].externalId).toBe("A1");
  });
});

describe("pré-visualização", () => {
  const card = { type: "card" as const, id: 1, closingDay: 3, dueDay: 10 };
  it("inverte sinal de fatura, ignora pagamento e projeta parcelas", () => {
    const parsed = parseCsv("date,title,amount\n2026-10-20,Ifood,45.90\n2026-10-21,Kabum - Parcela 2/5,300.00\n2026-10-22,Pagamento recebido,-1500.00\n2026-10-25,Ifood,45.90\n2026-10-25,Ifood,45.90\n");
    const p = buildPreview(parsed, card, [{ pattern: "ifood", categoryId: 9 }], new Set(), { invoiceMonth: "2026-11" });
    expect(p.invertedSign).toBe(true);
    expect(p.rows[0].amountCents).toBe(-4590);
    expect(p.rows[0].categoryId).toBe(9);
    expect(p.rows[2].ignored).toBe(true);
    expect(p.rows[2].amountCents).toBe(150000);
    // duas compras idênticas no mesmo dia geram hashes diferentes
    expect(p.rows[3].hash).not.toBe(p.rows[4].hash);
    const inst = p.rows[1];
    expect([inst.installmentNumber, inst.installmentTotal]).toEqual([2, 5]);
    expect(futureInstallments(inst).map((f) => f.competencia)).toEqual(["2026-12", "2027-01", "2027-02"]);
  });
  it("a mesma compra parcelada importada no mês seguinte cai no mesmo grupo", () => {
    const a = buildPreview(parseCsv("date,title,amount\n2026-10-21,Kabum - Parcela 2/5,300.00\n"), card, [], new Set(), { invoiceMonth: "2026-11" });
    const b = buildPreview(parseCsv("date,title,amount\n2026-11-21,Kabum - Parcela 3/5,300.00\n"), card, [], new Set(), { invoiceMonth: "2026-12" });
    expect(a.rows[0].installmentGroup).toBe(b.rows[0].installmentGroup);
  });
});
