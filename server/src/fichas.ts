/**
 * Fichas técnicas iniciais dos 34 produtos do catálogo.
 *
 * De onde vêm os números:
 *  - [W]  Workshop Salgadeiros Compacta: massa base (1 kg farinha, 1,6 L líquido, 170 ml óleo, 40 g sal).
 *  - [E]  E-book de Receitas Compacta 2022/23: massa com batata em flocos (enroladinho), croquete de carne,
 *         quibe, bolinho de bacalhau, massa de empada; recheio de queijo (1 kg de muçarela : 1 kg de requeijão).
 *  - [D]  Documento do projeto: ficha da coxinha de frango M (14 g massa, 6 g recheio, 2 g rosca, 350/batelada)
 *         e recheio de frango (3,5 kg de peito + 600 g de requeijão, rende 3,0 kg).
 *  - [P]  Proposta, sem fonte: demais recheios, rendimentos e gramas por unidade dos outros tamanhos.
 *
 * Tudo que não é [D] é ponto de partida: medir na fase 0 e salvar a ficha medida como nova versão.
 * Temperos "a gosto" dos livros não entram (sem quantidade). Preços entram zerados: vêm da primeira compra.
 */
import type pg from 'pg';

type Un = 'g' | 'ml' | 'un';
// nome, unidade, embalagem de compra, quanto vem na embalagem, alergênico, tipo
const INSUMOS: [string, Un, string, number, string, ('ingrediente' | 'embalagem')?][] = [
  ['Farinha de trigo', 'g', 'saco de 5 kg', 5000, 'glúten'],
  ['Leite ou caldo', 'ml', 'caixa de 1 L', 1000, 'leite'],
  ['Óleo de soja', 'ml', 'garrafa de 900 ml', 900, ''],
  ['Sal', 'g', 'pacote de 1 kg', 1000, ''],
  ['Farinha de rosca', 'g', 'pacote de 1 kg', 1000, 'glúten'],
  ['Peito de frango', 'g', 'pacote de 1 kg', 1000, ''],
  ['Requeijão cremoso', 'g', 'embalagem de 1 kg', 1000, 'leite'],
  ['Muçarela', 'g', 'kg', 1000, 'leite'],
  ['Presunto', 'g', 'kg', 1000, ''],
  ['Carne moída', 'g', 'kg', 1000, ''],
  ['Salsicha tipo hot dog', 'g', 'pacote de 1 kg', 1000, ''],
  ['Purê de batata em flocos', 'g', 'pacote de 1 kg', 1000, ''],
  ['Trigo para quibe', 'g', 'pacote de 500 g', 500, 'glúten'],
  ['Cebola', 'g', 'kg', 1000, ''],
  ['Ovo', 'un', 'cartela com 30', 30, 'ovo'],
  ['Bacalhau desfiado', 'g', 'kg', 1000, 'peixe'],
  ['Margarina (60% de lipídios ou mais)', 'g', 'pote de 1 kg', 1000, 'leite'],
  ['Gordura vegetal hidrogenada', 'g', 'pote de 1 kg', 1000, ''],
  ['Refrigerante de guaraná', 'ml', 'garrafa de 2 L', 2000, ''],
  ['Molho de tomate', 'g', 'sachê de 300 g', 300, ''],
  ['Orégano', 'g', 'pacote de 50 g', 50, ''],
  ['Camarão descascado', 'g', 'kg', 1000, 'crustáceos'],
  ['Carne de caranguejo', 'g', 'kg', 1000, 'crustáceos'],
  ['Pato', 'g', 'kg', 1000, ''],
  ['Tucupi', 'ml', 'garrafa de 1 L', 1000, ''],
  ['Jambu', 'g', 'kg', 1000, ''],
  ['Queijo do Marajó', 'g', 'kg', 1000, 'leite'],
  ['Caixa para 100 unidades', 'un', 'pacote com 50', 50, '', 'embalagem'],
  ['Saquinho de papel individual', 'un', 'pacote com 100', 100, '', 'embalagem'],
];

