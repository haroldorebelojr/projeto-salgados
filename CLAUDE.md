# Projeto Salgados — guia para o Claude Code

Sistema de gestão de uma mini fábrica de salgados (eventos e kits festa) em Belém/PA. Dono e único
decisor: Haroldo. Fale com ele em português do Brasil, sem jargão de programação quando o assunto for uso.
O objetivo é rodar em uma VPS com Docker e ser operado em tablet na cozinha.

Leia `docs/ESTADO.md` antes de começar qualquer etapa: ali estão as decisões já tomadas, o que está pronto,
o que falta e as pendências que dependem do Haroldo. Atualize esse arquivo ao fim de cada entrega.

## Stack

- `server/`: Node 22, TypeScript (ESM), Fastify 5, `pg`. PostgreSQL 16. Sem ORM.
- `web/`: React 18 + Vite 5, um único `estilo.css`, sem roteador e sem biblioteca de componentes.
- O servidor serve as telas compiladas (`server/public`). Deploy: `Dockerfile` + `docker-compose.yml` + Caddy.

## Comandos

```bash
# servidor (precisa de DATABASE_URL, GESTOR_EMAIL, GESTOR_SENHA, COOKIE_SEGURO=nao)
cd server && npm install
npm test                 # 9 casos do motor de cálculos — têm de passar sempre
npx tsc -p . --noEmit    # checagem de tipos
npm run exemplo          # dados de exemplo + PINs 1111 (Produção) e 2222 (Expedição)
npm run dev              # API em :3000

# telas
cd web && npm install
npm run dev              # :5173
npm run build            # tsc + vite
npm run demo             # página única navegável com dados simulados (dist-demo/index.html)
```

## Regras do domínio (não quebrar)

- O estoque só muda por linha em `movimento_estoque`. Nunca atualizar saldo direto.
- Ficha técnica nunca é apagada nem editada: cada alteração cria uma versão nova.
- Cadastro não se apaga: desativa (`ativo = false`).
- Funcionários (perfis `producao` e `expedicao`) não recebem preço, custo, valor de estoque nem margem.
  O servidor não envia esses campos; não basta esconder na tela.
- Toda alteração grava em `auditoria` (use `auditar` de `server/src/db.ts`).
- Quantidades são gravadas na unidade base (g, ml ou un) e mostradas como foram digitadas
  (`unidade_exibicao`). Peso e volume não se convertem entre si.
- Migrações: SQL puro e numerado em `server/migrations/`, aplicado na subida. Nunca editar uma migração
  já publicada; criar a próxima (`010_...`).
- Gestor entra só com e-mail e senha; PIN é para Produção e Expedição.
- Gravação com mais de um passo (cadastro + códigos + estoque inicial) vai em uma transação só (`tx`).
- Cálculos ficam em funções puras em `server/src/dominio/calculos.ts`, com teste.

## Regras das telas (decisões do Haroldo)

- Uso por toque em tablet, muitas vezes com a mão suja. Cada coisa (insumo, produto, compra, batelada)
  é um cartão grande que se toca. Alvos de no mínimo 52 px, − e + para quantidades, pouco teclado.
- "Modo cozinha" (padrão para Produção e Expedição): tudo maior, tela que não apaga.
- Toda lista tem pesquisa que ignora acentos, com microfone. Botão fixo "Falar" para comandos de voz.
- Formulário longo se divide em passos numerados com perguntas simples (modelo: `web/src/telas/MaterialForm.tsx`).
  O Haroldo já rejeitou um formulário com muitos campos soltos por "desorganizado e não intuitivo".
- Textos de tela em português simples, do jeito que a equipe fala ("O que tenho", "Quanto vale").
- Reaproveite os componentes de `web/src/ui.tsx` (`Objeto`, `Passo`, `Quantidade`, `Busca`, `Modal`, `Cadastro`).

## Onde está cada coisa

```
server/src/index.ts          sobe o servidor, registra rotas
server/src/auth.ts           sessão em cookie, scrypt, PIN, exigir(...perfis)
server/src/db.ts             pool, q, tx, auditar, migrar
server/src/rotas/            cadastros.ts, estoque.ts (estoque e compras, n8n), calculos.ts
server/src/dominio/          motor de cálculos + testes
server/src/semente.ts        parâmetros, primeiro gestor, catálogo de 34 produtos
server/src/fichas.ts         29 insumos, 15 receitas base, ficha v1 de cada produto
server/src/precos.ts         preços coletados (Atacadão Belém, 24/11/2026) e estimados
web/src/App.tsx              menu por perfil, login, modo cozinha, voz
web/src/telas/               Hoje, PossoProduzir, CalcularPedido, Estoque, Compras, Cadastros, Fornecedores, Config
web/src/demo.ts              API simulada da página de demonstração (demo-dados.json)
docs/ESTADO.md               estado do desenvolvimento, decisões e pendências
```

## Cuidados

- Nunca gravar `.env`, senhas, token do n8n ou telefones reais no repositório nem em `demo-dados.json`.
- Ainda não testado: `docker compose up` em VPS real, voz em tablet real, fluxo real do n8n.
- Próxima etapa: 6. Vendas e entrega (clientes, pedido, pagamento, expedição, mapa de rota), antes da 5. Produção —
  o Haroldo concordou que o plano de produção nasce dos pedidos. As tabelas base já existem em `001_base.sql`.
  Confirme o desenho com o Haroldo antes de começar.
