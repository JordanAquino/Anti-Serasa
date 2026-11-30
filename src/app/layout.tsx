import type { Metadata } from "next";
import "./globals.css";
import { LockScreen } from "@/components/LockScreen";
import { MobileNav, Sidebar } from "@/components/Sidebar";
import { isAuthenticated } from "@/lib/auth";
import { MIN_PASSWORD, vaultInfo, vaultStatus } from "@/lib/vault";

export const metadata: Metadata = {
  title: "Anti-Serasa · Finanças pessoais",
  description: "Meu assistente financeiro pessoal",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // sem sessão válida, nenhuma página é renderizada: só a tela de senha
  if (!(await isAuthenticated())) {
    return (
      <html lang="pt-BR">
        <body className="font-sans">
          <LockScreen status={vaultStatus()} path={vaultInfo().path} minLength={MIN_PASSWORD} />
        </body>
      </html>
    );
  }

  const { conflictFile } = vaultInfo();
  return (
    <html lang="pt-BR">
      <body className="font-sans">
        <div className="flex min-h-screen">
          <Sidebar />
          <main className="flex-1 overflow-x-hidden px-4 py-6 md:px-8">
            <MobileNav />
            {conflictFile && (
              <div className="mx-auto mb-4 max-w-6xl rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                <b>Conflito:</b> outro computador gravou o cofre enquanto este estava aberto. Para não perder nada, as alterações
                deste PC estão indo para <code className="break-all">{conflictFile}</code>. Veja a página Segurança.
              </div>
            )}
            <div className="mx-auto max-w-6xl">{children}</div>
          </main>
        </div>
      </body>
    </html>
  );
}