// nome, tipo, rendimento (g), origem, ingredientes
const RECEITAS: [string, 'massa' | 'recheio', number, string, [string, number][]][] = [
  ['Massa base', 'massa', 2800, 'Workshop Compacta. Líquido, óleo e sal na masseira; ao ferver, a farinha; cozinhar 5 minutos.',
    [['Farinha de trigo', 1000], ['Leite ou caldo', 1600], ['Óleo de soja', 170], ['Sal', 40]]],
  ['Massa com batata em flocos', 'massa', 2850, 'E-book Compacta (enroladinho). Cozinhar 10 minutos, até descolar da masseira. Rendimento a medir.',
    [['Farinha de trigo', 900], ['Purê de batata em flocos', 100], ['Leite ou caldo', 1700], ['Óleo de soja', 150], ['Sal', 40]]],
  ['Massa de croquete de carne', 'massa', 3800, 'E-book Compacta. Refogar a carne antes; a carne vai na massa, sem recheio. Temperos a gosto fora da ficha. Rendimento a medir.',
    [['Farinha de trigo', 1000], ['Carne moída', 1000], ['Leite ou caldo', 1800], ['Óleo de soja', 140], ['Sal', 40]]],
  ['Massa de quibe', 'massa', 4000, 'E-book Compacta. Hidratar o trigo em 1,5 L de água por 3 horas e sovar tudo na masseira. Hortelã a gosto. Rendimento a medir.',
    [['Trigo para quibe', 1000], ['Carne moída', 1000], ['Óleo de soja', 50], ['Sal', 40], ['Cebola', 200], ['Ovo', 2], ['Farinha de trigo', 200]]],
  ['Massa de bolinho de bacalhau', 'massa', 3100, 'E-book Compacta. O bacalhau vai na massa, sem recheio. Esfriar bem antes de modelar. Rendimento a medir.',
    [['Bacalhau desfiado', 2000], ['Purê de batata em flocos', 200], ['Leite ou caldo', 350], ['Óleo de soja', 75], ['Sal', 80], ['Cebola', 500]]],
  ['Massa de empada', 'massa', 1650, 'E-book Compacta. Refrigerar por 4 horas e misturar de novo antes de usar. Rendimento a medir.',
    [['Farinha de trigo', 1000], ['Margarina (60% de lipídios ou mais)', 250], ['Gordura vegetal hidrogenada', 160], ['Sal', 15], ['Refrigerante de guaraná', 250]]],
  ['Recheio de frango', 'recheio', 3000, 'Documento do projeto. Frango cozido, processado e seco, com o requeijão como liga. Feito na véspera e resfriado.',
    [['Peito de frango', 3500], ['Requeijão cremoso', 600]]],
  ['Recheio de frango com requeijão', 'recheio', 3600, 'Proposta. Mais requeijão que o recheio padrão. Proporção e rendimento a medir.',
    [['Peito de frango', 3000], ['Requeijão cremoso', 1500]]],
  ['Recheio de queijo', 'recheio', 2000, 'E-book Compacta: 1 kg de muçarela processada para 1 kg de requeijão.',
    [['Muçarela', 1000], ['Requeijão cremoso', 1000]]],
  ['Recheio de presunto e queijo', 'recheio', 2500, 'Proposta. Frios processados com requeijão como liga. Proporção a medir.',
    [['Presunto', 1000], ['Muçarela', 1000], ['Requeijão cremoso', 500]]],
  ['Recheio de pizza', 'recheio', 1800, 'Proposta. Proporção a medir.',
    [['Muçarela', 1000], ['Presunto', 500], ['Molho de tomate', 300], ['Orégano', 10]]],
  ['Recheio de camarão', 'recheio', 2200, 'Proposta. Camarão refogado e seco, com requeijão como liga. Proporção e rendimento a medir.',
    [['Camarão descascado', 2000], ['Requeijão cremoso', 500], ['Cebola', 200]]],
  ['Recheio de caranguejo', 'recheio', 2500, 'Proposta. Proporção e rendimento a medir.',
    [['Carne de caranguejo', 2000], ['Requeijão cremoso', 400], ['Cebola', 200]]],
  ['Recheio de pato no tucupi com jambu', 'recheio', 2000, 'Proposta. Pato cozido no tucupi, desfiado e seco; jambu picado. Proporção e rendimento a medir.',
    [['Pato', 2500], ['Tucupi', 500], ['Jambu', 300], ['Requeijão cremoso', 300]]],
  ['Recheio de queijo do Marajó', 'recheio', 2000, 'Proposta. Proporção a medir.',
    [['Queijo do Marajó', 1500], ['Requeijão cremoso', 500]]],
];

