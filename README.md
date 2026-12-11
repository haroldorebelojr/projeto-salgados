# Projeto Salgados — sistema de gestão da fábrica

Aplicativo web único (celular, tablet da cozinha e computador) para a mini fábrica de salgados:
cadastros, ficha técnica com custo, estoque, compras e os cálculos de pedido e de "Posso produzir".
Roda em uma VPS com Docker.

## O que já funciona (etapas 1 a 4 da "Definição do sistema")

| Etapa | Entrega | Critério de pronto |
| --- | --- | --- |
| 1. Base | Projeto, banco PostgreSQL com os 16 cadastros, login e perfis | Gestor, Produção e Expedição entram e veem menus diferentes |
| 2. Cadastros | Insumos, fornecedores, receitas base, produtos e fichas versionadas | A ficha da coxinha mostra o custo por unidade |
| 3. Estoque e compras | Movimentos, compra (rascunho → aprovada → recebida) e contagem | Compra recebida aumenta o saldo e atualiza o último preço |
| 4. Cálculos | Lista de material, lista de compras e "Posso produzir" com simulador | Os 7 casos de teste do documento passam (`npm test`) |

Faltam: 5. Produção (plano, fila, lote, etiqueta) · 6. Pedidos (reserva, fritura, expedição) ·
7. Registros e perdas · 8. Painel do gestor. As tabelas dessas etapas já existem no banco.

Ainda não implementado da seção de decisões: verificação em duas etapas do gestor e uso sem internet.

## Estrutura

```
server/   API em TypeScript (Fastify) + PostgreSQL
  migrations/001_base.sql      esquema do banco
  src/dominio/calculos.ts      motor de cálculos (funções puras)
  src/dominio/calculos.test.ts os 7 casos de teste
  src/rotas/                   cadastros, estoque e compras, cálculos
  src/semente.ts               parâmetros, primeiro gestor e catálogo (34 produtos)
  src/fichas.ts                fichas técnicas iniciais: 29 insumos, 15 receitas base, 34 fichas
  src/exemplo.ts               preços e estoque de exemplo + PINs de teste (opcional)
web/      telas em React (Vite)
Dockerfile, docker-compose.yml, Caddyfile   implantação na VPS
```

Regras que o código garante:

- O estoque só muda por movimento (compra, produção, expedição, perda, ajuste de contagem).
- Ficha técnica nunca é apagada: cada alteração cria uma versão nova.
- Funcionários não veem preços, custos nem margens (o servidor nem envia esses campos).
- Toda alteração fica em `auditoria` (quem, o quê, quando).
- Ninguém apaga cadastro: desativa.

## Rodar no computador (desenvolvimento)

Precisa de Node 22 e PostgreSQL 16.

```bash
createdb salgados            # ou use um Postgres em Docker
cd server && npm install
export DATABASE_URL=postgres://usuario:senha@localhost:5432/salgados
export GESTOR_EMAIL=voce@exemplo.com GESTOR_SENHA=uma-senha-forte COOKIE_SEGURO=nao
npm test                     # 9 casos de teste dos cálculos
npm run exemplo              # opcional: coxinha M do documento + PINs 1111 (Produção) e 2222 (Expedição)
npm run dev                  # API em http://localhost:3000

cd ../web && npm install && npm run dev   # telas em http://localhost:5173
```

## Colocar na VPS

Requisitos: VPS Linux (1 vCPU e 1 GB de RAM bastam para começar), Docker com o plugin Compose,
portas 80 e 443 abertas e um domínio com registro A apontando para o IP da VPS.

```bash
# na VPS
git clone <seu-repositório> salgados && cd salgados     # ou envie a pasta por scp
cp .env.exemplo .env && nano .env                       # domínio, senha do banco, e-mail e senha do gestor
docker compose up -d --build
docker compose logs -f app                              # deve mostrar "migração aplicada" e o servidor ouvindo
```

Abra `https://seu-domínio`. O certificado HTTPS é emitido sozinho pelo Caddy na primeira visita.

