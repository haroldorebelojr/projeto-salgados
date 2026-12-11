#!/bin/sh
# Cria atividade de exemplo (compras em três situações e uma contagem) em um servidor local recém-criado com `npm run exemplo`.
# Uso: sh scripts/preparar-exemplo.sh http://localhost:3000 email-do-gestor senha
U="$1/api"; J='Content-Type: application/json'; C=$(mktemp)
curl -s -c "$C" -H "$J" -d "{\"email\":\"$2\",\"senha\":\"$3\"}" "$U/auth/login" >/dev/null
id() { curl -s -b "$C" "$U/insumos" | python3 -c "import sys,json;print(next(i['id'] for i in json.load(sys.stdin) if i['nome']=='$1'))"; }
FR=$(id 'Peito de frango'); RQ=$(id 'Requeijão cremoso'); MU=$(id 'Muçarela'); LE=$(id 'Leite ou caldo'); FT=$(id 'Farinha de trigo'); CE=$(id 'Cebola'); CM=$(id 'Carne moída')
post() { curl -s -b "$C" -H "$J" -d "$2" "$U$1" >/dev/null; }
post /compras/da-lista "{\"itens\":[{\"insumo_id\":$FR,\"embalagens\":5},{\"insumo_id\":$RQ,\"embalagens\":2}]}"
post /compras/1/aprovar '{}'; post /compras/1/receber '{"itens":[]}'
post /compras/da-lista "{\"itens\":[{\"insumo_id\":$MU,\"embalagens\":3},{\"insumo_id\":$LE,\"embalagens\":12},{\"insumo_id\":$CE,\"embalagens\":2},{\"insumo_id\":$CM,\"embalagens\":3}]}"
post /compras/2/aprovar '{}'; post /compras/3/aprovar '{}'
post /compras/da-lista "{\"itens\":[{\"insumo_id\":$FT,\"embalagens\":2}]}"
post /estoque/contagem "{\"itens\":[{\"insumo_id\":$FT,\"contado\":9600}]}"
rm -f "$C"; echo "exemplo preparado"
