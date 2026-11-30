/** Remove acentos, caixa e ruído típico de extratos para comparar descrições. */
export function normalize(s: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const NOISE_PREFIXES = [
  /^(compra|pagamento|pgto|pag|debito|credito|transferencia|pix)\s+(no|com|em|de|enviado|recebido|realizado)?\s*(cartao|debito|credito)?\s*[-:]?\s*/,
  /^(pg|pp|mp|ifd|ec|pag|ebn|dl|htm|mlp|ifood|paypal|pagseguro|sumup|stone|cielo)\s*\*\s*/,
];

/**
 * "Chave do estabelecimento": descrição normalizada sem números de parcela, datas, códigos e
 * prefixos de adquirente. Usada para regras, recorrência e agrupamento.
 */
export function merchantKey(description: string): string {
  let s = normalize(description);
  s = s.replace(/\b(parc(ela)?\.?\s*)?\d{1,2}\s*(\/|de)\s*\d{1,2}\b/g, " "); // 2/10, parcela 2 de 10
  s = s.replace(/\b\d{2}\/\d{2}(\/\d{2,4})?\b/g, " "); // datas
  for (const re of NOISE_PREFIXES) s = s.replace(re, "");
  s = s.replace(/\*/g, " ");
  s = s.replace(/[^a-z0-9 .&]/g, " ");
  s = s.replace(/\b\d{3,}\b/g, " "); // códigos/documentos
  s = s.replace(/\s+/g, " ").trim();
  const words = s.split(" ").filter(Boolean).slice(0, 4);
  return words.join(" ") || normalize(description).slice(0, 40);
}

export function titleCase(s: string): string {
  return s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}
