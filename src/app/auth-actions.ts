"use server";

import { redirect } from "next/navigation";
import { endSession, requireAuth, startSession } from "@/lib/auth";
import { changePassword, createVault, lockVault, unlockVault, VaultError } from "@/lib/vault";

export type AuthState = { error?: string; ok?: string } | undefined;

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const message = (e: unknown) => (e instanceof VaultError ? e.message : "Erro inesperado: " + (e as Error).message);

export async function setupVaultAction(_: AuthState, f: FormData): Promise<AuthState> {
  try {
    await createVault(str(f, "senha"), str(f, "confirmar"));
    await startSession();
  } catch (e) {
    return { error: message(e) };
  }
  redirect("/");
}

export async function unlockAction(_: AuthState, f: FormData): Promise<AuthState> {
  try {
    await unlockVault(str(f, "senha"), f.get("forcar") === "on");
    await startSession();
  } catch (e) {
    return { error: message(e) };
  }
  redirect("/");
}

export async function lockAction() {
  lockVault();
  await endSession();
  redirect("/");
}

export async function changePasswordAction(_: AuthState, f: FormData): Promise<AuthState> {
  try {
    await requireAuth();
    await changePassword(str(f, "atual"), str(f, "nova"), str(f, "confirmar"));
    return { ok: "Senha alterada. Use a nova senha em todos os PCs." };
  } catch (e) {
    return { error: message(e) };
  }
}
