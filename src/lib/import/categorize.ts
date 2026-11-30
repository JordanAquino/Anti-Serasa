import { normalize } from "../text";

export type Rule = { pattern: string; categoryId: number };

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Aplica a regra de padrão mais longo (mais específica) que casar com a descrição. */
export function categorize(description: string, rules: Rule[]): number | null {
  const s = normalize(description);
  let best: Rule | null = null;
  for (const r of rules) {
    const p = normalize(r.pattern);
    if (!p) continue;
    const re = new RegExp(`(^|[^a-z0-9])${escapeRe(p)}($|[^a-z0-9])`);
    if (re.test(s) && (!best || p.length > best.pattern.length)) best = { ...r, pattern: p };
  }
  return best?.categoryId ?? null;
}
