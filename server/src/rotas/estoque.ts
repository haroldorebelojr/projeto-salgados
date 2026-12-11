import type { FastifyInstance } from 'fastify';
import { ehGestor, exigir } from '../auth.js';
import { parametros } from '../base.js';
import { auditar, pool, q, tx } from '../db.js';

type Corpo = Record<string, any>;
const erro400 = (msg: string) => Object.assign(new Error(msg), { statusCode: 400 });

const SALDOS = `
  select i.id, i.nome, i.tipo, i.unidade, i.embalagem_nome, i.embalagem_qtd, i.estoque_minimo, i.ultimo_preco, i.preco_estimado,
         (select extract(epoch from ft.atualizada_em)::bigint from insumo_foto ft where ft.insumo_id = i.id) as foto_v,
         coalesce(sum(m.quantidade), 0) as fisico
  from insumo i left join movimento_estoque m on m.insumo_id = i.id
  where i.ativo group by i.id order by i.tipo desc, i.nome`;

export async function registrarEstoque(app: FastifyInstance) {
  // Físico, reservado e livre. A reserva de insumos entra com o módulo de pedidos; por ora livre = físico.
  app.get('/api/estoque/insumos', { preHandler: exigir() }, async (req) => {
    const gestor = ehGestor(req);
    const linhas = await q(SALDOS);
    return linhas.map(({ ultimo_preco, preco_estimado, ...l }) => ({
      ...l, reservado: 0, livre: l.fisico,
      // Produção = o que vira salgado (ingredientes e embalagens); apoio = higiene, limpeza e outros materiais.
      grupo: l.tipo === 'ingrediente' || l.tipo === 'embalagem' ? 'producao' : 'apoio',
      // Valor do estoque = quantidade × último preço por unidade. Só o gestor recebe valores.
      ...(gestor ? { ultimo_preco, preco_estimado, preco_unidade: ultimo_preco / l.embalagem_qtd, valor: Math.max(0, l.fisico) * (ultimo_preco / l.embalagem_qtd) } : {}),
      situacao: l.fisico <= 0 ? 'zerado' : l.fisico < l.estoque_minimo ? 'baixo' : 'ok',
    }));
  });

  app.get('/api/estoque/movimentos', { preHandler: exigir() }, async (req) => {
    const insumoId = Number((req.query as Corpo).insumo_id) || null;
    return q(
      `select m.id, m.tipo, m.quantidade, m.origem, m.criado_em, i.nome as insumo, i.unidade, u.nome as usuario
       from movimento_estoque m join insumo i on i.id = m.insumo_id left join usuario u on u.id = m.usuario_id
       where ($1::int is null or m.insumo_id = $1) order by m.id desc limit 200`, [insumoId]);
  });

  // Contagem física: a diferença vira movimento de ajuste (perda de inventário quando negativa).
  app.post('/api/estoque/contagem', { preHandler: exigir('gestor', 'expedicao', 'producao') }, async (req) => {
    const itens: { insumo_id: number; contado: number }[] = (req.body as Corpo).itens ?? [];
    return tx(async (c) => {
      const ajustes: Corpo[] = [];
      for (const it of itens) {
        if (it.contado == null || it.contado < 0 || Number.isNaN(Number(it.contado))) continue;
        const r = await c.query('select coalesce(sum(quantidade),0) as s from movimento_estoque where insumo_id = $1', [it.insumo_id]);
        const dif = Number(it.contado) - Number(r.rows[0].s);
        if (Math.abs(dif) < 1e-6) continue;
        await c.query(
          `insert into movimento_estoque (insumo_id, tipo, quantidade, origem, usuario_id) values ($1,'ajuste',$2,'contagem',$3)`,
          [it.insumo_id, dif, req.usuario!.id]);
        ajustes.push({ insumo_id: it.insumo_id, diferenca: dif });
      }
      await auditar(c, req.usuario!.id, 'contagem', 'estoque', null, ajustes);
      return { ajustes };
    });
  });

  // Baixa manual: "usei" (consumo, principalmente de material de apoio) ou "perdi" (venceu, estragou, caiu).
  // A perda também fica registrada com motivo e valor, para o relatório de perdas.
  app.post('/api/estoque/baixa', { preHandler: exigir('gestor', 'producao', 'expedicao') }, async (req) => {
    const b = req.body as Corpo;
    const quantidade = Number(b.quantidade);
    const perda = b.tipo === 'perda';
    const motivo = String(b.motivo ?? '').trim().slice(0, 200);
    if (!(quantidade > 0)) throw erro400('Informe quanto saiu do estoque.');
    if (perda && !motivo) throw erro400('Diga o motivo da perda (venceu, estragou, caiu…).');
    return tx(async (c) => {
      const r = await c.query(
        `select i.nome, i.ultimo_preco / i.embalagem_qtd as preco_unidade,
           (select coalesce(sum(quantidade),0) from movimento_estoque where insumo_id = i.id) as saldo
         from insumo i where i.id = $1 for update`, [Number(b.insumo_id) || 0]);
      const ins = r.rows[0];
      if (!ins) throw erro400('Material não encontrado.');
      if (quantidade > Number(ins.saldo) + 1e-6) throw erro400('Não dá para dar baixa em mais do que tem no estoque. Se o saldo estiver errado, faça a contagem.');
      await c.query(
        `insert into movimento_estoque (insumo_id, tipo, quantidade, origem, usuario_id) values ($1,$2,$3,$4,$5)`,
        [b.insumo_id, perda ? 'perda' : 'uso', -quantidade, motivo || (perda ? 'perda' : 'uso'), req.usuario!.id]);
      if (perda) {
        await c.query(
          `insert into perda (etapa, insumo_id, quantidade, motivo, evitavel, valor, usuario_id) values ('estoque',$1,$2,$3,$4,$5,$6)`,
          [b.insumo_id, quantidade, motivo, b.evitavel !== false, quantidade * Number(ins.preco_unidade), req.usuario!.id]);
      }
      await auditar(c, req.usuario!.id, perda ? 'perda' : 'uso', 'estoque', b.insumo_id, { quantidade, motivo });
      return { ok: true, saldo: Number(ins.saldo) - quantidade };
    });
  });

  // ---------- Compras ----------
  app.get('/api/compras', { preHandler: exigir('gestor', 'producao') }, async (req) => {
    const gestor = ehGestor(req);
    const compras = await q(
      `select c.*, f.nome as fornecedor_nome, f.whatsapp as fornecedor_whatsapp from compra c left join fornecedor f on f.id = c.fornecedor_id
       where ($1 or c.situacao = 'aprovada') order by c.id desc limit 100`, [gestor]);
    const itens = await q(
      `select ci.*, i.nome, i.unidade, i.embalagem_nome, i.embalagem_qtd from compra_item ci
       join insumo i on i.id = ci.insumo_id where ci.compra_id = any($1::int[]) order by i.nome`, [compras.map((c) => c.id)]);
    return compras.map((c) => {
      const meus = itens.filter((i) => i.compra_id === c.id)
        .map((i) => (gestor ? i : { ...i, preco_embalagem: undefined }));
      return {
        ...c, itens: meus,
        total: gestor ? meus.reduce((s, i) => s + i.embalagens * i.preco_embalagem, 0) : undefined,
      };
    });
  });

  async function criarCompra(c: any, usuarioId: number, b: Corpo) {
    const itens: Corpo[] = (b.itens ?? []).filter((i: Corpo) => Number(i.embalagens) > 0);
    if (!itens.length) throw erro400('A compra precisa de pelo menos um item.');
    const r = await c.query(
      `insert into compra (fornecedor_id, data, observacao, criado_por) values ($1, coalesce($2, current_date), $3, $4) returning id`,
      [b.fornecedor_id || null, b.data || null, b.observacao ?? '', usuarioId]);
    for (const it of itens) {
      await c.query(
        `insert into compra_item (compra_id, insumo_id, embalagens, preco_embalagem)
         values ($1, $2, $3, coalesce($4, (select ultimo_preco from insumo where id = $2)))`,
        [r.rows[0].id, it.insumo_id, it.embalagens, it.preco_embalagem ?? null]);
    }
    await auditar(c, usuarioId, 'criou', 'compra', r.rows[0].id, b);
    return r.rows[0].id as number;
  }

  app.post('/api/compras', { preHandler: exigir('gestor') }, async (req) =>
    tx(async (c) => ({ id: await criarCompra(c, req.usuario!.id, req.body as Corpo) })));

  // Transforma uma lista de compras calculada em compras por fornecedor (rascunho, para o gestor aprovar).
  app.post('/api/compras/da-lista', { preHandler: exigir('gestor') }, async (req) => {
    const b = req.body as Corpo;
    const itens: { insumo_id: number; embalagens: number }[] = (b.itens ?? []).filter((i: Corpo) => Number(i.embalagens) > 0);
    if (!itens.length) throw erro400('Nada a comprar.');
    const forn = await q('select id, fornecedor_id from insumo where id = any($1::int[])', [itens.map((i) => i.insumo_id)]);
    const grupos = new Map<number | null, typeof itens>();
    for (const it of itens) {
      const f = forn.find((x) => x.id === it.insumo_id)?.fornecedor_id ?? null;
      grupos.set(f, [...(grupos.get(f) ?? []), it]);
    }
    return tx(async (c) => {
      const ids: number[] = [];
      for (const [fornecedor_id, lista] of grupos) {
        ids.push(await criarCompra(c, req.usuario!.id, { fornecedor_id, itens: lista, observacao: b.observacao ?? 'Gerada pelo cálculo de pedido' }));
      }
      return { ids };
    });
  });

  const mudar = (situacaoDe: string, situacaoPara: string, acao: string) => async (req: any, reply: any) => {
    const id = Number(req.params.id);
    const [c] = await q(`update compra set situacao = $3 where id = $1 and situacao = $2 returning id`, [id, situacaoDe, situacaoPara]);
    if (!c) return reply.code(409).send({ erro: 'Esta compra não está na situação esperada.' });
    await auditar(pool, req.usuario.id, acao, 'compra', id);
    return { ok: true };
  };
  app.post('/api/compras/:id/aprovar', { preHandler: exigir('gestor') }, mudar('rascunho', 'aprovada', 'aprovou'));

  app.post('/api/compras/:id/cancelar', { preHandler: exigir('gestor') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const [c] = await q(`update compra set situacao = 'cancelada' where id = $1 and situacao in ('rascunho','aprovada') returning id`, [id]);
    if (!c) return reply.code(409).send({ erro: 'Compra já recebida ou cancelada.' });
    await auditar(pool, req.usuario!.id, 'cancelou', 'compra', id);
    return { ok: true };
  });

  // ---------- Envio da lista por WhatsApp, através do n8n ----------
  // O sistema monta a mensagem e a lista de celulares e entrega ao webhook do n8n; o n8n é quem fala com o WhatsApp.
  const soNumeros = (t: string) => { const n = t.replace(/\D/g, ''); return n.length === 10 || n.length === 11 ? `55${n}` : n; };

  async function montarEnvio(id: number) {
    const [c] = await q(
      `select c.id, c.data, c.situacao, c.observacao, f.nome as fornecedor, f.whatsapp from compra c
       left join fornecedor f on f.id = c.fornecedor_id where c.id = $1`, [id]);
    if (!c) throw Object.assign(new Error('Compra não encontrada.'), { statusCode: 404 });
    const itens = await q(
      `select ci.embalagens, i.nome, i.embalagem_nome from compra_item ci join insumo i on i.id = ci.insumo_id
       where ci.compra_id = $1 order by i.nome`, [id]);
    const par = await parametros();
    const data = String(c.data).slice(0, 10).split('-').reverse().join('/');
    // Com fornecedor, é um pedido para ele; sem fornecedor, é a lista da equipe para o supermercado.
    const texto = [
      c.fornecedor ? `*Pedido de compra nº ${c.id}* — ${data}` : `*Lista de compras nº ${c.id}* — ${data}`,
      c.fornecedor ? `Para: ${c.fornecedor}` : 'Compra da equipe no supermercado',
      '',
      ...itens.map((i) => `• ${i.embalagens} × ${i.nome}${i.embalagem_nome ? ` (${i.embalagem_nome})` : ''}`),
      ...(c.observacao ? ['', `Obs.: ${c.observacao}`] : []),
    ].join('\n');
    const destinatarios = [
      ...(c.whatsapp ? [{ nome: c.fornecedor as string, numero: soNumeros(c.whatsapp), tipo: 'fornecedor' }] : []),
      ...String(par.whatsapp_equipe_compras ?? '').split(/[,;\n]+/).map(soNumeros).filter(Boolean)
        .map((numero, k) => ({ nome: `Equipe ${k + 1}`, numero, tipo: 'equipe' })),
    ].filter((d) => d.numero.length >= 12);
    return { compra: c, itens, texto, destinatarios, url: String(par.n8n_webhook_url ?? '').trim(), token: String(par.n8n_token ?? '') };
  }

  app.get('/api/compras/:id/mensagem', { preHandler: exigir('gestor') }, async (req) => {
    const e = await montarEnvio(Number((req.params as Corpo).id));
    return { texto: e.texto, destinatarios: e.destinatarios, configurado: !!e.url, enviada_em: null };
  });

  app.post('/api/compras/:id/enviar', { preHandler: exigir('gestor') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const e = await montarEnvio(id);
    if (e.compra.situacao !== 'aprovada') return reply.code(409).send({ erro: 'Só dá para enviar compra aprovada.' });
    if (!e.url) return reply.code(400).send({ erro: 'O envio pelo n8n ainda não está configurado. Preencha o endereço do webhook em Configurações → Parâmetros.' });
    if (!/^https?:\/\//i.test(e.url)) return reply.code(400).send({ erro: 'O endereço do webhook do n8n precisa começar com http:// ou https://.' });
    if (!e.destinatarios.length) return reply.code(400).send({ erro: 'Nenhum celular para receber: cadastre o WhatsApp do fornecedor ou os celulares da equipe em Parâmetros.' });
    try {
      const r = await fetch(e.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Salgados-Token': e.token },
        body: JSON.stringify({
          tipo: e.compra.fornecedor ? 'pedido_fornecedor' : 'lista_supermercado',
          compra_id: id, data: e.compra.data, fornecedor: e.compra.fornecedor ?? null,
          mensagem: e.texto, destinatarios: e.destinatarios,
          itens: e.itens.map((i) => ({ insumo: i.nome, embalagens: i.embalagens, embalagem: i.embalagem_nome })),
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) return reply.code(502).send({ erro: `O n8n recusou o envio (resposta ${r.status}). Confira o fluxo e a senha combinada.` });
    } catch {
      return reply.code(502).send({ erro: 'Não consegui falar com o n8n. Confira o endereço do webhook e se o fluxo está ativo.' });
    }
    const para = e.destinatarios.map((d) => d.nome).join(', ');
    await q('update compra set enviada_em = now(), enviada_para = $2 where id = $1', [id, para]);
    await auditar(pool, req.usuario!.id, 'enviou por WhatsApp', 'compra', id, e.destinatarios);
    // O n8n aceitou o pedido; a entrega no WhatsApp é com ele.
    return { ok: true, enviada_para: para };
  });

  // Recebimento: confere o que chegou, dá entrada no estoque e atualiza o último preço.
  app.post('/api/compras/:id/receber', { preHandler: exigir('gestor', 'producao') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const recebidos: { id: number; embalagens_recebidas: number; preco_embalagem?: number }[] = (req.body as Corpo).itens ?? [];
    const gestor = ehGestor(req);
    return tx(async (c) => {
      const cab = await c.query(`select situacao from compra where id = $1 for update`, [id]);
      if (!cab.rows[0]) return reply.code(404).send({ erro: 'Compra não encontrada.' });
      if (cab.rows[0].situacao !== 'aprovada') return reply.code(409).send({ erro: 'Só dá para receber compra aprovada.' });
      const itens = await c.query(
        `select ci.id, ci.insumo_id, ci.embalagens, ci.preco_embalagem, i.embalagem_qtd
         from compra_item ci join insumo i on i.id = ci.insumo_id where ci.compra_id = $1`, [id]);
      for (const it of itens.rows) {
        const r = recebidos.find((x) => x.id === it.id);
        const emb = r ? Number(r.embalagens_recebidas) : Number(it.embalagens);
        if (!(emb >= 0)) throw erro400('Quantidade recebida inválida.');
        const preco = gestor && r?.preco_embalagem != null ? Number(r.preco_embalagem) : Number(it.preco_embalagem);
        await c.query('update compra_item set embalagens_recebidas = $2, preco_embalagem = $3 where id = $1', [it.id, emb, preco]);
        if (emb > 0) {
          await c.query(
            `insert into movimento_estoque (insumo_id, tipo, quantidade, origem, usuario_id) values ($1,'compra',$2,$3,$4)`,
            [it.insumo_id, emb * Number(it.embalagem_qtd), `compra #${id}`, req.usuario!.id]);
          // Preço pago substitui o anterior. Só deixa de ser estimativa quando o gestor confere o preço no recebimento;
          // a equipe recebe sem ver preço, então o que ela confirma é a quantidade.
          const conferido = gestor && r?.preco_embalagem != null;
          if (preco > 0) await c.query('update insumo set ultimo_preco = $2, preco_estimado = preco_estimado and not $3 where id = $1', [it.insumo_id, preco, conferido]);
        }
      }
      await c.query(`update compra set situacao = 'recebida', recebida_em = now(), recebida_por = $2 where id = $1`, [id, req.usuario!.id]);
      await auditar(c, req.usuario!.id, 'recebeu', 'compra', id, recebidos);
      return { ok: true };
    });
  });
}
