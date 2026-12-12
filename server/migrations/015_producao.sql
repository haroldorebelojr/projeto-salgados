-- Etapa 5: Produção — freezer com slots, bateladas rastreadas, FEFO, IA de planejamento.

-- Campos de armazenamento no produto
alter table produto add column validade_congelado_dias int not null default 30 check (validade_congelado_dias > 0);
alter table produto add column temperatura_min numeric not null default -18;
alter table produto add column temperatura_max numeric not null default -15;

-- batelada já existe em 001_base; torna plano_id opcional e adiciona campos de rastreabilidade
alter table batelada alter column plano_id drop not null;
alter table batelada add column situacao text not null default 'planejada'
  check (situacao in ('planejada','em_producao','congelada','cancelada'));
alter table batelada add column quantidade_real int check (quantidade_real >= 0);
alter table batelada add column observacao text not null default '';
alter table batelada add column criado_por int references usuario;
alter table batelada add column criado_em timestamptz not null default now();
alter table batelada add column concluido_por int references usuario;
alter table batelada add column concluido_em timestamptz;

-- Zonas do freezer (prateleiras, gavetas, compartimentos)
create table freezer_zona (
  id serial primary key,
  nome text not null,
  descricao text not null default '',
  ordem int not null default 0,
  ativo boolean not null default true
);

-- Posições físicas com capacidade definida (1 lote por slot — imutável após ocupado)
create table freezer_slot (
  id serial primary key,
  zona_id int not null references freezer_zona on delete cascade,
  codigo text not null,
  capacidade int not null check (capacidade > 0),
  descricao text not null default '',
  ativo boolean not null default true,
  unique (zona_id, codigo)
);

-- Ocupação: 1 batelada → 1 slot. Não recebe mais produto depois de criada.
create table slot_ocupacao (
  id serial primary key,
  slot_id int not null references freezer_slot,
  batelada_id int not null references batelada unique,
  produto_id int not null references produto,
  quantidade_inicial int not null check (quantidade_inicial > 0),
  quantidade_atual int not null check (quantidade_atual >= 0),
  produzido_em timestamptz not null default now(),
  validade_dias int not null check (validade_dias > 0),
  situacao text not null default 'ativo'
    check (situacao in ('ativo','consumido','vencido','descartado')),
  descartado_em timestamptz,
  motivo_descarte text not null default '',
  criado_por int not null references usuario,
  criado_em timestamptz not null default now()
);

-- Consumo de insumos por lote (calculado ao concluir, baseado na ficha técnica × real)
create table batelada_insumo (
  id serial primary key,
  batelada_id int not null references batelada on delete cascade,
  insumo_id int not null references insumo,
  quantidade_teorica numeric not null check (quantidade_teorica >= 0),
  unidade text not null
);

-- Histórico de temperatura por zona
create table temperatura_registro (
  id serial primary key,
  zona_id int not null references freezer_zona,
  temperatura numeric not null,
  registrado_por int not null references usuario,
  registrado_em timestamptz not null default now()
);
