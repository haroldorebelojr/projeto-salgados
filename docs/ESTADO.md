# Sistema do Projeto Salgados — estado do desenvolvimento

Atualizado em 11/12/2026. Versão 0.16: revisão geral antes de seguir para o Claude Code (ver "Revisão de 11/12/2026").

Telas navegáveis para análise (dados de exemplo, nada é gravado): https://claude.ai/artifact/5HvnVjaCcemYxAg62GrE77
O planejamento original está no documento "Fábrica de Salgados — Estrutura da Empresa e Sistemática"
(aba "Definição do sistema", 8 etapas), no projeto "Projeto Salgados" do claude.ai.

## Decisões técnicas

- Hospedagem: VPS própria com Docker Compose.
- Servidor: Node 22, TypeScript, Fastify. Banco: PostgreSQL 16. Telas: React + Vite, servidas pelo próprio servidor.
- HTTPS automático com Caddy; backup diário do banco em `./backups` (30 dias).
- Login: gestor por e-mail e senha; equipe por PIN (4 a 6 dígitos). Sessão em cookie httpOnly. Bloqueio após 5 erros em 5 minutos.
- Migrações em SQL puro (`server/migrations`, hoje 001 a 009), aplicadas na subida.
- Motor de cálculos em funções puras (`server/src/dominio/calculos.ts`), com os 7 casos de teste da Definição do sistema e mais 2 dos custos (perda e rateio).
- `npm run demo` (pasta `web`) gera a página única das telas navegáveis; `scripts/preparar-exemplo.sh` e
  `scripts/capturar-demo.py` atualizam os dados dela a partir de um servidor local.

## Decisões de uso (Haroldo)

- **Tablet na produção, uso por toque.** Cada insumo, produto ou item de estoque é um cartão grande que a pessoa toca
  para abrir ou agir. Botões de no mínimo 52 px, − e + para ajustar quantidades, pouco teclado.
- **Mão suja.** "Modo cozinha" (ligado por padrão para Produção e Expedição): tudo maior e mais espaçado, tela que não
  apaga, botão "Fechar" com nome. Botão fixo "Falar": dizer o nome da tela leva até ela; "pesquisar farinha" ou
  "contar farinha" já filtra. A voz foi testada só com reconhecedor simulado; falta testar em tablet real.
- **Pesquisa em todas as listas, com voz.** Ignora acentos; microfone pelo reconhecimento de fala do navegador (pt-BR).
- **Quantidade em qualquer unidade.** Digita-se em g ou kg, ml ou L; grava em g/ml e mostra como foi digitado.
  Peso e volume não se convertem entre si.
- **Código de barras nos insumos.** Vários por insumo; busca por código e leitura na montagem da compra
  (leitor USB/Bluetooth ou digitando).
- **Foto nos insumos.** Uma por insumo, reduzida no aparelho e guardada no banco.
- **Fornecedor fixo no insumo.** O que faltar vai no pedido daquele fornecedor; insumo sem fornecedor entra na lista da
  equipe para o supermercado. Na tela Fornecedores dá para vincular insumos já cadastrados tocando neles.
- **Lista de compras em papel.** Toda compra aprovada imprime uma folha com caixa para marcar, quantidade, item,
  embalagem e espaço para o preço pago.
- **WhatsApp pelo n8n.** O sistema entrega mensagem e celulares a um webhook do n8n (contrato no `README.md`).
  Recebem o fornecedor da compra e os celulares da equipe definidos em parâmetro. Falta montar o fluxo no n8n.
- **Estoque de produção e de apoio.** Cada material tem tipo: ingrediente, embalagem (grupo Produção), higiene ou
  apoio (grupo Apoio). Estoque → "Quanto vale" (só gestor) mostra o valor por item e os totais por grupo.
- **Cadastro de material em passos.** "+ Novo material" (Estoque e Insumos) abre um formulário em 4 passos:
  o que é, como você compra, quanto você tem, mais detalhes. O "tenho agora" vira movimento "estoque inicial".
  Uma primeira versão com campos soltos foi rejeitada por desorganizada; este é o modelo para formulários novos.

## Revisão de 11/12/2026 (v0.15 e v0.16)

Corrigido e testado contra um banco local:

- **Preço mínimo passou a considerar o custo inteiro.** Antes: só matéria-prima. Agora: matéria-prima + perda prevista
  da ficha + custos do mês rateados pelo peso. Os custos são lançados item a item em Configurações → Custos do mês
  (aluguel, energia, água, internet, gás, manutenção, contador, hospedagem, salários, pró-labore; tabela
  `custo_mensal`) e divididos pela produção prevista (`producao_prevista_kg_mes`, em Parâmetros). Enquanto estiverem
  em 0, a tela avisa que o preço cobre só a matéria-prima. Exemplo de teste: R$ 7.050/mês em 600 kg leva o mínimo do
  cento da coxinha M de R$ 42,62 para R$ 76,20.
