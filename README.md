# Anti-Serasa

Assistente financeiro pessoal: gastos, recebimentos, parcelas, cartões, quanto posso gastar, limites por categoria, sugestões de cortes, projeção, metas e controle do que outras pessoas gastaram no seu cartão.

Tudo roda local, sem custo de API. Seus dados ficam num **cofre cifrado com a sua senha** (`financas.vault`), que pode ser sincronizado entre vários PCs.

## Como rodar

Requer **Node 26 ou mais novo** (usa o SQLite que já vem no Node, nada para compilar).

```bash
npm install
npm run demo   # opcional: cria um cofre com 4 meses de dados fictícios (pede a senha)
npm run dev    # http://127.0.0.1:3000
npm test       # testes automatizados
```

No PowerShell, se aparecer "a execução de scripts foi desabilitada", use `npm.cmd` no lugar de `npm` ou rode uma vez:

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

Na primeira vez o app pede para criar a senha do cofre. Se existir o banco antigo sem criptografia (`data/financas.db`), ele é cifrado no cofre e o arquivo aberto é apagado.

**Para começar do zero:** com o app fechado, apague o arquivo `.vault` (perde tudo o que estava nele).

## Páginas

| Página | O que faz |
|---|---|
| Painel | Quanto posso gastar hoje e na semana, situação do mês, alertas e quanto te devem |
| Lançamentos | Lista, edição de categoria e coluna "De quem" (compras de terceiros) |
| Importar | OFX e CSV, com prévia antes de gravar |
| Cartões | Faturas por cartão, conforme o dia de fechamento |
| Orçamento | Limites por categoria, regra 50/30/20 e sugestões de cortes |
| Projeção | Próximos 12 meses e metas |
| Quem me deve | Saldo por pessoa, compras por fatura e mensagem de cobrança |
| Assistente | Perguntas sobre suas finanças |
| Segurança | Local do cofre, troca de senha e instruções para outros PCs |

## Importação

- **OFX** de qualquer banco.
- **CSV** do Nubank, do Inter e o formato genérico com cabeçalho `Data;Descrição;Valor`.
- As colunas do CSV são reconhecidas pelos nomes do cabeçalho. Se o seu banco usar outros nomes, ajuste em `src/lib/import/parse-csv.ts`.
- Reimportar o mesmo arquivo não duplica lançamentos.
- O pagamento da fatura que aparece no extrato da conta não é contado como gasto de novo.
- Exemplos em `exemplos/`.

## Cálculos

**Quanto posso gastar** (`src/lib/engine/spending.ts`):

```
livre          = renda esperada − já gasto − parcelas do mês − fixos ainda não pagos − meta de poupança
limite diário  = livre ÷ dias restantes no mês
limite semanal = limite diário × 7 (no máximo o valor livre)
```

Status: *estourado* se livre < 0; *atenção* se livre < 5% da renda; senão *folga*.

**Limites por categoria** (`src/lib/engine/budget.ts`): a sugestão é a mediana dos últimos 3 meses, arredondada para cima em R$ 10. Se os gastos de estilo de vida passarem de 30% da renda, as sugestões são reduzidas proporcionalmente (regra 50/30/20: necessidades / desejos / poupança). O ritmo compara o gasto com o limite proporcional aos dias já passados.

**Cartões e parcelas:** o dia de fechamento define em qual fatura cada compra cai. Descrições como "Parcela 2/10" são detectadas, as parcelas futuras são previstas e substituídas pela real quando a fatura seguinte é importada.

**Sugestões de cortes** (`src/lib/engine/insights.ts`): limite estourado, categoria crescendo, assinaturas detectadas, muitas compras pequenas (delivery, transporte), juros e IOF, e parcelas que comprometem mais de 20% da renda.

**Projeção e metas** (`src/lib/engine/projection.ts`): projeta 12 meses com renda, fixos e parcelas, e calcula quanto guardar por mês para cada meta, indicando se cabe na sobra.

