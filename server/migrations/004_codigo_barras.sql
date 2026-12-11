-- Código de barras (EAN) do produto comprado. O insumo é genérico ("Farinha de trigo");
-- cada marca ou embalagem tem o seu código, então um insumo pode ter vários.
create table insumo_codigo (
  codigo text primary key check (codigo ~ '^[0-9]{8,14}$'),
  insumo_id int not null references insumo on delete cascade
);
create index insumo_codigo_insumo on insumo_codigo (insumo_id);
