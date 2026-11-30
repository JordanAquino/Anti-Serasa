import { fmt } from "./money";
import { normalize } from "./text";
import type { Snapshot } from "./engine/report";

/**
 * Respostas instantâneas sem IA para as perguntas mais comuns.
 * Retorna null quando a pergunta não for reconhecida (aí tenta o Ollama, se configurado).
 */
export function quickAnswer(question: string, s: Snapshot): string | null {
  const q = normalize(question);
  const p = s.power;
  if (/quanto (eu )?posso gastar|posso gastar|limite (diario|do dia|de hoje)|sobra/.test(q)) {
    if (p.freeCents <= 0) return `Este mês você já passou do planejado em ${fmt(-p.freeCents)} (já considerando ${fmt(p.savingsTargetCents)} de poupança). O ideal é segurar gastos não essenciais até o fim do mês.`;
    return `Você tem ${fmt(p.freeCents)} livres até o fim do mês: ${fmt(p.dailyCents)} por dia nos próximos ${p.daysLeft} dias (${fmt(p.weeklyCents)} por semana). Isso já desconta ${fmt(p.installmentsCents)} em parcelas, ${fmt(p.pendingFixedCents)} de fixos que ainda vão sair e ${fmt(p.savingsTargetCents)} de poupança.`;
  }
  if (/cortar|economizar|reduzir|onde (eu )?gasto|cortes/.test(q)) {
    if (!s.suggestions.length) return "Não encontrei nada fora do padrão este mês. Continue registrando os extratos para eu comparar com meses anteriores.";
    return "Principais pontos de corte:\n" + s.suggestions.slice(0, 5).map((x, i) => `${i + 1}. ${x.title}${x.monthlySavingsCents > 0 ? ` — até ${fmt(x.monthlySavingsCents)}/mês` : ""}`).join("\n");
  }
  if (/assinatura|recorrente/.test(q)) {
    if (!s.subscriptions.length) return "Não detectei cobranças recorrentes ainda (preciso de pelo menos 2 meses de extrato).";
    return s.subscriptions.map((x) => `• ${x.label}: ${fmt(x.monthlyCents)}/mês`).join("\n");
  }
  if (/parcela/.test(q)) {
    const next = s.projection.slice(0, 6).map((m) => `• ${m.label}: ${fmt(m.installmentsCents)}`).join("\n");
    return `Parcelas previstas por mês:\n${next}`;
  }
  if (/quem (me )?deve|me deve|emprest|cobrar|terceiro|a receber/.test(q)) {
    const rec = (s.receivables ?? []).filter((r) => r.balanceCents !== 0 || r.upcomingCents > 0);
    if (!rec.length) return "Ninguém te deve nada. Para marcar uma compra como de outra pessoa, use a coluna “De quem” em Lançamentos.";
    const total = rec.reduce((a, r) => a + Math.max(0, r.balanceCents), 0);
    return `A receber agora: ${fmt(total)}\n` + rec.map((r) => `• ${r.name}: ${fmt(r.balanceCents)}${r.upcomingCents ? ` (+ ${fmt(r.upcomingCents)} em parcelas futuras)` : ""}`).join("\n");
  }
  if (/meta|reserva|guardar/.test(q) && s.goals.length) {
    return s.goals.map((g) => `• ${g.name}: ${g.progressPct}%${g.monthlyNeededCents !== null ? ` — guardar ${fmt(g.monthlyNeededCents)}/mês (${g.feasible ? "cabe" : "não cabe"} na sobra)` : ""}`).join("\n");
  }
  return null;
}

/** Chama um modelo local no Ollama (gratuito, roda no seu PC). */
export async function askOllama(url: string, model: string, question: string, report: string): Promise<string> {
  const res = await fetch(`${url.replace(/\/$/, "")}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      options: { temperature: 0.3 },
      messages: [
        {
          role: "system",
          content:
            "Você é o assistente financeiro pessoal do usuário. Responda em português do Brasil, de forma direta e prática, usando APENAS os números do relatório abaixo. Não invente valores. Quando sugerir cortes, cite o valor estimado.\n\n" +
            report,
        },
        { role: "user", content: question },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`Ollama respondeu ${res.status}`);
  const data = (await res.json()) as { message?: { content?: string } };
  return data.message?.content?.trim() || "(resposta vazia)";
}
