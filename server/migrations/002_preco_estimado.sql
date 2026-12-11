-- Marca o preço que é estimativa (ainda não veio de compra nem de coleta em loja).
alter table insumo add column preco_estimado boolean not null default false;
