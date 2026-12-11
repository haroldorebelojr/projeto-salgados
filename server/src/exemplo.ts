/**
 * Dados de EXEMPLO para testar o sistema: o estoque ilustrativo do documento para os insumos
 * da coxinha de frango (com preço inventado só onde não há preço coletado), mais um funcionário de cada perfil.
 * Rode uma vez: `npm run exemplo`. Não use em produção.
 */
import { gerarHash } from './auth.js';
import { migrar, pool, q } from './db.js';
import { semear } from './semente.js';

await migrar();
await semear();

const [{ n }] = await q<{ n: number }>('select count(*)::int as n from movimento_estoque');
if (n > 0) {
  console.log('Já existe movimento de estoque; exemplo não aplicado.');
  await pool.end();
  process.exit(0);
}

const forn = (await q(`insert into fornecedor (nome) values ('Atacado (exemplo)') returning id`))[0].id;

// nome, preço da embalagem (inventado), estoque mínimo, estoque inicial
const exemplo: [string, number, number, number][] = [
  ['Farinha de trigo', 25.0, 5000, 10000],
  ['Leite ou caldo', 5.5, 2000, 2000],
  ['Óleo de soja', 8.0, 900, 900],
  ['Sal', 3.0, 500, 1000],
  ['Peito de frango', 20.0, 2000, 1000],
  ['Requeijão cremoso', 30.0, 500, 0],
  ['Farinha de rosca', 10.0, 1000, 3000],
  ['Caixa para 100 unidades', 100.0, 10, 20],
];
for (const [nome, preco, min, saldo] of exemplo) {
  const [i] = await q(`update insumo set ultimo_preco = case when ultimo_preco = 0 then $2 else ultimo_preco end, estoque_minimo = $3,
     fornecedor_id = coalesce(fornecedor_id, $4) where nome = $1 returning id`, [nome, preco, min, forn]);
  if (saldo > 0) {
    await q(`insert into movimento_estoque (insumo_id, tipo, quantidade, origem) values ($1,'ajuste',$2,'estoque inicial (exemplo)')`, [i.id, saldo]);
  }
}

// Estoque de apoio de exemplo (higiene, limpeza e outros materiais), com preços inventados e marcados como estimativa.
const apoio: [string, string, string, string, number, number, number, number][] = [
  // nome, tipo, unidade, embalagem, quanto vem, preço, mínimo, estoque
  ['Detergente neutro', 'higiene', 'ml', 'galão de 5 L', 5000, 22.0, 2000, 7500],
  ['Água sanitária', 'higiene', 'ml', 'galão de 5 L', 5000, 14.0, 2000, 5000],
  ['Álcool 70%', 'higiene', 'ml', 'frasco de 1 L', 1000, 9.5, 1000, 2000],
  ['Papel toalha interfolha', 'higiene', 'un', 'pacote com 1000 folhas', 1000, 18.0, 500, 1500],
  ['Luva descartável', 'apoio', 'un', 'caixa com 100', 100, 32.0, 100, 250],
  ['Touca descartável', 'apoio', 'un', 'pacote com 100', 100, 15.0, 50, 80],
  ['Gás de cozinha', 'apoio', 'un', 'botijão de 13 kg', 1, 125.0, 1, 2],
];
for (const [nome, tipo, unidade, emb, qtd, preco, min, saldo] of apoio) {
  const [i] = await q(
    `insert into insumo (nome, tipo, unidade, embalagem_nome, embalagem_qtd, ultimo_preco, preco_estimado, estoque_minimo)
     values ($1,$2,$3,$4,$5,$6,true,$7) returning id`, [nome, tipo, unidade, emb, qtd, preco, min]);
  await q(`insert into movimento_estoque (insumo_id, tipo, quantidade, origem) values ($1,'ajuste',$2,'estoque inicial (exemplo)')`, [i.id, saldo]);
}

await q(`insert into usuario (nome, perfil, pin_hash) values ('Produção (exemplo)','producao',$1), ('Expedição (exemplo)','expedicao',$2)`,
  [gerarHash('1111'), gerarHash('2222')]);

console.log('Exemplo criado. PIN da Produção: 1111 · PIN da Expedição: 2222');
await pool.end();