## Compras de terceiros no seu cartão

- Em **Lançamentos**, escolha a pessoa na coluna "De quem", ou marque várias linhas e use "Atribuir selecionados". Dá para criar a pessoa ali mesmo.
- Marcar uma parcela atribui todas as parcelas da mesma compra, inclusive as futuras e as das próximas faturas importadas.
- Essas compras continuam na fatura, mas saem dos seus gastos, dos limites e do "quanto posso gastar".
- Ao registrar um pagamento, você pode vincular o Pix recebido no extrato, para ele não contar como sua renda.
- Em **Quem me deve**: *falta pagar* (o que já caiu nas faturas até este mês menos o que a pessoa pagou), *a vencer* (parcelas futuras), lista por fatura, botão "Copiar cobrança" e "Enviar no WhatsApp" quando há telefone cadastrado.

Atenção: o "quanto posso gastar" assume que a pessoa vai pagar. Se ela atrasar, quem cobre a fatura é você.

## Assistente (sem custo)

1. **Regras:** perguntas comuns são respondidas na hora, sem IA.
2. **IA local com Ollama (opcional):** instale o [Ollama](https://ollama.com), rode `ollama pull qwen2.5:7b` e configure URL e modelo nas configurações. Gratuito e offline; precisa de uns 8 GB de RAM livres.
3. **Relatório para colar no Claude:** um botão copia um resumo do mês em Markdown com um prompt pronto.

## Estrutura

```
src/app/          páginas e server actions (actions.ts)
src/components/   componentes de interface
src/lib/engine/   cálculos (puros, testados)
src/lib/import/   leitura de OFX e CSV, categorização
src/lib/db.ts     esquema SQLite e migrações automáticas
scripts/demo.ts   dados fictícios
tests/            testes (vitest)
```

## Segurança

- **Cofre cifrado:** o banco só existe aberto na memória. No disco fica o arquivo `.vault`, cifrado com AES-256-GCM. A chave vem da sua senha via scrypt (~0,5 s por tentativa, caro para força bruta). Sem a senha o arquivo é ilegível. **Não há como recuperar a senha.**
- **Salvamento:** alterações são gravadas cifradas a cada 3 s e ao bloquear ou fechar.
- **Bloqueio:** botão "Bloquear" na barra lateral e bloqueio automático após 30 min sem uso (`AUTO_LOCK_MINUTES`).
- **Sessão:** cookie `httpOnly` + `SameSite=Strict` que expira ao fechar o navegador. Todas as páginas e ações conferem a sessão. Depois de 5 senhas erradas seguidas, a espera cresce a cada tentativa.
- **Rede:** o app escuta só em `127.0.0.1` (outros PCs da rede não acessam) e recusa requisições com outro `Host` (proteção contra DNS rebinding). Cabeçalhos impedem abrir o app dentro de outro site.
- **GitHub:** `*.vault` e `data/*.db` estão no `.gitignore`. O repositório pode ser público: só o código sobe.

### Usar o mesmo banco em vários PCs

1. Feche o app e mova `data/financas.vault` para uma pasta sincronizada **pessoal** (OneDrive, Google Drive, Dropbox).
2. Na pasta do projeto, crie `.env.local` (veja `.env.example`) com `VAULT_PATH="C:\Users\voce\OneDrive\Anti-Serasa\financas.vault"`.
3. Em cada PC: `git clone`, `npm install`, o mesmo `.env.local` e `npm run dev`.
4. Use um PC por vez e clique em **Bloquear** antes de trocar. Enquanto um PC está com o cofre aberto, ele grava uma trava (`.vault.lock`) e os outros avisam. Se um PC travou, marque "Abrir mesmo assim".
5. Se mesmo assim dois PCs gravarem ao mesmo tempo, o segundo não sobrescreve: salva num arquivo `.conflito-<PC>-<data>.vault` e mostra um aviso.
