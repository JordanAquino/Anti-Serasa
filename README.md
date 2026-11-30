# Anti-Serasa

Assistente financeiro pessoal: gastos, recebimentos, parcelas, cartões, quanto posso gastar, limites por categoria, sugestões de cortes, projeção, metas e controle do que outras pessoas gastaram no seu cartão.

Tudo roda local, sem custo de API. Seus dados ficam só em `data/financas.db`.

## Como rodar

Requer **Node 22.13 ou mais novo** (usa o SQLite que já vem no Node, nada para compilar).

```bash
npm install
npm run demo   # opcional: carrega 4 meses de dados fictícios
npm run dev    # http://localhost:3000
npm test       # testes automatizados
```

No PowerShell, se aparecer "a execução de scripts foi desabilitada", use `npm.cmd` no lugar de `npm` ou rode uma vez:

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

**Para começar com seus dados reais:** apague `data/financas.db` (se rodou o demo) e importe seus extratos e faturas.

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

## Privacidade

`data/*.db` está no `.gitignore`: dá para subir o código para o GitHub sem expor suas finanças. Nunca use `git add` em `data/financas.db`.
