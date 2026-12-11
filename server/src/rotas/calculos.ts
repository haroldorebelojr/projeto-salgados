import type { FastifyInstance } from 'fastify';
import { exigir } from '../auth.js';
import { carregarBase } from '../base.js';
import { q } from '../db.js';
import { custoDireto, consumoPorUnidade, listaCompras, listaMaterial, possoProduzir } from '../dominio/calculos.js';

type Corpo = Record<string, any>;
type ItemPedido = { produto_id: number; quantidade: number };

const DIAS = [
  { foco: 'Venda', texto: 'Fritura, montagem de kits, expedição e iFood.' },
  { foco: 'Compras e recheios', texto: 'Manhã: compras e recebimento. Tarde: cozinhar, processar e resfriar os recheios.' },
  { foco: 'Produção A', texto: 'Massa, modelagem, empanamento e congelamento.' },
  { foco: 'Produção B', texto: 'Segundo grupo de sabores; embalar o lote de terça.' },
  { foco: 'Embalagem e conferência', texto: 'Embalar o lote de quarta, contar o estoque e separar os pedidos do fim de semana.' },
  { foco: 'Venda', texto: 'Fritura, montagem de kits, expedição e iFood.' },
  { foco: 'Venda', texto: 'Fritura, montagem de kits, expedição e iFood.' },
];

