import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { changePassword, createVault, lockVault, persist, unlockVault, vaultDb, vaultStatus } from "@/lib/vault";

const dir = mkdtempSync(join(tmpdir(), "anti-serasa-"));
const PW = "frase longa de teste 123";

beforeEach(() => {
  lockVault();
  for (const f of readdirSync(dir)) rmSync(join(dir, f), { force: true });
  process.env.VAULT_PATH = join(dir, "financas.vault");
  process.env.LEGACY_DB_PATH = join(dir, "antigo.db");
  (globalThis as { __vaultFails?: unknown }).__vaultFails = undefined;
});
afterAll(() => {
  lockVault();
  rmSync(dir, { recursive: true, force: true });
});

const count = () => (vaultDb().prepare("SELECT COUNT(*) AS n FROM person").get() as { n: number }).n;

describe("cofre cifrado", () => {
  it("grava cifrado e reabre só com a senha certa", async () => {
    expect(vaultStatus()).toBe("novo");
    await createVault(PW, PW);
    vaultDb().prepare("INSERT INTO person (name) VALUES ('Fulano Secreto')").run();
    lockVault();

    const raw = readFileSync(process.env.VAULT_PATH!);
    expect(raw.includes(Buffer.from("Fulano Secreto"))).toBe(false);
    expect(raw.includes(Buffer.from("SQLite format"))).toBe(false);
    expect(vaultStatus()).toBe("bloqueado");

    await expect(unlockVault("senha errada qualquer")).rejects.toThrow("Senha incorreta");
    await unlockVault(PW);
    expect(count()).toBe(1);
  });

  it("recusa senha curta ou diferente da confirmação", async () => {
    await expect(createVault("curta", "curta")).rejects.toThrow("pelo menos");
    await expect(createVault(PW, PW + "x")).rejects.toThrow("não conferem");
  });

  it("migra o banco antigo sem criptografia e apaga o original", async () => {
    const legacy = process.env.LEGACY_DB_PATH!;
    const old = new DatabaseSync(legacy);
    old.exec("CREATE TABLE marcador (x TEXT); INSERT INTO marcador VALUES ('dado antigo');");
    old.close();
    expect(vaultStatus()).toBe("migrar");
    await createVault(PW, PW);
    expect(existsSync(legacy)).toBe(false);
    expect((vaultDb().prepare("SELECT x FROM marcador").get() as { x: string }).x).toBe("dado antigo");
  });

  it("troca de senha: a antiga deixa de abrir", async () => {
    await createVault(PW, PW);
    await changePassword(PW, "nova frase bem comprida", "nova frase bem comprida");
    lockVault();
    await expect(unlockVault(PW)).rejects.toThrow("Senha incorreta");
    await unlockVault("nova frase bem comprida");
  });

  it("não abre se outro PC estiver com o cofre aberto, a menos que force", async () => {
    await createVault(PW, PW);
    lockVault();
    writeFileSync(process.env.VAULT_PATH + ".lock", JSON.stringify({ host: "OUTRO-PC", pid: 1, at: Date.now() }));
    await expect(unlockVault(PW)).rejects.toThrow("OUTRO-PC");
    await unlockVault(PW, true);
  });

  it("não sobrescreve se outro PC gravou o cofre enquanto estava aberto", async () => {
    await createVault(PW, PW);
    const main = process.env.VAULT_PATH!;
    const before = readFileSync(main);
    writeFileSync(main, Buffer.concat([before, Buffer.from("x")])); // simula gravação de outro PC
    vaultDb().prepare("INSERT INTO person (name) VALUES ('Beltrano')").run();
    persist();
    expect(readdirSync(dir).some((f) => f.includes(".conflito-"))).toBe(true);
    expect(readFileSync(main).length).toBe(before.length + 1);
  });
});