// Gramas por unidade em cada tamanho. M recheado vem do documento; P e G mantêm a proporção 70/30.
const RECHEADO = { P: { massa: 8.4, recheio: 3.6, rosca: 1.5, batelada: 580 }, M: { massa: 14, recheio: 6, rosca: 2, batelada: 350 }, G: { massa: 70, recheio: 30, rosca: 6, batelada: 70 } };
// Massa única (a carne ou o peixe já vai na massa): o peso todo é massa.
const SO_MASSA = { P: { massa: 12, rosca: 1.5, batelada: 415 }, M: { massa: 20, rosca: 2, batelada: 250 }, G: { massa: 100, rosca: 6, batelada: 50 } };
// Empada: assada, sem empanamento.
const EMPADA = { M: { massa: 13, recheio: 7, batelada: 380 }, G: { massa: 60, recheio: 40, batelada: 80 } };
// Enroladinho: massa em volta de um pedaço de salsicha.
const ENROLADO = { M: { massa: 14, salsicha: 6, rosca: 2, batelada: 350 }, G: { massa: 60, salsicha: 40, rosca: 6, batelada: 80 } };

type Modelo = { tipo: 'recheado'; massa: string; recheio: string } | { tipo: 'so-massa'; massa: string; empana: boolean }
  | { tipo: 'empada'; recheio: string } | { tipo: 'enrolado' };

const PRODUTOS: Record<string, Modelo> = {
  'Coxinha de frango': { tipo: 'recheado', massa: 'Massa base', recheio: 'Recheio de frango' },
  'Bolinha de queijo': { tipo: 'recheado', massa: 'Massa base', recheio: 'Recheio de queijo' },
  'Risole de presunto e queijo': { tipo: 'recheado', massa: 'Massa base', recheio: 'Recheio de presunto e queijo' },
  'Croquete de carne': { tipo: 'so-massa', massa: 'Massa de croquete de carne', empana: true },
  'Enroladinho de salsicha': { tipo: 'enrolado' },
  'Quibe tradicional': { tipo: 'so-massa', massa: 'Massa de quibe', empana: false },
  'Travesseirinho de pizza': { tipo: 'recheado', massa: 'Massa base', recheio: 'Recheio de pizza' },
  'Empada de frango': { tipo: 'empada', recheio: 'Recheio de frango' },
  'Empada de camarão': { tipo: 'empada', recheio: 'Recheio de camarão' },
  'Coxinha de frango com requeijão cremoso': { tipo: 'recheado', massa: 'Massa base', recheio: 'Recheio de frango com requeijão' },
  'Risole de camarão': { tipo: 'recheado', massa: 'Massa base', recheio: 'Recheio de camarão' },
  'Coxinha de caranguejo': { tipo: 'recheado', massa: 'Massa base', recheio: 'Recheio de caranguejo' },
  'Bolinho de bacalhau': { tipo: 'so-massa', massa: 'Massa de bolinho de bacalhau', empana: true },
  'Coxinha de pato no tucupi com jambu': { tipo: 'recheado', massa: 'Massa base', recheio: 'Recheio de pato no tucupi com jambu' },
  'Bolinha de queijo do Marajó': { tipo: 'recheado', massa: 'Massa base', recheio: 'Recheio de queijo do Marajó' },
};

const MEDIDA = 'Coxinha de frango'; // única ficha que reproduz o documento; as demais são ponto de partida

