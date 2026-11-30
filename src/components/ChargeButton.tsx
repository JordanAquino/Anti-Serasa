"use client";
import { useState } from "react";

/** Copia a mensagem de cobrança e, se houver telefone, abre o WhatsApp com o texto pronto. */
export function ChargeButton({ message, phone }: { message: string; phone: string | null }) {
  const [copied, setCopied] = useState(false);
  const [show, setShow] = useState(false);
  const wa = phone ? `https://wa.me/${phone.startsWith("55") ? phone : "55" + phone}?text=${encodeURIComponent(message)}` : null;
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button
          className="btn btn-sm btn-primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(message);
              setCopied(true);
              setTimeout(() => setCopied(false), 2500);
            } catch {
              setShow(true);
            }
          }}
        >
          {copied ? "✓ Copiado" : "Copiar cobrança"}
        </button>
        {wa && <a className="btn btn-sm" href={wa} target="_blank" rel="noreferrer">Enviar no WhatsApp</a>}
        <button className="btn btn-sm" onClick={() => setShow(!show)}>{show ? "Esconder" : "Ver mensagem"}</button>
      </div>
      {show && <textarea className="input mt-2 h-48 font-mono text-xs" readOnly value={message} />}
    </div>
  );
}
