-- Foto do insumo (uma por insumo), já reduzida pelo navegador. Fica no banco para entrar no backup diário.
create table insumo_foto (
  insumo_id int primary key references insumo on delete cascade,
  tipo text not null check (tipo in ('image/jpeg','image/png','image/webp')),
  dados bytea not null,
  atualizada_em timestamptz not null default now()
);
