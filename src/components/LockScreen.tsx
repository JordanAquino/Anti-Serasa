"use client";
import { useActionState } from "react";
import { setupVaultAction, unlockAction, type AuthState } from "@/app/auth-actions";

type Props = { status: "novo" | "migrar" | "bloqueado" | "aberto"; path: string; minLength: number };

export function LockScreen({ status, path, minLength }: Props) {
  const creating = status === "novo" || status === "migrar";
  const [state, action, pending] = useActionState<AuthState, FormData>(creating ? setupVaultAction : unlockAction, undefined);

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <form action={action} className="card w-full max-w-md space-y-4">
        <div>
          <div className="text-lg font-bold text-brand-700">Anti-Serasa</div>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">{creating ? "Crie a senha do seu cofre" : "Cofre bloqueado"}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {status === "migrar"
              ? "Encontrei seu banco antigo sem criptografia. Ele será cifrado com esta senha e o arquivo aberto será apagado."
              : creating
                ? "Seus dados ficam cifrados com esta senha. Sem ela, ninguém lê o arquivo — nem você: não há como recuperar."
                : "Digite sua senha para abrir seus dados."}
          </p>
        </div>

        <div>
          <label className="label" htmlFor="senha">Senha</label>
          <input id="senha" name="senha" type="password" className="input" required autoFocus minLength={creating ? minLength : undefined} autoComplete={creating ? "new-password" : "current-password"} />
        </div>

        {creating ? (
          <div>
            <label className="label" htmlFor="confirmar">Confirmar senha</label>
            <input id="confirmar" name="confirmar" type="password" className="input" required minLength={minLength} autoComplete="new-password" />
            <p className="mt-1 text-xs text-slate-500">Mínimo de {minLength} caracteres. Uma frase longa é mais fácil de lembrar e mais segura.</p>
          </div>
        ) : (
          state?.error?.includes("aberto no computador") && (
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" name="forcar" /> Abrir mesmo assim
            </label>
          )
        )}

        {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}

        <button className="btn btn-primary w-full" disabled={pending}>
          {pending ? "Aguarde…" : creating ? "Criar cofre" : "Desbloquear"}
        </button>

        <p className="break-all text-[11px] text-slate-400">Cofre: {path}</p>
      </form>
    </div>
  );
}
