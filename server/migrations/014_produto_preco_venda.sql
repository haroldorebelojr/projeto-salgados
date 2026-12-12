-- Preço de venda praticado por cento de unidades (definido pelo gestor).
-- Se nulo, o pedido usa o preço mínimo calculado pela ficha técnica.
alter table produto add column preco_venda_cento numeric check (preco_venda_cento > 0);
