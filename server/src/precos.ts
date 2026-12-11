/**
 * Preços iniciais dos insumos, coletados em 24/11/2026 no catálogo online do Atacadão,
 * com a loja "Belém Portal da Amazônia" (R. Arsenal, 380, Cidade Velha) selecionada.
 * Preço de UMA embalagem na compra avulsa; vários itens têm desconto de atacado a partir de N unidades
 * (anotado ao lado). A cada compra recebida o sistema substitui o preço pelo que foi pago.
 * Insumos fora desta lista não apareceram no catálogo online e seguem sem preço.
 */
import type pg from 'pg';


// insumo, embalagem de compra, quanto vem na embalagem, preço (R$)
const PRECOS: [string, string, number, number][] = [
  ['Farinha de trigo', 'saco de 5 kg (Dona Maria Pastel)', 5000, 21.99],
  ['Leite ou caldo', 'caixa de 1 L (Italac integral)', 1000, 6.49],          // 6,35 a partir de 12
  ['Óleo de soja', 'garrafa de 900 ml (Soya)', 900, 8.99],                   // 8,59 a partir de 5
  ['Sal', 'pacote de 1 kg (Pop refinado)', 1000, 1.65],                      // 1,55 a partir de 10
  ['Peito de frango', 'pacote de 1 kg (filé Lar congelado)', 1000, 16.90],
  ['Requeijão cremoso', 'bisnaga de 1,5 kg (Roseli)', 1500, 59.90],          // 52,90 a partir de 10
  ['Muçarela', 'pacote de 1 kg fatiado (Ipanema)', 1000, 69.90],
  ['Presunto', 'pacote de 500 g fatiado (Frimesa cozido)', 500, 18.99],      // 18,59 a partir de 3
  ['Salsicha tipo hot dog', 'pacote de 3 kg (Sadia congelada)', 3000, 54.90], // 49,50 a partir de 4
  ['Purê de batata em flocos', 'pacote de 800 g (Qualimax)', 800, 49.90],
  ['Ovo', 'cartela com 30 (branco grande)', 30, 16.29],
  ['Margarina (60% de lipídios ou mais)', 'pote de 1 kg (Qualy com sal)', 1000, 23.90], // 22,90 a partir de 3
  ['Refrigerante de guaraná', 'garrafa de 2 L (Bulnez)', 2000, 4.29],        // 4,19 a partir de 6
  ['Molho de tomate', 'sachê de 300 g (Tomadoro)', 300, 1.50],
  ['Orégano', 'pacote de 50 g (Temperá)', 50, 4.99],                         // 4,79 a partir de 5
  ['Camarão descascado', 'pacote de 400 g (Costa Sul IQF)', 400, 39.99],
  ['Tucupi', "garrafa de 1 L (Pai D'égua)", 1000, 5.90],
];

/**
 * Preços SUGERIDOS para os insumos que o catálogo online não trouxe. São estimativas de 24/11/2026,
 * gravadas com preco_estimado = true; a primeira compra recebida troca pelo valor real e tira a marca.
 * Base de cada valor:
 *  - Farinha de rosca: atacado online a R$ 9,59/kg (Ibérica Comércio) e R$ 6,99/kg no Atacadão de SP.
 *  - Carne moída: Dieese/PA apurou R$ 46,76/kg de carne bovina de primeira em Belém (set/2026); moída de segunda fica abaixo.
 *  - Trigo para quibe: de R$ 5,27 (tabela de preços da Prefeitura do Rio) a R$ 9,89 (Mercado Livre) o pacote de 500 g.
 *  - Bacalhau desfiado: de R$ 120,50 a R$ 159,80/kg em pesquisa de preços de pescados (Jataí/GO, mar/2026).
 *  - Carne de caranguejo: massa de R$ 70 a R$ 80/kg nas feiras de Belém (Diário do Pará, Quaresma de 2026).
 *  - Caixa para 100 unidades: pacote com 50 a R$ 112,32 (Maisbox Embalagens).
 *  - Cebola, gordura vegetal, pato, jambu, queijo do Marajó e saquinho de papel: sem fonte encontrada; ordem de grandeza.
 */
// insumo, embalagem de compra, quanto vem na embalagem, preço sugerido (R$)
const SUGERIDOS: [string, string, number, number][] = [
  ['Farinha de rosca', 'pacote de 1 kg', 1000, 9.00],
  ['Carne moída', 'kg', 1000, 40.00],
  ['Trigo para quibe', 'pacote de 500 g', 500, 7.00],
  ['Cebola', 'kg', 1000, 6.00],
  ['Bacalhau desfiado', 'kg', 1000, 130.00],
  ['Gordura vegetal hidrogenada', 'pote de 1 kg', 1000, 18.00],
  ['Carne de caranguejo', 'kg', 1000, 75.00],
  ['Pato', 'kg', 1000, 35.00],
  ['Jambu', 'kg', 1000, 20.00],
  ['Queijo do Marajó', 'kg', 1000, 70.00],
  ['Caixa para 100 unidades', 'pacote com 50', 50, 112.32],
  ['Saquinho de papel individual', 'pacote com 100', 100, 10.00],
];

/** Aplica as sugestões uma única vez, e só em insumo que ainda está sem preço. */
export async function lancarSugeridos(c: pg.PoolClient) {
  const feito = await c.query(`select 1 from parametro where chave = 'precos_sugeridos'`);
  if (feito.rowCount) return;
  let n = 0;
  for (const [nome, emb, qtd, preco] of SUGERIDOS) {
    const r = await c.query(
      `update insumo set embalagem_nome = $2, embalagem_qtd = $3, ultimo_preco = $4, preco_estimado = true
       where nome = $1 and ultimo_preco = 0`, [nome, emb, qtd, preco]);
    n += r.rowCount ?? 0;
  }
  await c.query(`insert into parametro (chave, valor, descricao) values ('precos_sugeridos', '2026-11-24', 'Controle interno: preços sugeridos já lançados (não alterar)')`);
  console.log(`preços sugeridos (estimativa) lançados em ${n} insumos`);
}

/** Aplica os preços uma única vez, e só em insumo que ainda está sem preço. */
export async function lancarPrecos(c: pg.PoolClient) {
  const feito = await c.query(`select 1 from parametro where chave = 'precos_iniciais'`);
  if (feito.rowCount) return;
  // O Atacadão é onde a equipe compra, não fornecedor fixo: os insumos ficam sem fornecedor e vão para a lista da equipe.
  let n = 0;
  for (const [nome, emb, qtd, preco] of PRECOS) {
    const r = await c.query(
      `update insumo set embalagem_nome = $2, embalagem_qtd = $3, ultimo_preco = $4
       where nome = $1 and ultimo_preco = 0`, [nome, emb, qtd, preco]);
    n += r.rowCount ?? 0;
  }
  // Códigos de barras que o próprio catálogo informou para os produtos encontrados.
  for (const [nome, codigo] of [['Requeijão cremoso', '7896825401008'], ['Óleo de soja', '7891107101621']]) {
    await c.query(`insert into insumo_codigo (codigo, insumo_id) select $2, id from insumo where nome = $1 on conflict do nothing`, [nome, codigo]);
  }
  await c.query(`insert into parametro (chave, valor, descricao) values ('precos_iniciais', '2026-11-24', 'Controle interno: preços iniciais já lançados (não alterar)')`);
  console.log(`preços iniciais lançados em ${n} insumos (Atacadão Belém, 24/11/2026)`);
}
