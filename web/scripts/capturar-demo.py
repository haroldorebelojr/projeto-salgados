"""Gera src/demo-dados.json a partir de um servidor local com os dados de exemplo.
Uso: python3 scripts/capturar-demo.py http://localhost:3000 email-do-gestor senha"""
import json, sys, urllib.request, http.cookiejar
U, email, senha = sys.argv[1] + '/api', sys.argv[2], sys.argv[3]
def sessao(caminho, corpo):
    o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    o.open(urllib.request.Request(U + caminho, json.dumps(corpo).encode(), {'Content-Type': 'application/json'}))
    return lambda c: json.load(o.open(U + c))
g = sessao('/auth/login', {'email': email, 'senha': senha})
equipe = g('/auth/equipe')
por = {u['perfil']: u['id'] for u in equipe}
p = sessao('/auth/pin', {'usuario_id': por['producao'], 'pin': '1111'})
e = sessao('/auth/pin', {'usuario_id': por['expedicao'], 'pin': '2222'})
comum = ['/hoje', '/produtos', '/insumos', '/estoque/insumos', '/estoque/movimentos']
d = {'gestor': {r: g(r) for r in comum + ['/receitas', '/fornecedores', '/compras', '/usuarios', '/parametros', '/custos-mensais']},
     'producao': {r: p(r) for r in comum + ['/receitas', '/fornecedores', '/compras']},
     'expedicao': {r: e(r) for r in comum}, 'equipe': equipe}
json.dump(d, open('src/demo-dados.json', 'w'), ensure_ascii=False)
print('ok', {k: len(v) for k, v in d.items()})
