"use client";
import { useActionState } from "react";
import { changePasswordAction, type AuthState } from "@/app/auth-actions";

export function ChangePassword({ minLength }: { minLength: number }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(changePasswordAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <div>
        <label className="label" htmlFor="atual">Senha atual</label>
        <input id="atual" name="atual" type="password" className="input" required autoComplete="current-password" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="nova">Nova senha</label>
          <input id="nova" name="nova" type="password" className="input" required minLength={minLength} autoComplete="new-password" />
        </div>
        <div>
          <label className="label" htmlFor="confirmar">Confirmar nova senha</label>
          <input id="confirmar" name="confirmar" type="password" className="input" required minLength={minLength} autoComplete="new-password" />
        </div>
      </div>
      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{state.ok}</p>}
      <button className="btn btn-primary" disabled={pending}>{pending ? "Aguarde…" : "Trocar senha"}</button>
    </form>
  );
}
