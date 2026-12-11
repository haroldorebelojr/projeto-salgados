-- Baixa manual do estoque: o que foi usado (principalmente material de apoio, que não passa por ficha técnica).
-- A perda continua sendo o tipo 'perda' e também vai para a tabela perda, com motivo e valor.
alter table movimento_estoque drop constraint movimento_estoque_tipo_check;
alter table movimento_estoque add constraint movimento_estoque_tipo_check
  check (tipo in ('compra','producao','expedicao','perda','ajuste','uso'));

-- Gestor vê preços e custos: entra só com e-mail e senha. PIN curto fica para a equipe.
update usuario set pin_hash = null where perfil = 'gestor';
