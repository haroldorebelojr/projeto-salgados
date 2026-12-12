-- Etapa 6: Vendas e entrega

-- Dados extras do cliente
alter table cliente add column email text not null default '';
alter table cliente add column cpf_cnpj text not null default '';

-- Campos novos no pedido
alter table pedido add column taxa_entrega numeric not null default 0 check (taxa_entrega >= 0);
alter table pedido add column sinal numeric not null default 0 check (sinal >= 0);
alter table pedido add column sinal_forma text not null default ''
  check (sinal_forma in ('', 'pix', 'cartao'));
alter table pedido add column sinal_pago_em timestamptz;
alter table pedido add column lat numeric;
alter table pedido add column lng numeric;

-- Descrição comercial do produto (exibida no cartão enviado ao cliente)
alter table produto add column descricao text not null default '';

-- Foto do produto (mesmo padrão da foto do insumo)
create table produto_foto (
  produto_id int primary key references produto on delete cascade,
  tipo text not null,
  dados bytea not null,
  atualizada_em timestamptz not null default now()
);
