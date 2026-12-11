-- Custos do mês, item por item (energia, internet, aluguel, salários…). A soma é rateada pelo peso produzido
-- e entra no preço mínimo de cada produto. Substitui os dois parâmetros de valor único da versão 0.15.
create table custo_mensal (
  id serial primary key,
  nome text not null unique,
  tipo text not null default 'fixo' check (tipo in ('fixo','mao_de_obra')),
  valor numeric(12,2) not null default 0 check (valor >= 0),
  ativo boolean not null default true
);
insert into custo_mensal (nome, tipo) values
  ('Aluguel', 'fixo'), ('Energia elétrica', 'fixo'), ('Água', 'fixo'), ('Internet e telefone', 'fixo'),
  ('Gás', 'fixo'), ('Manutenção das máquinas', 'fixo'), ('Contador', 'fixo'), ('Sistema e hospedagem (VPS)', 'fixo'),
  ('Salários e encargos', 'mao_de_obra'), ('Pró-labore', 'mao_de_obra');
insert into custo_mensal (nome, tipo, valor)
  select 'Outros custos fixos', 'fixo', valor::numeric from parametro where chave = 'custos_fixos_mes' and valor ~ '^[0-9.]+$' and valor::numeric > 0;
insert into custo_mensal (nome, tipo, valor)
  select 'Outra mão de obra', 'mao_de_obra', valor::numeric from parametro where chave = 'mao_de_obra_mes' and valor ~ '^[0-9.]+$' and valor::numeric > 0;
delete from parametro where chave in ('custos_fixos_mes', 'mao_de_obra_mes');

-- O Atacadão é o supermercado onde a equipe compra, não um fornecedor que recebe pedido por WhatsApp:
-- os insumos voltam a ficar sem fornecedor fixo e entram na lista da equipe.
update insumo set fornecedor_id = null where fornecedor_id in (select id from fornecedor where nome like 'Atacadão%');
update fornecedor set ativo = false where nome like 'Atacadão%';
