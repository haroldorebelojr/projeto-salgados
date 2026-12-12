-- Desconto aplicado ao pedido (valor fixo em reais).
alter table pedido add column desconto numeric not null default 0 check (desconto >= 0);
