-- Etapa de preparo do pedido para entrega (separação → fritura → embalagem → pronto)
alter table pedido add column preparo_etapa text
  check (preparo_etapa in ('separando','fritando','embalando','pronto'));