- **Baixa manual do estoque.** Tocar no item abre três ações: Contar, Usei, Perdi. "Perdi" pede motivo e grava também
  na tabela `perda`, com valor. Antes o estoque só baixava por contagem (material de apoio não tinha saída).
- **"Já em compra" no cálculo de pedido.** O que está em compra aberta (rascunho ou aprovada) não entra de novo na lista.
- **Cadastro de material em uma transação.** Código de barras repetido ou foto inválida não deixam mais o material
  gravado pela metade.
- **Medida travada no servidor.** Material com estoque, receita ou compra não muda de peso para volume ou unidade.
- **Gestor sem PIN.** PIN é só para Produção e Expedição; trocar senha, PIN ou perfil derruba as outras sessões da pessoa.
- **Preço estimado só é confirmado pelo gestor.** Recebimento feito pela equipe (que não vê preço) não tira o selo "estimado".

O Haroldo concordou com todas as recomendações da revisão (11/12/2026). Já feitas na v0.16:

- **Perda prevista na quantidade a produzir.** Calcular pedido mostra "a produzir": 500 pedidos com 3% de perda
  pedem 516 feitos, e o material é calculado para os 516.
- **Fritura.** Parâmetro `custo_fritura_cento` (óleo e gás); com ele preenchido, o produto mostra o preço mínimo
  "entregue frito".
- **Atacadão deixou de ser fornecedor.** Os insumos ficaram sem fornecedor fixo (vão para a lista da equipe) e o
  cadastro do Atacadão foi desativado.

Aprovadas e ainda por fazer:

1. **Pedidos antes da Produção** (ou junto): o plano da semana nasce dos pedidos com data.
2. **Validade dos perecíveis no recebimento** (frango, requeijão, camarão), com alerta de vencimento e uso do mais
   antigo primeiro.
3. **Receita base com histórico**: ao fechar um lote, guardar a cópia do consumo usado.
4. **Recebimento parcial**: hoje fecha a compra; permitir deixar o restante em aberto.
5. **Voz** sempre como atalho, nunca o único caminho (funciona bem no Chrome/Android; no iPad é limitada).
6. **Cópia do backup fora da VPS** e verificação em duas etapas do gestor antes de colocar dados reais.

## Pronto e conferido (etapas 1 a 4)

1. Base: banco, login, três perfis com menus diferentes, auditoria.
2. Cadastros: insumos (foto, códigos de barras, fornecedor fixo, tipo), fornecedores (WhatsApp, insumos vinculados),
   receitas base, produtos (34) e fichas técnicas versionadas com custo e preço mínimo por canal.
3. Estoque e compras: movimentos, valor do estoque, compra rascunho → aprovada → recebida, contagem tocando no item,
   lista impressa, envio por WhatsApp via n8n (testado contra um webhook simulado).
4. Cálculos: lista de material, lista de compras arredondada para a embalagem e separada por fornecedor,
   "Posso produzir" com plano por batelada.

## Dados lançados

- Fichas iniciais dos 34 produtos, 15 receitas base e 29 insumos (`server/src/fichas.ts`). Só a coxinha de frango M
  reproduz o documento; as demais são ponto de partida, a medir na fase 0.
- Preços de 24/11/2026 (`server/src/precos.ts`): 17 coletados no Atacadão Belém Portal da Amazônia e 12 sugeridos,
  marcados como "estimado" até a primeira compra recebida.

## Falta

5. Produção: plano da semana, fila sequencial na tela, etapas da batelada, lote, etiqueta com QR Code.
6. Vendas e entrega (pedido do Haroldo em 11/12/2026: "todo o fluxo de venda e entrega"): cadastro de clientes,
   pedido com data e itens, forma de pagamento e sinal, reserva de lotes, lista de fritura, expedição, e mapa para
   montar a melhor rota de entrega. Só as tabelas existem (`cliente`, `pedido`, `pedido_item`, `pedido_lote`);
   nenhuma tela ou rota foi feita. O cliente já tem endereço e o pedido já tem pagamento, forma (congelado ou frito) e
   situação; faltam no banco a taxa de entrega, o sinal e a localização (latitude e longitude) para o mapa.
7. Registros e perdas.
8. Painel do gestor.

Também pendente: fluxo do n8n; teclado numérico grande na tela para contagem; avanço de etapa por botão físico ou
pedal Bluetooth; código de barras pela câmera; recebimento de compra por leitura; foto nos produtos; consumo mensal
dos itens de apoio; verificação em duas etapas do gestor; reserva de insumos nos cálculos (depende das etapas 5 e 6);
uso sem internet; teste do `docker compose up` em uma VPS real.

## Pendências do Haroldo

- Provedor de WhatsApp do n8n e os celulares que recebem as listas.
- Nome do sistema e da marca (domínio e telas).
- Conferir os 12 preços estimados e medir as fichas na fase 0 (cada ficha medida vira a versão 2).
- Taxas do PagSeguro, comissão do iFood e imposto (parâmetros estão em 0).
- Repositório Git para o código.
- Modelo e tamanho do tablet, para ajustar as telas à resolução dele.
