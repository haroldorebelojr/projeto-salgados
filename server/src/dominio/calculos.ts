/**
 * Motor de cálculos do Projeto Salgados. Funções puras, sem banco:
 * recebem os cadastros e devolvem números. Cada uma tem um caso de teste
 * tirado do documento de definição (seção 6) em calculos.test.ts.
 *
 * Unidades: g, ml e un. Nada de xícara ou colher.
 */

export type Unidade = 'g' | 'ml' | 'un';

export interface Insumo {
  id: number;
  nome: string;
  unidade: Unidade;
  /** Quanto vem em uma embalagem de compra, na unidade do insumo (ex.: 1000 para caixa de 1 L). */
  embalagemQtd: number;
  embalagemNome: string;
  /** Último preço pago por UMA embalagem. */
  precoEmbalagem: number;
}

export interface Receita {
  id: number;
  nome: string;
  /** Peso medido da receita pronta, em gramas. */
  rendimentoG: number;
  itens: { insumoId: number; quantidade: number; exib?: string | null }[];
}

export interface FichaItem {
  receitaId?: number | null;
  insumoId?: number | null;
  /** Gramas da receita base por unidade, ou quantidade do insumo direto por unidade. */
  qtdPorUnidade: number;
  /** Unidade em que foi digitado (g, kg, ml, L); só para exibição. */
  exib?: string | null;
}

export interface Ficha {
  produtoId: number;
  unidadesPorBatelada: number;
  itens: FichaItem[];
}

const EPS = 1e-9;
/** Arredonda para baixo sem cair em 249,9999 quando a conta dá 250. */
export const piso = (x: number) => Math.floor(x + EPS);
/** Arredonda para cima sem subir para 3 quando a conta dá 2,0000001. */
export const teto = (x: number) => Math.ceil(x - EPS);
const arred = (x: number, casas = 2) => Math.round(x * 10 ** casas + EPS) / 10 ** casas;

/** Quanto de cada insumo de compra vai em UMA unidade do produto. */
export function consumoPorUnidade(ficha: Ficha, receitas: Map<number, Receita>): Map<number, number> {
  const consumo = new Map<number, number>();
  const somar = (id: number, v: number) => consumo.set(id, (consumo.get(id) ?? 0) + v);
  for (const item of ficha.itens) {
    if (item.receitaId != null) {
      const r = receitas.get(item.receitaId);
      if (!r) throw new Error(`Receita base ${item.receitaId} não encontrada`);
      const fracao = item.qtdPorUnidade / r.rendimentoG; // parte da receita usada por unidade
      for (const ri of r.itens) somar(ri.insumoId, ri.quantidade * fracao);
    } else if (item.insumoId != null) {
      somar(item.insumoId, item.qtdPorUnidade);
    }
  }
  return consumo;
}

/**
 * Lista de material: quantidade a produzir × ficha técnica, até os insumos de compra.
 * Itens contados em unidades (caixas, sacos) sobem para o inteiro seguinte.
 */
export function listaMaterial(
  itens: { ficha: Ficha; quantidade: number }[],
  receitas: Map<number, Receita>,
  insumos: Map<number, Insumo>,
): Map<number, number> {
  const total = new Map<number, number>();
  for (const { ficha, quantidade } of itens) {
    for (const [id, porUn] of consumoPorUnidade(ficha, receitas)) {
      total.set(id, (total.get(id) ?? 0) + porUn * quantidade);
    }
  }
  for (const [id, v] of total) {
    total.set(id, insumos.get(id)?.unidade === 'un' ? teto(v) : arred(v, 3));
  }
  return total;
}

export interface LinhaCompra {
  insumoId: number;
  necessario: number;
  livre: number;
  falta: number;
  /** Embalagens de compra a levar (falta arredondada para cima). */
  embalagens: number;
  custoEstimado: number;
}

/** Compara a lista de material com o estoque livre e arredonda o que falta para a embalagem de compra. */
export function listaCompras(
  material: Map<number, number>,
  estoqueLivre: Map<number, number>,
  insumos: Map<number, Insumo>,
): LinhaCompra[] {
  const linhas: LinhaCompra[] = [];
  for (const [insumoId, necessario] of material) {
    const ins = insumos.get(insumoId);
    if (!ins) throw new Error(`Insumo ${insumoId} não encontrado`);
    const livre = Math.max(0, estoqueLivre.get(insumoId) ?? 0);
    const falta = Math.max(0, arred(necessario - livre, 3));
    const embalagens = falta > 0 ? teto(falta / ins.embalagemQtd) : 0;
    linhas.push({ insumoId, necessario, livre, falta, embalagens, custoEstimado: arred(embalagens * ins.precoEmbalagem) });
  }
  return linhas;
}

export interface Possibilidade {
  /** Máximo de unidades que o estoque livre permite fazer agora. */
  maximo: number;
  /** Insumo que trava a produção (o que dá o menor resultado). */
  limitanteId: number | null;
  porInsumo: { insumoId: number; consumo: number; livre: number; daPara: number }[];
  /** Passo seguinte: comprando o limitante, até quanto sobe e quem passa a limitar. */
  destravar: { insumoId: number; embalagens: number; novoMaximo: number; novoLimitanteId: number | null } | null;
}