/** Lança insumos, receitas base e uma ficha (versão 1) para cada produto que ainda não tem. Roda uma vez. */
export async function lancarFichas(c: pg.PoolClient) {
  const feito = await c.query(`select 1 from parametro where chave = 'fichas_iniciais'`);
  if (feito.rowCount) return false;

  const insumo: Record<string, number> = {};
  for (const [nome, unidade, emb, qtd, alerg, tipo] of INSUMOS) {
    await c.query(
      `insert into insumo (nome, tipo, unidade, embalagem_nome, embalagem_qtd, alergenico) values ($1,$2,$3,$4,$5,$6)
       on conflict (nome) do nothing`, [nome, tipo ?? 'ingrediente', unidade, emb, qtd, alerg]);
    insumo[nome] = (await c.query('select id from insumo where nome = $1', [nome])).rows[0].id;
  }

  const receita: Record<string, number> = {};
  for (const [nome, tipo, rendimento, preparo, itens] of RECEITAS) {
    const ja = await c.query('select id from receita_base where nome = $1', [nome]);
    if (ja.rowCount) { receita[nome] = ja.rows[0].id; continue; }
    const r = await c.query(`insert into receita_base (nome, tipo, rendimento_g, modo_preparo) values ($1,$2,$3,$4) returning id`,
      [nome, tipo, rendimento, preparo]);
    receita[nome] = r.rows[0].id;
    for (const [ins, qtd] of itens) {
      await c.query('insert into receita_base_item (receita_id, insumo_id, quantidade) values ($1,$2,$3)', [receita[nome], insumo[ins], qtd]);
    }
  }

  const produtos = await c.query(
    `select p.id, p.nome, p.tamanho from produto p
     where not exists (select 1 from ficha_tecnica f where f.produto_id = p.id) order by p.id`);
  let n = 0;
  for (const p of produtos.rows as { id: number; nome: string; tamanho: 'P' | 'M' | 'G' }[]) {
    const m = PRODUTOS[p.nome];
    if (!m) continue;
    const linhas: [string, 'r' | 'i', string, number][] = []; // papel, receita ou insumo, nome, quantidade por unidade
    let batelada = 0;
    if (m.tipo === 'recheado') {
      const t = RECHEADO[p.tamanho];
      linhas.push(['massa', 'r', m.massa, t.massa], ['recheio', 'r', m.recheio, t.recheio], ['empanamento', 'i', 'Farinha de rosca', t.rosca]);
      batelada = t.batelada;
    } else if (m.tipo === 'so-massa') {
      const t = SO_MASSA[p.tamanho];
      linhas.push(['massa', 'r', m.massa, t.massa]);
      if (m.empana) linhas.push(['empanamento', 'i', 'Farinha de rosca', t.rosca]);
      batelada = t.batelada;
    } else if (m.tipo === 'empada') {
      const t = EMPADA[p.tamanho as 'M' | 'G'];
      if (!t) continue;
      linhas.push(['massa', 'r', 'Massa de empada', t.massa], ['recheio', 'r', m.recheio, t.recheio]);
      batelada = t.batelada;
    } else {
      const t = ENROLADO[p.tamanho as 'M' | 'G'];
      if (!t) continue;
      linhas.push(['massa', 'r', 'Massa com batata em flocos', t.massa], ['recheio', 'i', 'Salsicha tipo hot dog', t.salsicha],
        ['empanamento', 'i', 'Farinha de rosca', t.rosca]);
      batelada = t.batelada;
    }
    // Embalagem: P e M em caixa de 100; G em saquinho individual.
    linhas.push(p.tamanho === 'G' ? ['embalagem', 'i', 'Saquinho de papel individual', 1] : ['embalagem', 'i', 'Caixa para 100 unidades', 0.01]);

    const obs = p.nome === MEDIDA && p.tamanho === 'M'
      ? 'Ficha ilustrativa do documento do projeto. Conferir na fase 0.'
      : 'Ficha inicial (receitas Compacta + proposta). Medir na fase 0: pesar 10 unidades e contar a batelada.';
    const f = await c.query(
      `insert into ficha_tecnica (produto_id, versao, unidades_por_batelada, perda_prevista_pct, observacao) values ($1, 1, $2, 3, $3) returning id`,
      [p.id, batelada, obs]);
    for (const [papel, origem, nome, qtd] of linhas) {
      await c.query(
        `insert into ficha_item (ficha_id, papel, receita_id, insumo_id, quantidade_por_unidade) values ($1,$2,$3,$4,$5)`,
        [f.rows[0].id, papel, origem === 'r' ? receita[nome] : null, origem === 'i' ? insumo[nome] : null, qtd]);
    }
    n++;
  }

  await c.query(`insert into parametro (chave, valor, descricao) values ('fichas_iniciais', $1, 'Controle interno: fichas iniciais já lançadas (não alterar)')`,
    [new Date().toISOString().slice(0, 10)]);
  console.log(`fichas técnicas iniciais lançadas: ${n} produtos, ${RECEITAS.length} receitas base, ${INSUMOS.length} insumos`);
  return true;
}
