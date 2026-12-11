/**
 * API de demonstração: as mesmas telas, sem servidor. As consultas devolvem dados de exemplo
 * capturados do sistema real (demo-dados.json); os cálculos de pedido e de "Posso produzir"
 * rodam de verdade, com o mesmo motor do servidor. Gravações são recusadas com um aviso.
 */
import dados from './demo-dados.json';
import {
  consumoPorUnidade, custoDireto, type Ficha, type Insumo, listaCompras, listaMaterial, possoProduzir, type Receita,
} from '../../server/src/dominio/calculos';
import type { Usuario } from './ui';

const D = dados as any;
let usuario: Usuario | null = null;
const erro = (msg: string) => new Error(msg);

function base() {
  const g = D.gestor;
  const insumos = new Map<number, Insumo & { tipo: string; fornecedor: string | null }>(g['/insumos'].map((i: any) => [i.id, {
    id: i.id, nome: i.nome, unidade: i.unidade, embalagemQtd: i.embalagem_qtd, embalagemNome: i.embalagem_nome,
    precoEmbalagem: i.ultimo_preco, tipo: i.tipo, fornecedor: i.fornecedor_nome ?? null,
  }]));
  const receitas = new Map<number, Receita>(g['/receitas'].map((r: any) => [r.id, {
    id: r.id, nome: r.nome, rendimentoG: r.rendimento_g, itens: r.itens.map((i: any) => ({ insumoId: i.insumo_id, quantidade: i.quantidade })),
  }]));
  const fichas = new Map<number, Ficha>(g['/produtos'].filter((p: any) => p.ficha).map((p: any) => [p.id, {
    produtoId: p.id, unidadesPorBatelada: p.ficha.unidades_por_batelada, perda: (p.ficha.perda_prevista_pct ?? 0) / 100,
    itens: p.ficha.itens.map((i: any) => ({ receitaId: i.receita_id ?? null, insumoId: i.insumo_id ?? null, qtdPorUnidade: i.quantidade_por_unidade })),
  }]));
  const estoque = new Map<number, number>(g['/estoque/insumos'].map((i: any) => [i.id, i.livre]));
  return { insumos, receitas, fichas, estoque, produtos: g['/produtos'] as any[] };
  // itens de apoio (higiene, limpeza) não participam de receitas, então não atrapalham os cálculos
}

function calcularPedido(itens: { produto_id: number; quantidade: number }[]) {
  const b = base();
  const semFicha: string[] = [];
  const comFicha = itens.filter((i) => i.quantidade > 0).flatMap((i) => {
    const ficha = b.fichas.get(i.produto_id);
    const p = b.produtos.find((x) => x.id === i.produto_id);
    if (!ficha) { semFicha.push(`${p?.nome} ${p?.tamanho}`); return []; }
    return [{ ficha, pedido: i.quantidade, quantidade: Math.ceil(i.quantidade / (1 - ((ficha as any).perda ?? 0)) - 1e-9) }];
  });
  const compras = listaCompras(listaMaterial(comFicha, b.receitas, b.insumos), b.estoque, b.insumos);
  const custoTotal = comFicha.reduce((s, { ficha, quantidade }) => s + custoDireto(consumoPorUnidade(ficha, b.receitas), b.insumos) * quantidade, 0);
  const unidades = comFicha.reduce((s, i) => s + i.pedido, 0);
  return {
    unidades, a_produzir: comFicha.reduce((s, i) => s + i.quantidade, 0), sem_ficha: semFicha, custo_direto_total: custoTotal, custo_direto_unitario: unidades ? custoTotal / unidades : 0,
    custo_compras: compras.reduce((s, l) => s + l.custoEstimado, 0),
    material: compras.map((l) => {
      const ins = b.insumos.get(l.insumoId)!;
      return { insumo_id: l.insumoId, nome: ins.nome, tipo: ins.tipo, unidade: ins.unidade, necessario: l.necessario, livre: l.livre, a_caminho: 0,
        falta: l.falta, embalagens: l.embalagens, embalagem_nome: ins.embalagemNome, custo_estimado: l.custoEstimado, fornecedor: ins.fornecedor };
    }).sort((x, y) => Number(y.falta > 0) - Number(x.falta > 0) || x.nome.localeCompare(y.nome)),
  };
}

