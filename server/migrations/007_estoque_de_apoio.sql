-- Estoque de apoio: além de ingrediente e embalagem (produção), o item pode ser de higiene e limpeza
-- ou outro material de apoio (EPI, descartáveis, gás). Esses não entram em receita nem em ficha técnica.
alter table insumo drop constraint insumo_tipo_check;
alter table insumo add constraint insumo_tipo_check check (tipo in ('ingrediente','embalagem','higiene','apoio'));
