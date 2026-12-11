-- Projeto Salgados — esquema inicial (16 cadastros + sessão e auditoria)
-- Padrões: pesos em gramas (g), volumes em mililitros (ml), contagem em unidades (un).

create table usuario (
  id serial primary key,
  nome text not null,
  perfil text not null check (perfil in ('gestor','producao','expedicao')),
  email text unique,
  senha_hash text,
  pin_hash text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table sessao (
  token text primary key,
  usuario_id int not null references usuario on delete cascade,
  expira_em timestamptz not null
);

create table parametro (
  chave text primary key,
  valor text not null,
  descricao text not null default ''
);

create table fornecedor (
  id serial primary key,
  nome text not null,
  contato text not null default '',
  prazo_entrega_dias int not null default 0,
  ativo boolean not null default true
);

-- Inclui embalagens. ultimo_preco é o preço de UMA embalagem de compra.
create table insumo (
  id serial primary key,
  nome text not null unique,
  tipo text not null default 'ingrediente' check (tipo in ('ingrediente','embalagem')),
  unidade text not null check (unidade in ('g','ml','un')),
  embalagem_nome text not null default '',
  embalagem_qtd numeric not null check (embalagem_qtd > 0),
  fornecedor_id int references fornecedor,
  ultimo_preco numeric not null default 0 check (ultimo_preco >= 0),
  estoque_minimo numeric not null default 0,
  alergenico text not null default '',
  ativo boolean not null default true
);

-- Massa e recheios. rendimento_g é o peso MEDIDO depois de pronta.
create table receita_base (
  id serial primary key,
  nome text not null unique,
  tipo text not null default 'recheio' check (tipo in ('massa','recheio','outro')),
  rendimento_g numeric not null check (rendimento_g > 0),
  modo_preparo text not null default '',
  ativo boolean not null default true
);

create table receita_base_item (
  receita_id int not null references receita_base on delete cascade,
  insumo_id int not null references insumo,
  quantidade numeric not null check (quantidade > 0),
  primary key (receita_id, insumo_id)
);

-- Um registro por sabor e tamanho.
create table produto (
  id serial primary key,
  nome text not null,
  categoria text not null check (categoria in ('padrao','nobre')),
  tamanho text not null check (tamanho in ('P','M','G')),
  peso_g numeric not null,
  formato text not null,
  bico int,
  validade_dias int not null default 90,
  alergenico boolean not null default false,
  ordem_recheio int not null default 5,
  codigo text not null,
  ativo boolean not null default true,
  unique (nome, tamanho)
);

-- Guarda versões; a anterior nunca é apagada.
create table ficha_tecnica (
  id serial primary key,
  produto_id int not null references produto,
  versao int not null,
  vigente boolean not null default true,
  unidades_por_batelada int not null check (unidades_por_batelada > 0),
  perda_prevista_pct numeric not null default 3,
  observacao text not null default '',
  criado_em timestamptz not null default now(),
  criado_por int references usuario,
  unique (produto_id, versao)
);
create unique index ficha_vigente_unica on ficha_tecnica (produto_id) where vigente;

-- Cada linha aponta para uma receita base (gramas por unidade) OU para um insumo direto.
create table ficha_item (
  id serial primary key,
  ficha_id int not null references ficha_tecnica on delete cascade,
  papel text not null check (papel in ('massa','recheio','empanamento','embalagem','outro')),
  receita_id int references receita_base,
  insumo_id int references insumo,
  quantidade_por_unidade numeric not null check (quantidade_por_unidade > 0),
  check ((receita_id is null) <> (insumo_id is null))
);

create table compra (
  id serial primary key,
  fornecedor_id int references fornecedor,
  data date not null default current_date,
  situacao text not null default 'rascunho' check (situacao in ('rascunho','aprovada','recebida','cancelada')),
  observacao text not null default '',
  criado_por int references usuario,
  criado_em timestamptz not null default now(),
  recebida_em timestamptz,
  recebida_por int references usuario
);

create table compra_item (
  id serial primary key,
  compra_id int not null references compra on delete cascade,
  insumo_id int not null references insumo,
  embalagens numeric not null check (embalagens > 0),
  preco_embalagem numeric not null default 0 check (preco_embalagem >= 0),
  embalagens_recebidas numeric
);

create table plano_producao (
  id serial primary key,
  semana date not null unique,
  situacao text not null default 'proposto' check (situacao in ('proposto','aprovado','concluido')),
  criado_em timestamptz not null default now(),
  aprovado_por int references usuario
);

create table batelada (
  id serial primary key,
  plano_id int not null references plano_producao on delete cascade,
  produto_id int not null references produto,
  dia date not null,
  ordem int not null default 0,
  etapa text not null default 'a_fazer' check (etapa in ('a_fazer','massa_pronta','modelada','congelando','lote_fechado')),
  unidades_previstas int not null,
  iniciada_em timestamptz,
  etapa_em timestamptz
);

create table lote (
  id serial primary key,
  codigo text not null unique,
  produto_id int not null references produto,
  batelada_id int references batelada,
  quantidade int not null check (quantidade >= 0),
  saldo int not null check (saldo >= 0),
  fabricacao date not null default current_date,
  validade date not null,
  situacao text not null default 'disponivel' check (situacao in ('disponivel','bloqueado','esgotado','vencido'))
);

-- O estoque só muda por movimento. quantidade tem sinal (+ entra, − sai).
create table movimento_estoque (
  id bigserial primary key,
  insumo_id int references insumo,
  lote_id int references lote,
  tipo text not null check (tipo in ('compra','producao','expedicao','perda','ajuste')),
  quantidade numeric not null,
  origem text not null default '',
  usuario_id int references usuario,
  criado_em timestamptz not null default now(),
  check ((insumo_id is null) <> (lote_id is null))
);
create index movimento_insumo on movimento_estoque (insumo_id);
create index movimento_lote on movimento_estoque (lote_id);

create table cliente (
  id serial primary key,
  nome text not null,
  whatsapp text not null default '',
  endereco text not null default '',
  origem text not null default ''
);

create table pedido (
  id serial primary key,
  cliente_id int references cliente,
  canal text not null default 'direto' check (canal in ('direto','site','ifood','whatsapp')),
  entrega_em timestamptz not null,
  forma text not null check (forma in ('congelado','frito')),
  pagamento text not null default '',
  pago_em timestamptz,
  situacao text not null default 'aguardando_pagamento'
    check (situacao in ('aguardando_pagamento','confirmado','em_preparo','expedido','cancelado')),
  valor_total numeric not null default 0,
  observacao text not null default '',
  criado_por int references usuario,
  criado_em timestamptz not null default now()
);

create table pedido_item (
  id serial primary key,
  pedido_id int not null references pedido on delete cascade,
  produto_id int not null references produto,
  quantidade int not null check (quantidade > 0),
  preco_unitario numeric not null default 0
);

create table pedido_lote (
  pedido_item_id int not null references pedido_item on delete cascade,
  lote_id int not null references lote,
  quantidade int not null check (quantidade > 0),
  primary key (pedido_item_id, lote_id)
);

create table perda (
  id serial primary key,
  etapa text not null,
  insumo_id int references insumo,
  produto_id int references produto,
  lote_id int references lote,
  quantidade numeric not null check (quantidade > 0),
  motivo text not null,
  evitavel boolean not null default true,
  valor numeric not null default 0,
  foto text,
  usuario_id int references usuario,
  criado_em timestamptz not null default now()
);

create table registro_sanitario (
  id serial primary key,
  tipo text not null check (tipo in ('temperatura','limpeza','teste_fritura','recebimento')),
  equipamento text not null default '',
  valor text not null default '',
  observacao text not null default '',
  usuario_id int references usuario,
  criado_em timestamptz not null default now()
);

-- Histórico de quem alterou o quê.
create table auditoria (
  id bigserial primary key,
  usuario_id int references usuario,
  acao text not null,
  entidade text not null,
  entidade_id text,
  dados jsonb,
  criado_em timestamptz not null default now()
);
