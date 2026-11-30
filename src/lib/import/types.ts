export type RawRow = {
  date: Date;
  description: string;
  /** sinal exatamente como veio no arquivo */
  amountCents: number;
  externalId?: string;
};

export type ParseResult = {
  format: "OFX" | "CSV";
  /** dica do tipo de arquivo, quando dá para saber */
  hint: "CARD" | "ACCOUNT" | "UNKNOWN";
  rows: RawRow[];
  warnings: string[];
};
