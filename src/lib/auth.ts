import "server-only";
import { cookies } from "next/headers";
import { checkSession, createSession } from "./vault";

const COOKIE = "as_sessao";

export async function isAuthenticated() {
  return checkSession((await cookies()).get(COOKIE)?.value);
}

/** Usar no início de toda server action que lê ou grava dados. */
export async function requireAuth() {
  if (!(await isAuthenticated())) throw new Error("Sessão expirada ou cofre bloqueado. Recarregue a página e digite sua senha.");
}

export async function startSession() {
  // cookie de sessão: some ao fechar o navegador, invisível ao JavaScript, não enviado por outros sites
  (await cookies()).set(COOKIE, createSession(), { httpOnly: true, sameSite: "strict", path: "/" });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}
