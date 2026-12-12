-- Tipo do produto: salgado, bebida ou doce. Permite agrupar no pedido.
alter table produto add column tipo text not null default 'salgado'
  check (tipo in ('salgado','bebida','doce','outro'));
