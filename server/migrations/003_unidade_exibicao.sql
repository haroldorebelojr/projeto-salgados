-- A quantidade continua gravada em g, ml ou un. Estas colunas só lembram em que unidade a pessoa digitou
-- (g ou kg, ml ou L), para a tela mostrar do mesmo jeito.
alter table receita_base add column rendimento_exibicao text check (rendimento_exibicao in ('g','kg'));
alter table receita_base_item add column unidade_exibicao text check (unidade_exibicao in ('g','kg','ml','L'));
alter table ficha_item add column unidade_exibicao text check (unidade_exibicao in ('g','kg','ml','L'));
