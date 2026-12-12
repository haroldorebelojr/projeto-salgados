-- Cliente: inativar e nota de restrição (mau pagador, alérgico não declarado, etc.)
alter table cliente add column ativo boolean not null default true;
alter table cliente add column restricao text not null default '';