- **Dados de exemplo (só em teste):** `docker compose exec app node dist/exemplo.js`
- **Atualizar:** `git pull && docker compose up -d --build` (as migrações rodam sozinhas na subida)
- **Backup:** um arquivo por dia em `./backups`, 30 dias guardados. Copie essa pasta para fora da VPS
  (outro servidor ou nuvem), porque um backup no mesmo disco não protege contra a perda da máquina.
- **Restaurar:** `gunzip -c backups/salgados-AAAA-MM-DD.sql.gz | docker compose exec -T db psql -U salgados salgados`
  (em um banco vazio)
- **Ambiente de teste:** copie a pasta para `salgados-teste`, com outro `.env` e outro domínio
  (ex.: `teste.seudominio.com.br`); cada pasta vira um conjunto separado de contêineres e dados.

## Primeiros passos no sistema

1. Entrar como gestor e criar os usuários da Produção e da Expedição, com PIN (Configurações → Usuários).
2. Preencher taxas, margem, custos fixos, mão de obra e produção prevista do mês (Configurações → Parâmetros):
   entram no preço mínimo. Sem os três últimos, o preço mínimo cobre só a matéria-prima.
3. Conferir os 29 insumos já lançados: embalagem de compra, preço e estoque mínimo (Receitas e fichas → Insumos).
   Enquanto um insumo estiver sem preço, o custo dos produtos que o usam aparece como "incompleto".
4. Medir cada receita base e corrigir o rendimento (Receitas base).
5. Medir cada produto à venda (pesar 10 unidades, contar a batelada) e salvar a ficha medida: vira a versão 2.
6. Lançar o estoque inicial pela contagem (Estoque → Fazer contagem).

## Fichas técnicas iniciais

Na primeira subida o sistema lança uma ficha (versão 1) para cada um dos 34 produtos. A origem de cada número
está no topo de `server/src/fichas.ts`: massa base do workshop Compacta; massas de croquete, quibe, bacalhau,
empada e batata em flocos do e-book Compacta; coxinha de frango M e recheio de frango do documento do projeto;
os demais recheios, rendimentos e as gramas dos tamanhos P e G são proposta, a medir na fase 0.

## Lista de compras: papel e WhatsApp (n8n)

Ao gerar a compra do que falta, o sistema separa sozinho: insumo com **fornecedor fixo** vai no pedido daquele fornecedor;
insumo sem fornecedor entra na **lista da equipe** para o supermercado. Cada compra aprovada tem dois botões:

- **Imprimir lista:** folha com caixa para marcar, quantidade, item, embalagem e espaço para o preço pago.
- **Enviar por WhatsApp:** mostra a mensagem e os celulares e, ao confirmar, entrega tudo ao n8n.

Configuração (Configurações → Parâmetros): `n8n_webhook_url`, `n8n_token` e `whatsapp_equipe_compras`
(celulares da equipe, DDD + número, separados por vírgula). O celular do fornecedor fica no cadastro dele.
Recebem: o fornecedor da compra, se tiver WhatsApp, e sempre os celulares da equipe.

O sistema faz um `POST` no webhook, com o cabeçalho `X-Salgados-Token` igual a `n8n_token`, e este corpo:

```json
{
  "tipo": "pedido_fornecedor",
  "compra_id": 2,
  "data": "2026-11-24",
  "fornecedor": "Nome do fornecedor",
  "mensagem": "*Pedido de compra nº 2* — 24/11/2026\nPara: ...\n\n• 12 × Leite ou caldo (caixa de 1 L)",
  "destinatarios": [
    { "nome": "Nome do fornecedor", "numero": "5591900000003", "tipo": "fornecedor" },
    { "nome": "Equipe 1", "numero": "5591900000001", "tipo": "equipe" }
  ],
  "itens": [ { "insumo": "Leite ou caldo", "embalagens": 12, "embalagem": "caixa de 1 L" } ]
}
```

`tipo` é `pedido_fornecedor` ou `lista_supermercado`. O fluxo no n8n precisa: conferir o token, percorrer `destinatarios`
e mandar `mensagem` para cada `numero` pelo provedor de WhatsApp em uso; responder com status 2xx quando aceitar.
Qualquer outra resposta aparece para o gestor como falha e a compra não é marcada como enviada.
