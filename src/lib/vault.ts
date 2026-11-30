/**
 * Cofre cifrado do banco.
 *
 * O SQLite inteiro vive só na memória enquanto o app está desbloqueado. No disco existe apenas
 * o arquivo .vault, cifrado com AES-256-GCM e uma chave derivada da sua senha (scrypt).
 * Esse arquivo pode ficar numa pasta sincronizada (OneDrive, Google Drive...) para usar o mesmo
 * banco em vários PCs: sem a senha, ninguém consegue ler.
 *
 * Formato do arquivo: "ASV1" | salt(16) | iv(12) | tag(16) | dados cifrados
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join, parse, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setupDb } from "./db";

// serialize/deserialize existem no node:sqlite do Node 26, mas ainda não nos tipos @types/node 22
declare module "node:sqlite" {
  interface DatabaseSync {
    serialize(dbName?: string): Uint8Array;
    deserialize(data: Uint8Array, options?: { dbName?: string }): void;
  }
}

const MAGIC = Buffer.from("ASV1");
const HEADER = MAGIC.length + 16 + 12 + 16;
// ~128 MB de memória e ~0,5 s por tentativa: torna força bruta na senha muito cara
const KDF = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
export const MIN_PASSWORD = 12;
const SAVE_EVERY_MS = 3_000;
const HEARTBEAT_MS = 30_000;
const LOCK_STALE_MS = 2 * 60_000;
const HOST = hostname();

export class VaultError extends Error {}

export const vaultPath = () => resolve(process.env.VAULT_PATH || "./data/financas.vault");
const legacyPath = () => resolve(process.env.LEGACY_DB_PATH || "./data/financas.db");
const lockPath = () => vaultPath() + ".lock";
const autoLockMs = () => Math.max(1, Number(process.env.AUTO_LOCK_MINUTES) || 30) * 60_000;

type State = {
  db: DatabaseSync;
  key: Buffer;
  salt: Buffer;
  fileHash: string | null;
  savedChanges: number;
  lastActivity: number;
  sessions: Set<string>;
  /** quando outro PC gravou no cofre ao mesmo tempo: salvamos aqui para não sobrescrever */
  conflictFile: string | null;
  timers: NodeJS.Timeout[];
};

type Fails = { n: number; until: number };
const g = globalThis as unknown as { __vault?: State; __vaultFails?: Fails; __vaultHooks?: boolean };

// ---------------- criptografia ----------------
function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((ok, fail) => scrypt(password.normalize("NFKC"), salt, 32, KDF, (e, k) => (e ? fail(e) : ok(k))));
}

function seal(plain: Uint8Array, key: Buffer, salt: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.concat([MAGIC, salt]));
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), ct]);
}

function readSalt(file: Buffer): Buffer {
  if (file.length < HEADER || !file.subarray(0, 4).equals(MAGIC)) throw new VaultError("O arquivo do cofre está corrompido ou não é um cofre do Anti-Serasa.");
  return file.subarray(4, 20);
}

function unseal(file: Buffer, key: Buffer): Buffer {
  const salt = readSalt(file);
  const iv = file.subarray(20, 32);
  const tag = file.subarray(32, 48);
  const d = createDecipheriv("aes-256-gcm", key, iv);
  d.setAAD(Buffer.concat([MAGIC, salt]));
  d.setAuthTag(tag);
  try {
    return Buffer.concat([d.update(file.subarray(HEADER)), d.final()]);
  } catch {
    throw new VaultError("Senha incorreta.");
  }
}

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