function posso(plano: { produto_id: number; quantidade: number }[]) {
  const b = base();
  const estoque = new Map(b.estoque);
  const planejado = plano.flatMap((i) => (b.fichas.get(i.produto_id) && i.quantidade > 0 ? [{ ficha: b.fichas.get(i.produto_id)!, quantidade: i.quantidade }] : []));
  for (const [id, q] of listaMaterial(planejado, b.receitas, b.insumos)) estoque.set(id, (estoque.get(id) ?? 0) - q);
  const nome = (id: number | null) => (id == null ? null : b.insumos.get(id)?.nome ?? null);
  return {
    falta_no_plano: [...estoque].filter(([, v]) => v < -1e-6).map(([id, v]) => ({ nome: nome(id), unidade: b.insumos.get(id)!.unidade, falta: -v })),
    produtos: b.produtos.filter((p) => p.ativo).map((p) => {
      const ficha = b.fichas.get(p.id);
      const comum = { id: p.id, nome: p.nome, tamanho: p.tamanho, categoria: p.categoria, pronto_freezer: 0 };
      if (!ficha) return { ...comum, sem_ficha: true, maximo: 0, bateladas: 0, limitante: null, destravar: null };
      const r = possoProduzir(ficha, b.receitas, estoque, b.insumos);
      const ins = r.destravar ? b.insumos.get(r.destravar.insumoId)! : null;
      return {
        ...comum, sem_ficha: false, maximo: r.maximo, bateladas: Math.floor(r.maximo / ficha.unidadesPorBatelada), por_batelada: ficha.unidadesPorBatelada, limitante: nome(r.limitanteId),
        destravar: r.destravar && ins ? { comprar: `${r.destravar.embalagens} × ${ins.embalagemNome || ins.nome}`, insumo: ins.nome,
          novo_maximo: r.destravar.novoMaximo, novo_limitante: nome(r.destravar.novoLimitanteId) } : null,
      };
    }),
  };
}

export async function apiDemo(caminho: string, corpo?: any, metodo?: string): Promise<any> {
  const m = metodo ?? (corpo !== undefined ? 'POST' : 'GET');
  if (caminho === '/auth/equipe') return D.equipe;
  if (caminho === '/auth/eu') { if (!usuario) throw erro('Sem sessão.'); return usuario; }
  if (caminho === '/auth/login') return (usuario = { id: 1, nome: 'Haroldo', perfil: 'gestor' });
  if (caminho === '/auth/pin') {
    const u = D.equipe.find((x: any) => x.id === corpo?.usuario_id);
    if (!u || !/^\d{4,6}$/.test(String(corpo?.pin))) throw erro('PIN incorreto.');
    return (usuario = u);
  }
  if (caminho === '/auth/sair') { usuario = null; return { ok: true }; }
  if (!usuario) throw erro('Entre no sistema para continuar.');

  if (caminho === '/calculos/pedido') return calcularPedido(corpo?.itens ?? []);
  if (caminho === '/calculos/posso-produzir') return posso(corpo?.plano ?? []);

  const msg = caminho.match(/^\/compras\/(\d+)\/mensagem$/);
  if (msg) {
    const c = D.gestor['/compras'].find((x: any) => x.id === Number(msg[1]));
    const data = String(c.data).slice(0, 10).split('-').reverse().join('/');
    return {
      configurado: false, destinatarios: [{ nome: c.fornecedor_nome ?? 'Equipe 1', numero: '5591900000000', tipo: c.fornecedor_nome ? 'fornecedor' : 'equipe' }],
      texto: [`*Pedido de compra nº ${c.id}* — ${data}`, `Para: ${c.fornecedor_nome ?? 'equipe'}`, '',
        ...c.itens.map((i: any) => `• ${i.embalagens} × ${i.nome} (${i.embalagem_nome})`)].join('\n'),
    };
  }

  if (m === 'GET') {
    const fichas = caminho.match(/^\/produtos\/(\d+)\/fichas$/);
    if (fichas) {
      const p = D.gestor['/produtos'].find((x: any) => x.id === Number(fichas[1]));
      return p?.ficha ? [{ id: p.ficha.id, versao: p.ficha.versao, vigente: true, criado_em: new Date().toISOString() }] : [];
    }
    const r = D[usuario.perfil]?.[caminho.split('?')[0]];
    if (r === undefined) throw erro('Seu perfil não tem acesso a esta função.');
    return JSON.parse(JSON.stringify(r));
  }
  throw erro('Demonstração: esta ação não é gravada aqui. No sistema instalado ela funciona normalmente.');
}
