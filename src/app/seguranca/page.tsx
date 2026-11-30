import { ChangePassword } from "@/components/ChangePassword";
import { PageHeader } from "@/components/ui";
import { MIN_PASSWORD, vaultInfo } from "@/lib/vault";
import { isAuthenticated } from "@/lib/auth";

export default async function Seguranca() {
  // o Next renderiza a página junto com o layout: sem sessão, não lê nenhum dado
  if (!(await isAuthenticated())) return null;
  const info = vaultInfo();
  return (
    <>
      <PageHeader title="Segurança" subtitle="Onde seus dados ficam e como usá-los em outros computadores" />

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card space-y-3 text-sm">
          <div className="card-title">Seu cofre</div>
          <p>
            Arquivo: <code className="break-all rounded bg-slate-100 px-1">{info.path}</code>
          </p>
          <p>Este computador: <b>{info.host}</b></p>
          <ul className="list-disc space-y-1 pl-5 text-slate-600">
            <li>Cifrado com AES-256-GCM; a chave vem da sua senha (scrypt). Sem a senha o arquivo é ilegível.</li>
            <li>Enquanto o app está aberto, o banco fica só na memória. Alterações são gravadas cifradas a cada 3 segundos.</li>
            <li>Bloqueio automático após {info.autoLockMinutes} min sem uso, e ao fechar o app.</li>
            <li>O app só aceita conexões deste computador (127.0.0.1).</li>
          </ul>
          {info.conflictFile && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-red-800">
              Conflito: as alterações deste PC estão em <code className="break-all">{info.conflictFile}</code>. Para usar essa versão,
              feche o app em todos os PCs e renomeie esse arquivo para o nome do cofre (substituindo o outro).
            </p>
          )}
        </div>

        <div className="card">
          <div className="card-title">Trocar senha</div>
          <ChangePassword minLength={MIN_PASSWORD} />
        </div>

        <div className="card space-y-2 text-sm lg:col-span-2">
          <div className="card-title">Usar em outros computadores</div>
          <ol className="list-decimal space-y-1.5 pl-5 text-slate-600">
            <li>
              Feche o app e mova o arquivo do cofre para uma pasta sincronizada <b>pessoal</b> (OneDrive, Google Drive, Dropbox).
              Ex.: <code className="rounded bg-slate-100 px-1">C:\Users\voce\OneDrive\Anti-Serasa\financas.vault</code>
            </li>
            <li>
              Crie o arquivo <code className="rounded bg-slate-100 px-1">.env.local</code> na pasta do projeto com
              <code className="ml-1 rounded bg-slate-100 px-1">VAULT_PATH=&quot;caminho\do\financas.vault&quot;</code> e abra o app de novo.
            </li>
            <li>
              No outro PC: <code className="rounded bg-slate-100 px-1">git clone</code> do projeto, <code className="rounded bg-slate-100 px-1">npm install</code>,
              o mesmo <code className="rounded bg-slate-100 px-1">.env.local</code> apontando para a pasta sincronizada e
              <code className="ml-1 rounded bg-slate-100 px-1">npm run dev</code>.
            </li>
            <li>
              Use um PC por vez e clique em <b>Bloquear</b> antes de trocar. Se o cofre estiver aberto em outro PC, o app avisa. Espere a
              sincronização terminar (ícone da nuvem) antes de abrir no outro.
            </li>
          </ol>
        </div>
      </div>
    </>
  );
}
