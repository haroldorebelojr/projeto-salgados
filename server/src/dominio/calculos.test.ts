// Os sete casos de teste da aba "Definição do sistema", seção 6.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  type Ficha, type Insumo, type Receita,
  custoComPerda, custoIndireto, listaCompras, listaMaterial, ordenarFila, possoProduzir, precoMinimo, rendimentoPct, reservarLotes,
} from './calculos.js';

const FARINHA = 1, LIQUIDO = 2, OLEO = 3, SAL = 4, FRANGO = 5, REQUEIJAO = 6, ROSCA = 7, CAIXA = 8;
const ins = (id: number, nome: string, unidade: Insumo['unidade'], embalagemQtd: number, embalagemNome: string): [number, Insumo] =>
  [id, { id, nome, unidade, embalagemQtd, embalagemNome, precoEmbalagem: 0 }];

const insumos = new Map<number, Insumo>([
  ins(FARINHA, 'Farinha de trigo', 'g', 5000, 'saco 5 kg'),
  ins(LIQUIDO, 'Leite ou caldo', 'ml', 1000, 'caixa 1 L'),
  ins(OLEO, 'Óleo', 'ml', 900, 'garrafa 900 ml'),
  ins(SAL, 'Sal', 'g', 1000, 'pacote 1 kg'),
  ins(FRANGO, 'Peito de frango', 'g', 1000, 'pacote 1 kg'),
  ins(REQUEIJAO, 'Requeijão cremoso', 'g', 1000, 'embalagem 1 kg'),
  ins(ROSCA, 'Farinha de rosca', 'g', 1000, 'pacote 1 kg'),
  ins(CAIXA, 'Caixa para 100 unidades', 'un', 50, 'pacote com 50'),
]);

const MASSA = 1, RECHEIO = 2;
const receitas = new Map<number, Receita>([
  [MASSA, { id: MASSA, nome: 'Massa base', rendimentoG: 2800, itens: [
    { insumoId: FARINHA, quantidade: 1000 }, { insumoId: LIQUIDO, quantidade: 1600 },
    { insumoId: OLEO, quantidade: 170 }, { insumoId: SAL, quantidade: 40 }] }],
  [RECHEIO, { id: RECHEIO, nome: 'Recheio de frango', rendimentoG: 3000, itens: [
    { insumoId: FRANGO, quantidade: 3500 }, { insumoId: REQUEIJAO, quantidade: 600 }] }],
]);

const coxinhaM: Ficha = {
  produtoId: 1, unidadesPorBatelada: 350,
  itens: [
    { receitaId: MASSA, qtdPorUnidade: 14 },
    { receitaId: RECHEIO, qtdPorUnidade: 6 },
    { insumoId: ROSCA, qtdPorUnidade: 2 },
    { insumoId: CAIXA, qtdPorUnidade: 0.01 },
  ],
};

const estoque = new Map<number, number>([
  [FARINHA, 10000], [LIQUIDO, 2000], [OLEO, 900], [SAL, 1000],
  [FRANGO, 1000], [REQUEIJAO, 0], [ROSCA, 3000], [CAIXA, 20],
]);

test('1. Lista de material: 500 coxinhas M pedem 2,5 kg de farinha, 4,0 L de líquido e 3,5 kg de frango', () => {
  const m = listaMaterial([{ ficha: coxinhaM, quantidade: 500 }], receitas, insumos);
  assert.equal(m.get(FARINHA), 2500);
  assert.equal(m.get(LIQUIDO), 4000);
  assert.equal(m.get(FRANGO), 3500);
  assert.equal(m.get(OLEO), 425);
  assert.equal(m.get(SAL), 100);
  assert.equal(m.get(REQUEIJAO), 600);
  assert.equal(m.get(ROSCA), 1000);
  assert.equal(m.get(CAIXA), 5);
});

test('2. Lista de compras: com 2 L de líquido em estoque, a lista traz 2 caixas de 1 L', () => {
  const m = listaMaterial([{ ficha: coxinhaM, quantidade: 500 }], receitas, insumos);
  const c = new Map(listaCompras(m, estoque, insumos).map((l) => [l.insumoId, l]));
  assert.equal(c.get(LIQUIDO)!.falta, 2000);
  assert.equal(c.get(LIQUIDO)!.embalagens, 2);
  assert.equal(c.get(FRANGO)!.embalagens, 3); // faltam 2,5 kg → 3 pacotes de 1 kg
  assert.equal(c.get(REQUEIJAO)!.embalagens, 1);
  assert.equal(c.get(FARINHA)!.embalagens, 0);
  assert.equal(c.get(CAIXA)!.embalagens, 0);
});