function writeAtomic(file: string, data: Buffer) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${HOST}`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

// ---------------- trava entre PCs ----------------
type LockInfo = { host: string; pid: number; at: number };

function readLock(): LockInfo | null {
  try {
    return JSON.parse(readFileSync(lockPath(), "utf8")) as LockInfo;
  } catch {
    return null;
  }
}

/** Outro PC com o cofre aberto agora (trava renovada há menos de 2 min)? */
export function lockedElsewhere(): LockInfo | null {
  const l = readLock();
  return l && l.host !== HOST && Date.now() - l.at < LOCK_STALE_MS ? l : null;
}

function writeLock() {
  try {
    writeAtomic(lockPath(), Buffer.from(JSON.stringify({ host: HOST, pid: process.pid, at: Date.now() })));
  } catch {
    /* pasta sincronizada indisponível: o salvamento avisa */
  }
}

function releaseLock() {
  const l = readLock();
  if (l && l.host === HOST) {
    try {
      unlinkSync(lockPath());
    } catch {
      /* já removida */
    }
  }
}

// ---------------- estado ----------------
export type VaultStatus = "novo" | "migrar" | "bloqueado" | "aberto";

function assertNodeSupport() {
  if (typeof (DatabaseSync.prototype as { serialize?: unknown }).serialize !== "function") {
    throw new VaultError(`Seu Node (${process.version}) não suporta o cofre. Instale o Node 26 ou mais novo em nodejs.org.`);
  }
}

export function vaultStatus(): VaultStatus {
  if (g.__vault) return "aberto";
  if (existsSync(vaultPath())) return "bloqueado";
  return existsSync(legacyPath()) ? "migrar" : "novo";
}

/** Banco em memória do cofre aberto. Lança erro se estiver bloqueado. */
export function vaultDb(): DatabaseSync {
  if (!g.__vault) throw new VaultError("Cofre bloqueado. Abra o app e digite sua senha.");
  return g.__vault.db;
}

export function vaultInfo() {
  const s = g.__vault;
  return { path: vaultPath(), host: HOST, conflictFile: s?.conflictFile ?? null, autoLockMinutes: autoLockMs() / 60_000 };
}

function totalChanges(db: DatabaseSync) {
  return Number((db.prepare("SELECT total_changes() AS n").get() as { n: number }).n);
}

/** Grava o banco cifrado se houve alterações (ou sempre, com force). */
export function persist(force = false) {
  const s = g.__vault;
  if (!s) return;
  const changes = totalChanges(s.db);
  if (!force && changes === s.savedChanges) return;
  const data = seal(s.db.serialize(), s.key, s.salt);
  const main = vaultPath();
  if (!s.conflictFile && existsSync(main) && s.fileHash && sha(readFileSync(main)) !== s.fileHash) {
    // outro PC gravou o cofre depois que abrimos: não sobrescreve o trabalho dele
    const p = parse(main);
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    s.conflictFile = join(p.dir, `${p.name}.conflito-${HOST}-${stamp}${p.ext}`);
  }
  const target = s.conflictFile ?? main;
  writeAtomic(target, data);
  if (!s.conflictFile) s.fileHash = sha(data);
  s.savedChanges = changes;
}

function open(db: DatabaseSync, key: Buffer, salt: Buffer, fileHash: string | null) {
  setupDb(db);
  const s: State = {
    db,
    key,
    salt,
    fileHash,
    savedChanges: -1, // força o primeiro salvamento (migrações/seed)
    lastActivity: Date.now(),
    sessions: new Set(),
    conflictFile: null,
    timers: [],
  };
  g.__vault = s;
  persist();
  writeLock();
  s.timers.push(
    setInterval(() => {
      try {
        persist();
      } catch (e) {
        console.error("[cofre] falha ao salvar:", e);
      }
      if (Date.now() - s.lastActivity > autoLockMs()) lockVault();
    }, SAVE_EVERY_MS),
    setInterval(writeLock, HEARTBEAT_MS),
  );
  for (const t of s.timers) t.unref();
  registerExitHooks();
}

function registerExitHooks() {
  if (g.__vaultHooks) return;
  g.__vaultHooks = true;
  process.once("exit", () => lockVault());
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(sig, () => {
      lockVault();
      process.exit(0);
    });
  }
}

/** Salva, fecha o banco e apaga a chave da memória. */
export function lockVault() {
  const s = g.__vault;
  if (!s) return;
  try {
    persist();
  } catch (e) {
    console.error("[cofre] falha ao salvar ao bloquear:", e);
  }
  s.timers.forEach(clearInterval);
  s.db.close();
  s.key.fill(0);
  s.sessions.clear();
  g.__vault = undefined;
  releaseLock();
}

// ---------------- tentativas de senha ----------------
function checkThrottle() {
  const f = g.__vaultFails;
  if (f && Date.now() < f.until) {
    throw new VaultError(`Muitas tentativas erradas. Aguarde ${Math.ceil((f.until - Date.now()) / 1000)} s.`);
  }
}

function registerFail() {
  const f = (g.__vaultFails ??= { n: 0, until: 0 });
  f.n++;
  if (f.n >= 5) f.until = Date.now() + Math.min(15 * 60_000, 30_000 * 2 ** (f.n - 5));
}

export function validateNewPassword(pw: string, confirm: string) {
  if (pw.length < MIN_PASSWORD) throw new VaultError(`A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`);
  if (pw !== confirm) throw new VaultError("As senhas não conferem.");
}

// ---------------- operações ----------------
/** Cria o cofre. Se existir o banco antigo sem criptografia (data/financas.db), ele é cifrado e apagado. */
export async function createVault(password: string, confirm: string) {
  assertNodeSupport();
  validateNewPassword(password, confirm);
  if (existsSync(vaultPath())) throw new VaultError("Já existe um cofre neste local. Use a senha dele para entrar.");
  const db = new DatabaseSync(":memory:");
  const legacy = legacyPath();
  const hadLegacy = existsSync(legacy);
  if (hadLegacy) {
    const old = new DatabaseSync(legacy);
    old.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    db.deserialize(old.serialize());
    old.close();
  }
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  open(db, key, salt, null);
  // confere que o cofre gravado abre com a senha antes de apagar o original
  const check = new DatabaseSync(":memory:");
  check.deserialize(unseal(readFileSync(vaultPath()), key));
  check.close();
  if (hadLegacy) for (const f of [legacy, `${legacy}-wal`, `${legacy}-shm`]) if (existsSync(f)) unlinkSync(f);
}

/** Desbloqueia o cofre (ou confere a senha, se já estiver aberto). */
export async function unlockVault(password: string, force = false) {
  assertNodeSupport();
  checkThrottle();
  const s = g.__vault;
  if (s) {
    const k = await deriveKey(password, s.salt);
    if (!timingSafeEqual(k, s.key)) {
      registerFail();
      throw new VaultError("Senha incorreta.");
    }
  } else {
    const path = vaultPath();
    if (!existsSync(path)) throw new VaultError(`Cofre não encontrado em ${path}.`);
    const other = lockedElsewhere();
    if (other && !force) {
      throw new VaultError(
        `O cofre está aberto no computador "${other.host}". Feche o app lá (ou clique em Bloquear) e tente de novo. ` +
          "Se esse PC travou ou foi desligado sem fechar, marque “Abrir mesmo assim”.",
      );
    }
    const file = readFileSync(path);
    const salt = Buffer.from(readSalt(file));
    const key = await deriveKey(password, salt);
    let plain: Buffer;
    try {
      plain = unseal(file, key);
    } catch (e) {
      registerFail();
      throw e;
    }
    const db = new DatabaseSync(":memory:");
    db.deserialize(plain);
    plain.fill(0);
    open(db, key, salt, sha(file));
  }
  g.__vaultFails = undefined;
}

export async function changePassword(current: string, next: string, confirm: string) {
  const s = g.__vault;
  if (!s) throw new VaultError("Cofre bloqueado.");
  validateNewPassword(next, confirm);
  checkThrottle();
  if (!timingSafeEqual(await deriveKey(current, s.salt), s.key)) {
    registerFail();
    throw new VaultError("Senha atual incorreta.");
  }
  const salt = randomBytes(16);
  const key = await deriveKey(next, salt);
  s.key.fill(0);
  s.key = key;
  s.salt = salt;
  persist(true);
}

// ---------------- sessões (cookie do navegador) ----------------
const tokenHash = (t: string) => createHash("sha256").update(t).digest("hex");

export function createSession(): string {
  const s = g.__vault;
  if (!s) throw new VaultError("Cofre bloqueado.");
  const token = randomBytes(32).toString("base64url");
  s.sessions.add(tokenHash(token));
  s.lastActivity = Date.now();
  return token;
}

/** Sessão válida? Também conta como atividade (adia o bloqueio automático). */
export function checkSession(token: string | undefined): boolean {
  const s = g.__vault;
  if (!s || !token) return false;
  const ok = s.sessions.has(tokenHash(token));
  if (ok) s.lastActivity = Date.now();
  return ok;
}