/** "Posso produzir": parte do estoque e chega ao produto. */
export function possoProduzir(
  ficha: Ficha,
  receitas: Map<number, Receita>,
  estoqueLivre: Map<number, number>,
  insumos?: Map<number, Insumo>,
): Possibilidade {
  const porInsumo = [...consumoPorUnidade(ficha, receitas)].map(([insumoId, consumo]) => {
    const livre = Math.max(0, estoqueLivre.get(insumoId) ?? 0);
    return { insumoId, consumo, livre, daPara: piso(livre / consumo) };
  });
  if (!porInsumo.length) return { maximo: 0, limitanteId: null, porInsumo, destravar: null };

  const ordenado = [...porInsumo].sort((a, b) => a.daPara - b.daPara);
  const [primeiro, segundo] = ordenado;
  let destravar: Possibilidade['destravar'] = null;
  if (insumos && segundo && segundo.daPara > primeiro.daPara) {
    const ins = insumos.get(primeiro.insumoId);
    if (ins) {
      const falta = segundo.daPara * primeiro.consumo - primeiro.livre;
      const embalagens = Math.max(1, teto(falta / ins.embalagemQtd));
      const comCompra = piso((primeiro.livre + embalagens * ins.embalagemQtd) / primeiro.consumo);
      destravar = {
        insumoId: primeiro.insumoId,
        embalagens,
        novoMaximo: Math.min(comCompra, segundo.daPara),
        novoLimitanteId: comCompra < segundo.daPara ? primeiro.insumoId : segundo.insumoId,
      };
    }
  }
  return { maximo: primeiro.daPara, limitanteId: primeiro.insumoId, porInsumo, destravar };
}

/** Custo direto de uma unidade: consumo × último preço de compra. */
export function custoDireto(consumo: Map<number, number>, insumos: Map<number, Insumo>): number {
  let total = 0;
  for (const [id, qtd] of consumo) {
    const ins = insumos.get(id);
    if (!ins) throw new Error(`Insumo ${id} não encontrado`);
    total += qtd * (ins.precoEmbalagem / ins.embalagemQtd);
  }
  return total;
}

/** Custo por unidade BOA: se 3% se perdem na produção, cada 100 feitas rendem 97 vendáveis. Perda em fração. */
export function custoComPerda(custo: number, perda: number): number {
  const p = Math.min(Math.max(perda || 0, 0), 0.9);
  return custo / (1 - p);
}

/**
 * Rateio dos custos que não estão na ficha (aluguel, energia, gás, salários) pelo peso produzido:
 * custo do mês ÷ kg previstos no mês × peso da unidade. Sem previsão de produção, devolve 0.
 */
export function custoIndireto(pesoG: number, custosMes: number, kgMes: number): number {
  if (!(custosMes > 0) || !(kgMes > 0) || !(pesoG > 0)) return 0;
  return (custosMes / (kgMes * 1000)) * pesoG;
}

/** preço = custo ÷ (1 − taxas do canal − margem desejada). Taxas e margem em fração (0,10 = 10%). */
export function precoMinimo(custo: number, taxas: number, margem: number): number | null {
  const divisor = 1 - taxas - margem;
  if (divisor <= 0) return null;
  return arred(custo / divisor);
}

/** Margem real de um preço praticado, em fração. */
export function margemReal(preco: number, custo: number, taxas: number): number | null {
  if (preco <= 0) return null;
  return arred(1 - taxas - custo / preco, 4);
}

/** Rendimento do lote em %, unidades reais contra previstas. */
export function rendimentoPct(real: number, previsto: number): number {
  return previsto > 0 ? Math.round((real / previsto) * 100) : 0;
}

export interface BateladaFila {
  id: number;
  tamanho: 'P' | 'M' | 'G';
  alergenico: boolean;
  formato: string;
  /** Do recheio mais suave (1) ao mais forte. */
  ordemRecheio: number;
  /** Menor = mais urgente (dias até o pedido mais próximo ou dias de estoque). */
  urgencia?: number;
}

const ORDEM_FORMATO: Record<string, number> = {
  gota: 1, circular: 2, 'circular alongado': 3, travesseiro: 4, forminha: 5,
};

/**
 * Regra sequencial da fila do dia, sempre nesta ordem:
 * tamanho do dia → sem alergênicos antes → formato → recheio suave antes do forte → urgência.
 */
export function ordenarFila<T extends BateladaFila>(bateladas: T[], tamanhoDoDia: 'P' | 'M' | 'G'): T[] {
  const f = (b: T) => ORDEM_FORMATO[b.formato.toLowerCase()] ?? 9;
  return bateladas
    .filter((b) => b.tamanho === tamanhoDoDia)
    .sort((a, b) =>
      Number(a.alergenico) - Number(b.alergenico)
      || f(a) - f(b)
      || a.ordemRecheio - b.ordemRecheio
      || (a.urgencia ?? Infinity) - (b.urgencia ?? Infinity)
      || a.id - b.id);
}

export interface PedidoReserva { id: number; pagoEm: Date | string; quantidade: number }
export interface LoteReserva { id: number; fabricacao: Date | string; saldo: number }

/** Reserva de estoque: quem pagou primeiro reserva primeiro, sempre do lote mais antigo. */
export function reservarLotes(pedidos: PedidoReserva[], lotes: LoteReserva[]) {
  const t = (d: Date | string) => new Date(d).getTime();
  const saldos = [...lotes].sort((a, b) => t(a.fabricacao) - t(b.fabricacao) || a.id - b.id).map((l) => ({ ...l }));
  const reservas: { pedidoId: number; loteId: number; quantidade: number }[] = [];
  const faltas: { pedidoId: number; quantidade: number }[] = [];
  for (const p of [...pedidos].sort((a, b) => t(a.pagoEm) - t(b.pagoEm) || a.id - b.id)) {
    let resta = p.quantidade;
    for (const l of saldos) {
      if (resta <= 0) break;
      const usa = Math.min(l.saldo, resta);
      if (usa > 0) {
        reservas.push({ pedidoId: p.id, loteId: l.id, quantidade: usa });
        l.saldo -= usa;
        resta -= usa;
      }
    }
    if (resta > 0) faltas.push({ pedidoId: p.id, quantidade: resta });
  }
  return { reservas, faltas };
}