test('3. Posso produzir: requeijão zerado = 0; com 1 kg de requeijão, 142, limitada pelo frango', () => {
  const p = possoProduzir(coxinhaM, receitas, estoque, insumos);
  assert.equal(p.maximo, 0);
  assert.equal(p.limitanteId, REQUEIJAO);
  const da = new Map(p.porInsumo.map((x) => [x.insumoId, x.daPara]));
  assert.equal(da.get(FARINHA), 2000);
  assert.equal(da.get(LIQUIDO), 250);
  assert.equal(da.get(OLEO), 1058);
  assert.equal(da.get(SAL), 5000);
  assert.equal(da.get(ROSCA), 1500);
  assert.deepEqual(p.destravar, { insumoId: REQUEIJAO, embalagens: 1, novoMaximo: 142, novoLimitanteId: FRANGO });

  const com1kg = possoProduzir(coxinhaM, receitas, new Map(estoque).set(REQUEIJAO, 1000), insumos);
  assert.equal(com1kg.maximo, 142);
  assert.equal(com1kg.limitanteId, FRANGO);
});

test('4. Reserva de estoque: dois pedidos disputando o mesmo lote, reserva quem pagou primeiro', () => {
  const r = reservarLotes(
    [{ id: 1, pagoEm: '2026-11-20T15:00:00-03:00', quantidade: 300 },
     { id: 2, pagoEm: '2026-11-20T09:00:00-03:00', quantidade: 300 }],
    [{ id: 10, fabricacao: '2026-11-17', saldo: 400 }],
  );
  assert.deepEqual(r.reservas, [
    { pedidoId: 2, loteId: 10, quantidade: 300 },
    { pedidoId: 1, loteId: 10, quantidade: 100 },
  ]);
  assert.deepEqual(r.faltas, [{ pedidoId: 1, quantidade: 200 }]);
});

test('5. Fila sequencial: o dia de exemplo sai na ordem de 1 a 7', () => {
  const b = (id: number, nome: string, formato: string, ordemRecheio: number, alergenico = false) =>
    ({ id, nome, tamanho: 'M' as const, formato, ordemRecheio, alergenico });
  const fila = ordenarFila([
    b(1, 'Risole de camarão', 'Travesseiro', 6, true),
    b(2, 'Croquete de carne', 'Circular alongado', 4),
    b(3, 'Coxinha de caranguejo', 'Gota', 7, true),
    b(4, 'Risole de presunto e queijo', 'Travesseiro', 3),
    b(5, 'Quibe tradicional', 'Gota', 4),
    b(6, 'Bolinha de queijo', 'Circular', 1),
    b(7, 'Coxinha de frango', 'Gota', 2),
    { ...b(8, 'Coxinha de frango G', 'Gota', 2), tamanho: 'G' as const },
  ], 'M');
  assert.deepEqual(fila.map((x) => x.nome), [
    'Coxinha de frango', 'Quibe tradicional', 'Bolinha de queijo', 'Croquete de carne',
    'Risole de presunto e queijo', 'Coxinha de caranguejo', 'Risole de camarão',
  ]);
});

test('6. Custo e preço mínimo: R$ 53,94 com 10% de taxas e 30% de margem resulta em R$ 89,90', () => {
  assert.equal(precoMinimo(53.94, 0.10, 0.30), 89.9);
  assert.equal(precoMinimo(10, 0.6, 0.4), null);
});

test('7. Rendimento do lote: 340 unidades em batelada prevista de 350 dão 97%', () => {
  assert.equal(rendimentoPct(340, 350), 97);
});

test('8. Custo com perda: R$ 29,10 de matéria-prima com 3% de perda custa R$ 30,00 por cento bom', () => {
  assert.equal(Math.round(custoComPerda(29.1, 0.03) * 100) / 100, 30);
  assert.equal(custoComPerda(10, 0), 10);
});

test('9. Custo indireto: R$ 8.000 por mês em 1.000 kg dá R$ 0,16 por salgado de 20 g e R$ 0,80 no de 100 g', () => {
  assert.equal(Math.round(custoIndireto(20, 8000, 1000) * 100) / 100, 0.16);
  assert.equal(Math.round(custoIndireto(100, 8000, 1000) * 100) / 100, 0.8);
  assert.equal(custoIndireto(20, 8000, 0), 0);
});
