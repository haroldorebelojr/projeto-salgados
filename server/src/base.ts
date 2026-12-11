// Carrega do banco os cadastros que o motor de cálculos usa.
import { type Cx, pool, q } from './db.js';
import type { Ficha, Insumo, Receita } from './dominio/calculos.js';

export interface InsumoLinha extends Insumo {
  tipo: string; fornecedorId: number | null; estoqueMinimo: number; precoEstimado: boolean;
}

export interface Base {
  insumos: Map<number, InsumoLinha>;
  receitas: Map<number, Receita>;
  /** Ficha vigente por produto. */
  fichas: Map<number, Ficha & { id: number; versao: number; perdaPrevistaPct: number; observacao: string }>;
  /** Saldo físico de cada insumo (soma dos movimentos). Reservas entram com o módulo de pedidos. */
  estoque: Map<number, number>;
}

export async function carregarBase(cx: Cx = pool): Promise<Base> {
  const [ins, rec, recItens, fichas, fichaItens, saldos] = await Promise.all([
    q(`select * from insumo`, [], cx),
    q(`select * from receita_base`, [], cx),
    q(`select * from receita_base_item`, [], cx),
    q(`select * from ficha_tecnica where vigente`, [], cx),
    q(`select fi.* from ficha_item fi join ficha_tecnica f on f.id = fi.ficha_id where f.vigente order by fi.id`, [], cx),
    q(`select insumo_id, sum(quantidade) as saldo from movimento_estoque where insumo_id is not null group by insumo_id`, [], cx),
  ]);

  const insumos = new Map<number, InsumoLinha>(ins.map((i) => [i.id, {
    id: i.id, nome: i.nome, unidade: i.unidade, embalagemQtd: i.embalagem_qtd, embalagemNome: i.embalagem_nome,
    precoEmbalagem: i.ultimo_preco, tipo: i.tipo, fornecedorId: i.fornecedor_id, estoqueMinimo: i.estoque_minimo, precoEstimado: i.preco_estimado,
  }]));

  const receitas = new Map<number, Receita>(rec.map((r) => [r.id, {
    id: r.id, nome: r.nome, rendimentoG: r.rendimento_g, itens: [],
  }]));
  for (const it of recItens) receitas.get(it.receita_id)?.itens.push({ insumoId: it.insumo_id, quantidade: it.quantidade, exib: it.unidade_exibicao });

  const porFicha = new Map<number, Base['fichas'] extends Map<number, infer F> ? F : never>();
  const fichasPorProduto: Base['fichas'] = new Map();
  for (const f of fichas) {
    const ficha = {
      id: f.id, versao: f.versao, produtoId: f.produto_id, unidadesPorBatelada: f.unidades_por_batelada,
      perdaPrevistaPct: f.perda_prevista_pct, observacao: f.observacao, itens: [],
    };
    porFicha.set(f.id, ficha);
    fichasPorProduto.set(f.produto_id, ficha);
  }
  for (const it of fichaItens) {
    porFicha.get(it.ficha_id)?.itens.push({
      receitaId: it.receita_id, insumoId: it.insumo_id, qtdPorUnidade: it.quantidade_por_unidade, exib: it.unidade_exibicao,
    });
  }

  const estoque = new Map<number, number>(saldos.map((s) => [s.insumo_id, s.saldo]));
  return { insumos, receitas, fichas: fichasPorProduto, estoque };
}

export async function parametros(cx: Cx = pool): Promise<Record<string, string>> {
  const linhas = await q<{ chave: string; valor: string }>('select chave, valor from parametro', [], cx);
  return Object.fromEntries(linhas.map((l) => [l.chave, l.valor]));
}

/** Lê um parâmetro percentual ("12" = 12%) como fração. */
export const fracao = (p: Record<string, string>, chave: string) => (parseFloat(p[chave] ?? '0') || 0) / 100;