export async function registrarCalculos(app: FastifyInstance) {
  // Do pedido ao cálculo: lista de material, custo e lista de compras do que falta.
  app.post('/api/calculos/pedido', { preHandler: exigir('gestor') }, async (req) => {
    const itens: ItemPedido[] = ((req.body as Corpo).itens ?? []).filter((i: ItemPedido) => Number(i.quantidade) > 0);
    const base = await carregarBase();
    const produtos = await q('select id, nome, tamanho from produto where id = any($1::int[])', [itens.map((i) => i.produto_id)]);
    const fornecedores = new Map((await q('select id, nome from fornecedor')).map((f) => [f.id, f.nome as string]));
    const semFicha: string[] = [];
    const comFicha = itens.flatMap((i) => {
      const ficha = base.fichas.get(i.produto_id);
      const p = produtos.find((x) => x.id === i.produto_id);
      if (!ficha) { semFicha.push(p ? `${p.nome} ${p.tamanho}` : `produto ${i.produto_id}`); return []; }
      // Produz-se a mais para cobrir a perda prevista da ficha: 500 pedidos com 3% de perda pedem 516 feitos.
      const pedido = Number(i.quantidade);
      const perda = Math.min(Math.max(ficha.perdaPrevistaPct / 100, 0), 0.9);
      return [{ ficha, pedido, quantidade: Math.ceil(pedido / (1 - perda) - 1e-9) }];
    });

    const material = listaMaterial(comFicha, base.receitas, base.insumos);
    // O que já está em compra aberta (rascunho ou aprovada) conta como "a caminho", para não comprar duas vezes.
    const aCaminho = new Map<number, number>((await q(
      `select ci.insumo_id, sum(ci.embalagens * i.embalagem_qtd) as qtd from compra_item ci
       join compra c on c.id = ci.compra_id join insumo i on i.id = ci.insumo_id
       where c.situacao in ('rascunho','aprovada') group by ci.insumo_id`)).map((l) => [l.insumo_id, Number(l.qtd)]));
    const disponivel = new Map<number, number>();
    for (const id of material.keys()) disponivel.set(id, Math.max(0, base.estoque.get(id) ?? 0) + (aCaminho.get(id) ?? 0));
    const compras = listaCompras(material, disponivel, base.insumos);
    const custoTotal = comFicha.reduce(
      (s, { ficha, quantidade }) => s + custoDireto(consumoPorUnidade(ficha, base.receitas), base.insumos) * quantidade, 0);
    const unidades = comFicha.reduce((s, i) => s + i.pedido, 0);
    const aProduzir = comFicha.reduce((s, i) => s + i.quantidade, 0);

    return {
      unidades, a_produzir: aProduzir,
      sem_ficha: semFicha,
      custo_direto_total: custoTotal,
      custo_direto_unitario: unidades ? custoTotal / unidades : 0,
      custo_compras: compras.reduce((s, l) => s + l.custoEstimado, 0),
      material: compras.map((l) => {
        const ins = base.insumos.get(l.insumoId)!;
        return {
          insumo_id: l.insumoId, nome: ins.nome, tipo: ins.tipo, unidade: ins.unidade,
          necessario: l.necessario, livre: Math.max(0, base.estoque.get(l.insumoId) ?? 0), a_caminho: aCaminho.get(l.insumoId) ?? 0, falta: l.falta,
          embalagens: l.embalagens, embalagem_nome: ins.embalagemNome, custo_estimado: l.custoEstimado,
          // Insumo com fornecedor fixo vai no pedido dele; sem fornecedor, entra na lista da equipe para o supermercado.
          fornecedor: ins.fornecedorId ? fornecedores.get(ins.fornecedorId) ?? null : null,
        };
      }).sort((a, b) => Number(b.falta > 0) - Number(a.falta > 0) || a.nome.localeCompare(b.nome)),
    };
  });

  // "Posso produzir". Com `plano`, simula: desconta do estoque o que o gestor pretende fazer.
  const posso = async (plano: ItemPedido[]) => {
    const base = await carregarBase();
    const estoque = new Map(base.estoque);
    const planejado = plano.flatMap((i) => {
      const ficha = base.fichas.get(i.produto_id);
      return ficha && Number(i.quantidade) > 0 ? [{ ficha, quantidade: Number(i.quantidade) }] : [];
    });
    for (const [id, qtd] of listaMaterial(planejado, base.receitas, base.insumos)) {
      estoque.set(id, (estoque.get(id) ?? 0) - qtd);
    }
    const faltaNoPlano = [...estoque].filter(([, v]) => v < -1e-6)
      .map(([id, v]) => ({ nome: base.insumos.get(id)!.nome, unidade: base.insumos.get(id)!.unidade, falta: -v }));

    const [produtos, freezer] = await Promise.all([
      q(`select id, nome, tamanho, categoria from produto where ativo order by categoria desc, nome,
         case tamanho when 'P' then 1 when 'M' then 2 else 3 end`),
      q(`select produto_id, sum(saldo) as saldo from lote where situacao = 'disponivel' group by produto_id`),
    ]);
    const nome = (id: number | null) => (id == null ? null : base.insumos.get(id)?.nome ?? null);

    return {
      falta_no_plano: faltaNoPlano,
      produtos: produtos.map((p) => {
        const ficha = base.fichas.get(p.id);
        const pronto = freezer.find((f) => f.produto_id === p.id)?.saldo ?? 0;
        if (!ficha) return { ...p, pronto_freezer: pronto, sem_ficha: true, maximo: 0, bateladas: 0, limitante: null, destravar: null };
        const r = possoProduzir(ficha, base.receitas, estoque, base.insumos);
        const d = r.destravar;
        const ins = d ? base.insumos.get(d.insumoId)! : null;
        return {
          ...p, pronto_freezer: pronto, sem_ficha: false,
          maximo: r.maximo,
          bateladas: Math.floor(r.maximo / ficha.unidadesPorBatelada),
          por_batelada: ficha.unidadesPorBatelada,
          limitante: nome(r.limitanteId),
          destravar: d && ins ? {
            comprar: `${d.embalagens} × ${ins.embalagemNome || ins.nome}`,
            insumo: ins.nome, novo_maximo: d.novoMaximo, novo_limitante: nome(d.novoLimitanteId),
          } : null,
        };
      }),
    };
  };
  app.get('/api/calculos/posso-produzir', { preHandler: exigir('gestor', 'producao') }, () => posso([]));
  app.post('/api/calculos/posso-produzir', { preHandler: exigir('gestor', 'producao') }, (req) =>
    posso((req.body as Corpo).plano ?? []));

  // Tela Hoje: foco do dia e alertas conforme o perfil.
  app.get('/api/hoje', { preHandler: exigir() }, async (req) => {
    const perfil = req.usuario!.perfil;
    const agora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Belem' }));
    const [baixos, aReceber, rascunhos, semFicha] = await Promise.all([
      q(`select i.nome, i.unidade, i.estoque_minimo, coalesce(sum(m.quantidade),0) as fisico
         from insumo i left join movimento_estoque m on m.insumo_id = i.id
         where i.ativo group by i.id having coalesce(sum(m.quantidade),0) < i.estoque_minimo order by i.nome`),
      q(`select c.id, c.data, f.nome as fornecedor, (select count(*) from compra_item where compra_id = c.id) as itens
         from compra c left join fornecedor f on f.id = c.fornecedor_id where c.situacao = 'aprovada' order by c.data`),
      q(`select count(*)::int as n from compra where situacao = 'rascunho'`),
      q(`select p.nome, p.tamanho from produto p where p.ativo
         and not exists (select 1 from ficha_tecnica f where f.produto_id = p.id and f.vigente) order by p.nome`),
    ]);
    return {
      dia: DIAS[agora.getDay()],
      data: agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }),
      insumos_baixos: baixos,
      compras_a_receber: perfil === 'expedicao' ? [] : aReceber,
      compras_a_aprovar: perfil === 'gestor' ? rascunhos[0].n : 0,
      produtos_sem_ficha: perfil === 'gestor' ? semFicha : [],
    };
  });
}
