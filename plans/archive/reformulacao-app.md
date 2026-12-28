# Reformulação do Grana — controle financeiro simples e inteligente

Pedido: reformulação completa da experiência (categorias, painel, termômetro, limite diário,
previsão mensal, rastreamento de gastos, UX no celular), **sem trocar tecnologia, sem perder
dados e sem quebrar o que funciona**.

Perguntas que o app precisa responder ao abrir: **Quanto tenho? Quanto posso gastar hoje? Como
vou fechar o mês? Onde estou gastando mais? Estou tranquilo ou preciso me controlar?**

---

## 0. Análise do que existe (dezembro/2026, `main` @ `3bb1aee`)

**Stack (não muda):** monorepo npm — `packages/shared` (Zod), `apps/api` (Node 20 + Fastify 5 +
Prisma 6 + PostgreSQL 16, DDD), `apps/web` (React + Vite + TanStack Query + Tailwind),
`apps/mobile` (Flutter, mesmas telas do site, consome a mesma API). Deploy: API na Railway,
site na Vercel. CI: typecheck, testes (Postgres real), build, `flutter analyze`/`flutter test`.

**O que já funciona e será reaproveitado**

| Pedido                                                 | Já existe                                                                     | Lacuna                                                                                                         |
| ------------------------------------------------------ | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Lançamento com categoria, descrição, valor, data, tipo | `Transaction` (tipo, categoria, valor, data, `note`)                          | Site lança sempre com data de hoje, descrição opcional, **não edita** (a API já tem `PATCH /transactions/:id`) |
| Categorias                                             | Lista plana por usuário (`Category`: nome, cor, tipo)                         | Sem grupos ("Gastos fixos" → Seguro, Internet…); lista padrão diferente da pedida                              |
| Saldo atual / previsto no fechamento                   | Saldo futuro (`GET /cashflow`): saldo hoje, fim do mês, menor saldo, atrasos  | Sem entradas/saídas do mês no painel, sem termômetro                                                           |
| Disponível por dia                                     | Painel antigo calcula sobra ÷ dias (sem saldo real); saldo futuro não calcula | Fórmula nova com saldo real e obrigações                                                                       |
| Contas pendentes                                       | Contas fixas por competência, atraso acumulado, "não vou pagar"               | Só aparecem as atrasadas; faltam as que ainda vão vencer no mês                                                |
| Receitas previstas e confirmadas                       | Entradas fixas são **presumidas recebidas** no dia                            | Não há "confirmar recebimento"                                                                                 |
| Previsão mensal                                        | Tela Resultado (5 meses para trás + 1 à frente)                               | Sem meses futuros suficientes nem situação por mês                                                             |
| Onde gasto mais                                        | Relatório por categoria (ranking, %, uma frase de comparação)                 | Sem gráfico, sem comparação por categoria com meses anteriores, sem alerta de aumento                          |
| UX no celular                                          | Layout responsivo; 5 abas + "Mais" com 6 sub-abas                             | Navegação carregada; Diário, Lista, Resumo do mês e Resultado se sobrepõem                                     |

**Banco atual:** `users`, `categories`, `transactions`, `bills` + `bill_payments` (por
competência, `PAID`/`WAIVED`), `incomes`, `debts`, `goals` + `goal_deposits`, `cards` +
`card_purchases`, `user_settings` (saldo inicial, data, gasto médio). Tudo isolado por `userId`.

**Fora do código, mas afeta o plano**

