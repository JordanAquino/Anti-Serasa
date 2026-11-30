"use client";
import { useState, useTransition } from "react";
import { askAssistantAction, getReportAction } from "@/app/actions";

type Msg = { role: "user" | "assistant"; text: string; source?: string };
const QUICK = ["Quanto posso gastar hoje?", "Onde devo cortar?", "Quais minhas assinaturas?", "Como estão minhas parcelas?", "Minhas metas são realistas?"];

export function AssistantChat() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState("");
  const [useAi, setUseAi] = useState(false);
  const [pending, start] = useTransition();

  const ask = (question: string) => {
    if (!question.trim()) return;
    setMsgs((m) => [...m, { role: "user", text: question }]);
    setQ("");
    start(async () => {
      const r = await askAssistantAction(question, useAi);
      setMsgs((m) => [...m, { role: "assistant", text: r.answer, source: r.source }]);
    });
  };

  return (
    <div className="card flex flex-col">
      <div className="mb-3 flex items-center justify-between">
        <div className="card-title mb-0">Pergunte</div>
        <label className="flex items-center gap-2 text-xs text-slate-600" title="Usa um modelo local no Ollama (gratuito). Sem ele, respondo com regras.">
          <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> usar IA local (Ollama)
        </label>
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {QUICK.map((x) => <button key={x} className="btn btn-sm" onClick={() => ask(x)} disabled={pending}>{x}</button>)}
      </div>
      <div className="mb-3 max-h-[420px] min-h-40 space-y-3 overflow-auto rounded-xl bg-slate-50 p-3">
        {msgs.length === 0 && <p className="text-sm text-slate-400">As respostas usam só os seus dados. Perguntas comuns são respondidas na hora, sem IA.</p>}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-right" : ""}>
            <div className={`inline-block max-w-[90%] whitespace-pre-wrap rounded-xl px-3 py-2 text-left text-sm ${m.role === "user" ? "bg-brand-600 text-white" : "border border-slate-200 bg-white"}`}>{m.text}</div>
            {m.source && <div className="mt-0.5 text-[10px] text-slate-400">{m.source === "ollama" ? "IA local" : m.source === "regras" ? "cálculo direto" : "erro"}</div>}
          </div>
        ))}
        {pending && <div className="text-xs text-slate-400">pensando…</div>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex gap-2">
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ex.: posso comprar um fone de R$ 400 este mês?" />
        <button className="btn btn-primary" disabled={pending}>Enviar</button>
      </form>
    </div>
  );
}

export function CopyReport() {
  const [state, setState] = useState<"idle" | "ok" | "show">("idle");
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="card">
      <div className="card-title">Analisar com o Claude (sem custo extra)</div>
      <p className="mb-3 text-sm text-slate-600">Gera um resumo do seu mês com um prompt pronto. Cole numa conversa do Claude que você já usa — nenhuma chave de API é necessária.</p>
      <div className="flex gap-2">
        <button
          className="btn btn-primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await getReportAction();
              setText(r.prompt);
              try {
                await navigator.clipboard.writeText(r.prompt);
                setState("ok");
              } catch {
                setState("show");
              }
            })
          }
        >
          Copiar relatório + prompt
        </button>
        {text && <button className="btn" onClick={() => setState(state === "show" ? "ok" : "show")}>{state === "show" ? "Esconder" : "Ver texto"}</button>}
      </div>
      {state === "ok" && <p className="mt-2 text-xs text-emerald-700">✓ Copiado. Abra claude.ai e cole.</p>}
      {state === "show" && <textarea className="input mt-3 h-64 font-mono text-xs" readOnly value={text} />}
    </div>
  );
}
