import { NextResponse, type NextRequest } from "next/server";

// Só aceita requisições endereçadas a este computador. Bloqueia "DNS rebinding":
// um site malicioso apontando um domínio próprio para 127.0.0.1 para ler o app pelo navegador.
const ALLOWED = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function middleware(req: NextRequest) {
  const host = req.headers.get("host") ?? "";
  const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
  if (!ALLOWED.has(name.toLowerCase())) return new NextResponse("Host não permitido", { status: 403 });
  return NextResponse.next();
}