- Há 4 PRs abertos (#3–#6) de **migração da API para .NET**, parados desde 29/10. Eles
  reproduzem a API Node com testes de paridade. Toda rota nova feita aqui vira trabalho extra
  para eles (ver decisão D1).
- A Railway publicou o saldo futuro (`3719e8f`) em 07/10; o deploy do `main` está em dia.
- O app Flutter lê o JSON campo a campo e ignora campos novos: **mudanças aditivas na API não
  quebram celulares já instalados.**

---

## 1. Decisões (aprovadas em 28/12/2026)

| #   | Decisão        | Escolha                                                                                                                                                                                                                                                |
| --- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | Onde fazer     | Backend Node atual (produção), só rotas/campos **novos**; PRs .NET (#3–#6) intocados                                                                                                                                                                   |
| D2  | Quais apps     | Site **e** app Flutter; site nas fases 1–6, Flutter na fase 7                                                                                                                                                                                          |
| D3  | Dados antigos  | **Começar do zero** só na conta do dono: botão "Recomeçar do zero" em Ajustes, com confirmação digitada, apaga todo o financeiro da conta (mantém o login) e recria as categorias novas. Nada é apagado automaticamente; outras contas não são tocadas |
| D4  | Entradas fixas | Botão **"Recebi"** (prevista → confirmada); o que venceu antes da ativação conta como recebido                                                                                                                                                         |
| D5  | Termômetro     | Verde ≥ 20% de folga sobre as entradas do mês, amarelo 0–20%, vermelho < 0; limite ajustável em Ajustes                                                                                                                                                |
| D6  | Entrega        | Um PR por fase, merge no `main` (produção) quando o CI passar                                                                                                                                                                                          |

**Ajuste na execução (28/12):** as fases 2 e 3 foram num PR só. As duas mudam os mesmos arquivos do
saldo futuro (`cashflow.calculator.ts`, contrato e loader) e separá-las exigiria commits artificiais.
A data de corte do "Recebi" é o dia da migração nas contas existentes e o dia da criação nas novas.

**Categorias novas (padrão de toda conta nova e de quem recomeça do zero)**

- Entradas: **Entrada fixa**, **Entrada variável**
- Saídas: **Comida**, **Transporte**, **Gastos fixos** (grupo) → Seguro, Internet, Ração Brida,
  Ração Quitinha, Outras despesas; **Juros / empréstimos**

Contas que não recomeçam continuam com as categorias que têm (mostradas sem grupo).

## 2. Regras de negócio novas (definições mensuráveis)

- **Saldo atual** = saldo real de hoje do saldo futuro (já existe).
- **Entradas / saídas do mês** = movimentos realizados no mês corrente (lançamentos, contas pagas,
  faturas vencidas, depósitos em metas contam como saída "guardada").
- **Obrigações até o fim do mês** = contas fixas a vencer + atrasadas, faturas que vencem no mês,
  parcelas de contas com prazo. **Não** inclui o gasto médio diário projetado.
- **Receitas previstas** = entradas fixas ainda não confirmadas com data até o fim do mês.
- **Folga do mês** = saldo atual + receitas previstas − obrigações até o fim do mês.
- **Disponível por dia** = max(0, folga) ÷ dias restantes (contando hoje). Recalcula a cada
  lançamento (o cache do site/app já é invalidado em toda mudança de dinheiro).
- **Saldo previsto no fechamento** = saldo do último dia do mês na projeção (inclui o gasto médio).
- **Termômetro** (mês corrente e cada mês da previsão):
  🔴 folga < 0 **ou** saldo previsto negativo em algum dia; 🟡 folga < 20% das entradas do mês;
  🟢 caso contrário. O percentual fica em `user_settings` (padrão 20).
- **Contas pendentes** = atrasadas + as que vencem até o fim do mês e não têm baixa.

---

## 3. Fases

Cada fase é uma fatia vertical (banco → API → site), com testes, e termina verde.

### Fase 1 — Categorias e lançamento completo (Size: M)

Verificado quando: lançar com categoria agrupada, descrição, data e tipo; editar e excluir pelo site.

- 1.1 Migração aditiva: `categories.parentId` (nulo, auto-relação). Contrato: `parentId` e
  `children` na lista. Teste de domínio + e2e.
- 1.2 Lista padrão nova (`default-categories.ts` com grupo) e `DELETE /me/finance`
  (`{confirm: "APAGAR"}`): apaga, numa transação, lançamentos, compras e cartões, baixas e contas
  fixas, entradas, dívidas, metas e ajustes da conta e recria as categorias novas. e2e: outra conta
  não perde nada; a conta que recomeça fica só com as categorias novas.
- 1.3 Site: tela Lançar com Entrada/Saída, categoria agrupada (Gastos fixos abre os itens),
  descrição (obrigatória no site), data (hoje por padrão), valor. Editar e excluir no extrato.
- Arquivos: `prisma/schema.prisma` + migração, `default-categories.ts`, `categories.usecases.ts`,
  `finance.contract.ts`, `AddEntryPage.tsx`, `ListPage.tsx`, `queries.ts`.
- Blocked by: nada.

### Fase 2 — Receitas previstas e confirmadas (Size: S)

Verificado quando: salário aparece "a receber" até apertar "Recebi"; confirmar cria o lançamento.

- Migração aditiva: `transactions.incomeId` (nulo) e `user_settings.incomesConfirmedSince` (data;
  o que vence antes dela conta como recebido, como hoje).
- `POST /incomes/:id/receipts {month, amountCents?}` cria o lançamento em "Entrada fixa".
- Saldo futuro: entrada confirmada = o lançamento; não confirmada e vencida = "a receber" hoje.
- Blocked by: 1.

### Fase 3 — Painel, termômetro e limite diário (Size: M)

Verificado quando: a Home responde as 5 perguntas; o valor por dia muda logo após um lançamento.

- Domínio: `summarizeCurrentMonth()` puro com as regras da seção 2 + testes.
- API: campos novos em `GET /cashflow` (`currentMonth` e `months[].status`) — aditivo.
- Site: Home nova — termômetro, "VOCÊ PODE GASTAR R$ X POR DIA", saldo atual, entradas/saídas do
  mês, fechamento previsto, contas pendentes (pagar com 1 toque), top 3 gastos.
- Blocked by: 2.

### Fase 4 — Previsão mensal (Size: S)

Verificado quando: 12 meses (2 para trás, 10 à frente) com receitas, despesas, pendentes, saldo
projetado e cor; meses apertados destacados.

- Site: tela Previsão (linha do tempo colorida + detalhe do mês). Substitui Resultado/Resumo do mês.
- Blocked by: 3.

### Fase 5 — Onde estou gastando (Size: M)

Verificado quando: ranking, %, gráfico de rosca, comparação com mês anterior e média de 3 meses
por categoria, aumentos destacados.

- API: `GET /reports/spending?month=` (novo; o relatório antigo continua para o app instalado).
- Site: tela Gastos.
- Blocked by: 1.

### Fase 6 — Navegação e limpeza (Size: S)

Verificado quando: rodada no Chromium a 390px cobre o fluxo inteiro sem erro.

- Abas: **Início · Extrato · ＋ · Previsão · Gastos**; "Mais" no topo da Home (Contas fixas,
  Cartões, Metas, Posso comprar?, Ajustes/Categorias). Diário/Lista viram o Extrato.
- Nada é apagado: rotas antigas redirecionam.
- Blocked by: 3, 4, 5.

### Fase 7 — App Flutter (Size: L → dividida na pickup em 7.1 Lançar/Extrato, 7.2 Home,

7.3 Previsão/Gastos)
Verificado quando: `flutter analyze` e `flutter test` verdes + capturas de tela das telas novas.

- Blocked by: 6.

---

## 4. Não especificado ainda

- Fase 7: ajustes visuais do app que só aparecem rodando no emulador (névoa, resolvida na pickup).

## 5. Sempre / Nunca

- **Sempre:** migrações só aditivas; rotas e campos novos sem mudar os antigos; testes de domínio
  e e2e por fase; roteiro no navegador a 390px; valores em R$ pt-BR.
- **Nunca:** apagar dados ou categorias com histórico; trocar tecnologia; mudar contrato que o app
  instalado usa; mexer nos PRs .NET.

## 6. Progresso

| Fase                      | Status     |
| ------------------------- | ---------- |
| 1 Categorias e lançamento | feito (#7) |
| 2 Receitas confirmadas    | —          |
| 3 Painel e termômetro     | —          |
| 4 Previsão mensal         | —          |
| 5 Gastos                  | —          |
| 6 Navegação               | —          |
| 7 Flutter                 | —          |

## 7. Registro da execução (28/12/2026)

**Entregue**, em 6 PRs, cada um integrado no `main` com o CI verde:

- #7: categorias em grupo, lançamento completo (descrição, data, edição), recomeçar do zero;
- #8: receitas previstas e confirmadas ("Recebi"), painel do mês, termômetro e limite diário;
- #9: previsão mensal;
- #10: onde estou gastando;
- #11: navegação;
- PR da fase 7: app Flutter com as mesmas telas.

**Desvios do plano**

- Fases 2 e 3 foram num PR só (mesmos arquivos do saldo futuro).
- O CI passou a fixar o Flutter 3.47.7: o "stable" novo reprovava o `flutter analyze` sem mudança no app.
- Entradas e saídas do mês no painel contam o mês inteiro, mesmo com o saldo inicial no meio dele
  (achado no teste visual: a Home divergia do Extrato).
- No app, símbolos que as fontes embutidas não têm (☰, ▾, 🎉) viraram ícones ou texto.

**Verificação**

- API: 85 testes (domínio + integração com Postgres).
- Site: typecheck, lint e build, mais roteiros no Chromium a 390px e 1280px em cada fase.
- App: `flutter analyze` e 37 testes, com capturas das telas novas em `apps/mobile/test/screenshots`.

**Fica para depois**

- Remover a tabela `debts` depois que as parcelas forem movidas para Contas.
- Apagar os dados antigos da conta do dono: é o botão "Recomeçar do zero" em Ajustes, a critério dele.
