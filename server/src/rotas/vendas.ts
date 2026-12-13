import type { FastifyInstance } from 'fastify';
import { ehGestor, exigir } from '../auth.js';
import { auditar, pool, q, tx } from '../db.js';
import { parametros } from '../base.js';

type Corpo = Record<string, any>;
const erro400 = (msg: string) => Object.assign(new Error(msg), { statusCode: 400 });

const SITUACOES = ['aguardando_pagamento', 'confirmado', 'em_preparo', 'expedido', 'cancelado'];

// Envia notificação WhatsApp ao cliente via n8n (não bloqueia se falhar).
async function notificarCliente(tipo: 'confirmado' | 'expedido', pedidoId: number, cx = pool) {
  try {
    const par = await parametros(cx);
    const webhook = par.n8n_webhook_pedidos;
    if (!webhook) return;
    const [p] = await q(
      'select p.*, c.nome as cliente_nome, c.whatsapp as cliente_whatsapp from pedido p left join cliente c on c.id = p.cliente_id where p.id = $1',
      [pedidoId], cx);
    if (!p?.cliente_whatsapp) return;
    const data = new Date(p.entrega_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const ref = `GPA-${String(pedidoId).padStart(5, '0')}`;
    const mensagem = tipo === 'confirmado'
      ? `Olá ${p.cliente_nome}! Seu pedido ${ref} está confirmado para ${data}. Valor: R$ ${Number(p.valor_total).toFixed(2).replace('.', ',')}. Guarde este número para consultar o status. Aguardamos você! 😊`
      : `Olá ${p.cliente_nome}! Seu pedido ${ref} saiu para entrega. Em breve chega até você. Bom proveito! 🥟`;
    await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Salgados-Token': par.n8n_token ?? '' },
      body: JSON.stringify({ tipo, pedido_id: pedidoId, celular: p.cliente_whatsapp, mensagem }),
    });
  } catch { /* falha no n8n não impede a operação */ }
}

const SQL_PEDIDO = `
  select p.*,
         c.nome as cliente_nome, c.whatsapp as cliente_whatsapp, c.endereco as cliente_endereco,
         coalesce(json_agg(json_build_object(
           'id', pi.id, 'produto_id', pi.produto_id, 'produto_nome', pr.nome,
           'produto_tamanho', pr.tamanho, 'quantidade', pi.quantidade,
           'preco_unitario', pi.preco_unitario
         ) order by pi.id) filter (where pi.id is not null), '[]') as itens
  from pedido p
  left join cliente c on c.id = p.cliente_id
  left join pedido_item pi on pi.pedido_id = p.id
  left join produto pr on pr.id = pi.produto_id`;

export async function registrarVendas(app: FastifyInstance) {

  // ---------------------------------------------------------------- Clientes

  app.get('/api/clientes', { preHandler: exigir('gestor', 'expedicao') }, async () =>
    q('select * from cliente order by nome'));

  app.post('/api/clientes', { preHandler: exigir('gestor') }, async (req) => {
    const b = req.body as Corpo;
    if (!String(b.nome ?? '').trim()) throw erro400('Informe o nome do cliente.');
    const [c] = await q(
      `insert into cliente (nome, whatsapp, endereco, email, cpf_cnpj, origem)
       values ($1,$2,$3,$4,$5,$6) returning *`,
      [String(b.nome).trim(), b.whatsapp ?? '', b.endereco ?? '', b.email ?? '', b.cpf_cnpj ?? '', b.origem ?? '']);
    await auditar(pool, req.usuario!.id, 'criou', 'cliente', c.id, c);
    return c;
  });

  app.put('/api/clientes/:id', { preHandler: exigir('gestor') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const b = req.body as Corpo;
    const campos: Corpo = {};
    for (const k of ['nome', 'whatsapp', 'endereco', 'email', 'cpf_cnpj', 'origem', 'ativo', 'restricao']) {
      if (b[k] !== undefined) campos[k] = k === 'nome' ? String(b[k]).trim() : b[k];
    }
    const cols = Object.keys(campos);
    if (!cols.length) return reply.code(400).send({ erro: 'Nenhum campo para alterar.' });
    const [c] = await q(
      `update cliente set ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1 returning *`,
      [id, ...Object.values(campos)]);
    if (!c) return reply.code(404).send({ erro: 'Cliente não encontrado.' });
    await auditar(pool, req.usuario!.id, 'alterou', 'cliente', id, campos);
    return c;
  });

  // ---------------------------------------------------------------- Pedidos

  // Lista com filtros opcionais: data, data_inicio+data_fim, situacao.
  // proximos=N: próximos N pedidos não cancelados a partir de agora, por urgência.
  app.get('/api/pedidos', { preHandler: exigir('gestor', 'expedicao', 'producao') }, async (req) => {
    const qs = req.query as Corpo;
    const proximos = qs.proximos ? Math.max(1, Math.min(100, Number(qs.proximos) || 10)) : null;
    const rows = await q(
      proximos
        ? `${SQL_PEDIDO}
           where p.situacao not in ('cancelado','expedido')
             and p.entrega_em >= now() - interval '2 hours'
           group by p.id, c.id
           order by
             case p.situacao when 'aguardando_pagamento' then 0 else 1 end,
             p.entrega_em, p.id
           limit $1`
        : `${SQL_PEDIDO}
           where ($1::date is null or p.entrega_em::date = $1::date)
             and ($2::text is null or p.situacao = $2)
             and ($3::date is null or p.entrega_em::date >= $3::date)
             and ($4::date is null or p.entrega_em::date <= $4::date)
           group by p.id, c.id
           order by p.entrega_em, p.id`,
      proximos ? [proximos] : [qs.data || null, qs.situacao || null, qs.data_inicio || null, qs.data_fim || null]);
    if (ehGestor(req)) return rows;
    return rows.map(({ valor_total, sinal, sinal_forma, sinal_pago_em, taxa_entrega, ...r }: any) => r);
  });

  app.get('/api/pedidos/:id', { preHandler: exigir('gestor', 'expedicao', 'producao') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const [p] = await q(`${SQL_PEDIDO} where p.id = $1 group by p.id, c.id`, [id]);
    if (!p) return reply.code(404).send({ erro: 'Pedido não encontrado.' });
    if (!ehGestor(req)) {
      const { valor_total, sinal, sinal_forma, sinal_pago_em, taxa_entrega, ...pub } = p;
      return pub;
    }
    return p;
  });

  app.post('/api/pedidos', { preHandler: exigir('gestor', 'expedicao') }, async (req) => {
    const b = req.body as Corpo;
    const itens: { produto_id: number; quantidade: number; preco_unitario: number }[] = b.itens ?? [];
    if (!itens.length) throw erro400('O pedido precisa de pelo menos um produto.');
    if (!b.entrega_em) throw erro400('Informe a data de entrega.');
    if (!['congelado', 'frito'].includes(b.forma)) throw erro400('Informe se o pedido é congelado ou frito.');
    return tx(async (c) => {
      const valorTotal = itens.reduce((s, i) => s + i.quantidade * i.preco_unitario, 0);
      const taxaEntrega = Number(b.taxa_entrega) || 0;
      const desconto = Number(b.desconto) || 0;
      const totalFinal = Math.max(0, valorTotal - desconto + taxaEntrega);
      const sinal = b.sinal != null ? Number(b.sinal) : Math.round(totalFinal * 0.5 * 100) / 100;
      const { rows: [p] } = await c.query(
        `insert into pedido (cliente_id, canal, entrega_em, forma, pagamento, observacao,
                             valor_total, taxa_entrega, desconto, sinal, criado_por)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
        [b.cliente_id ?? null, b.canal ?? 'direto', b.entrega_em, b.forma,
         b.pagamento ?? '', b.observacao ?? '', valorTotal, taxaEntrega, desconto, sinal, req.usuario!.id]);
      for (const it of itens) {
        await c.query(
          'insert into pedido_item (pedido_id, produto_id, quantidade, preco_unitario) values ($1,$2,$3,$4)',
          [p.id, it.produto_id, it.quantidade, it.preco_unitario]);
      }
      await auditar(c, req.usuario!.id, 'criou', 'pedido', p.id, { ...b, itens: itens.length });
      return p;
    });
  });

  app.put('/api/pedidos/:id', { preHandler: exigir('gestor') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const b = req.body as Corpo;
    const campos: Corpo = {};
    for (const k of ['canal', 'entrega_em', 'forma', 'pagamento', 'observacao', 'taxa_entrega', 'desconto']) {
      if (b[k] !== undefined) campos[k] = b[k];
    }
    if (!Object.keys(campos).length) return reply.code(400).send({ erro: 'Nenhum campo para alterar.' });
    const cols = Object.keys(campos);
    const [p] = await q(
      `update pedido set ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1 returning *`,
      [id, ...Object.values(campos)]);
    if (!p) return reply.code(404).send({ erro: 'Pedido não encontrado.' });
    await auditar(pool, req.usuario!.id, 'alterou', 'pedido', id, campos);
    return p;
  });

  // Avança ou cancela o pedido.
  app.put('/api/pedidos/:id/situacao', { preHandler: exigir('gestor', 'expedicao') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const { situacao } = req.body as Corpo;
    if (!SITUACOES.includes(situacao)) return reply.code(400).send({ erro: 'Situação inválida.' });
    return tx(async (c) => {
      const [pedido] = await q('select * from pedido where id = $1', [id], c);
      if (!pedido) return reply.code(404).send({ erro: 'Pedido não encontrado.' });
      const { rows: [p] } = await c.query('update pedido set situacao = $2 where id = $1 returning *', [id, situacao]);
      await auditar(c, req.usuario!.id, 'mudou situação', 'pedido', id, { de: pedido.situacao, para: situacao });
      if (situacao === 'confirmado' || situacao === 'expedido') notificarCliente(situacao, id);
      return p;
    });
  });

  // Registra o pagamento do sinal; aceita valor customizado opcional.
  app.post('/api/pedidos/:id/sinal', { preHandler: exigir('gestor') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const { forma, valor } = req.body as Corpo;
    if (!['pix', 'cartao'].includes(String(forma))) return reply.code(400).send({ erro: 'Use pix ou cartao.' });
    return tx(async (c) => {
      const [pedido] = await q('select * from pedido where id = $1', [id], c);
      if (!pedido) return reply.code(404).send({ erro: 'Pedido não encontrado.' });
      const novoSinal = valor != null && Number(valor) > 0 ? Number(valor) : pedido.sinal;
      const { rows: [p] } = await c.query(
        `update pedido set sinal_forma = $2, sinal_pago_em = now(), sinal = $3,
                           situacao = case when situacao = 'aguardando_pagamento' then 'confirmado' else situacao end
         where id = $1 returning *`, [id, forma, novoSinal]);
      await auditar(c, req.usuario!.id, 'sinal pago', 'pedido', id, { forma, sinal: novoSinal });
      if (pedido.situacao === 'aguardando_pagamento') notificarCliente('confirmado', id);
      return p;
    });
  });

  // Geocodifica o endereço do cliente via Nominatim (OpenStreetMap), salva lat/lng no pedido.
  app.post('/api/pedidos/:id/geocodificar', { preHandler: exigir('gestor', 'expedicao') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const [pedido] = await q(
      'select p.*, c.endereco from pedido p left join cliente c on c.id = p.cliente_id where p.id = $1', [id]);
    if (!pedido) return reply.code(404).send({ erro: 'Pedido não encontrado.' });
    const endereco = String((req.body as Corpo).endereco || pedido.endereco || '').trim();
    if (!endereco) return reply.code(400).send({ erro: 'Endereço não informado.' });
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(endereco + ', Belém, Pará, Brasil')}`;
      const r = await fetch(url, { headers: { 'User-Agent': 'SistemaGraoPara/1.0 (contato via administrador)' } });
      const geo = (await r.json() as any[])[0];
      if (!geo) return reply.code(404).send({ erro: 'Endereço não localizado. Tente ser mais específico (bairro, número).' });
      const [p] = await q('update pedido set lat = $2, lng = $3 where id = $1 returning lat, lng', [id, geo.lat, geo.lon]);
      await auditar(pool, req.usuario!.id, 'geocodificou', 'pedido', id, { lat: geo.lat, lng: geo.lon });
      return p;
    } catch {
      return reply.code(503).send({ erro: 'Serviço de mapas indisponível agora. Tente em alguns minutos.' });
    }
  });

  // Fila de entrega: pedidos confirmados/em_preparo com FEFO por produto.
  app.get('/api/pedidos/fila', { preHandler: exigir('gestor', 'expedicao') }, async () => {
    const pedidos = await q(
      `${SQL_PEDIDO}
       where p.situacao in ('confirmado','em_preparo')
       group by p.id, c.id
       order by p.entrega_em, p.id`);
    if (!pedidos.length) return [];

    // FEFO: para cada produto presente na fila, retorna o melhor slot (mais antigo primeiro)
    const produtoIds = [...new Set(pedidos.flatMap((p: any) => p.itens.map((i: any) => i.produto_id)))];
    const slots = produtoIds.length ? await q(
      `select so.produto_id, so.id as ocup_id, so.quantidade_atual,
              s.codigo as slot_codigo, z.nome as zona_nome,
              (so.produzido_em + make_interval(days => so.validade_dias))::date as vence_em,
              floor(extract(epoch from ((so.produzido_em + make_interval(days => so.validade_dias)) - now())) / 86400)::int as dias_restantes
       from slot_ocupacao so
       join freezer_slot s on s.id = so.slot_id
       join freezer_zona z on z.id = s.zona_id
       where so.situacao = 'ativo' and so.quantidade_atual > 0
         and so.produto_id = any($1)
       order by so.produto_id, so.produzido_em asc`, [produtoIds]) : [];

    // Para cada produto, agrupa os slots em ordem FEFO
    const fefoMap: Record<number, any[]> = {};
    for (const s of slots) {
      if (!fefoMap[s.produto_id]) fefoMap[s.produto_id] = [];
      fefoMap[s.produto_id].push(s);
    }

    return pedidos.map((p: any) => ({
      ...p,
      itens: p.itens.map((it: any) => ({
        ...it,
        fefo: fefoMap[it.produto_id] ?? [],
        estoque_total: (fefoMap[it.produto_id] ?? []).reduce((s: number, sl: any) => s + sl.quantidade_atual, 0),
      })),
    }));
  });

  // Avança a etapa de preparo do pedido.
  app.put('/api/pedidos/:id/preparo', { preHandler: exigir('gestor', 'expedicao') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const { etapa } = req.body as Corpo;
    const etapasValidas = ['separando', 'fritando', 'embalando', 'pronto'];
    if (!etapasValidas.includes(etapa)) return reply.code(400).send({ erro: 'Etapa inválida.' });
    return tx(async (c) => {
      const [pedido] = await q('select * from pedido where id = $1', [id], c);
      if (!pedido) return reply.code(404).send({ erro: 'Pedido não encontrado.' });
      if (!['confirmado', 'em_preparo'].includes(pedido.situacao))
        return reply.code(400).send({ erro: 'Pedido não está em preparo.' });
      // Regra: só pode iniciar preparo dentro de 24h antes da entrega
      if (pedido.situacao === 'confirmado' && etapa === 'separando') {
        const msAteEntrega = new Date(pedido.entrega_em).getTime() - Date.now();
        if (msAteEntrega > 24 * 60 * 60 * 1000) {
          const horas = Math.ceil(msAteEntrega / 3600000);
          return reply.code(400).send({ erro: `Preparo só pode começar dentro de 24h antes da entrega. Faltam ${horas}h.` });
        }
      }
      // Ao iniciar separação, avança situacao para em_preparo
      const novaSituacao = pedido.situacao === 'confirmado' ? 'em_preparo' : pedido.situacao;
      const [p] = await q(
        `update pedido set preparo_etapa = $2, situacao = $3 where id = $1 returning *`,
        [id, etapa, novaSituacao], c);
      await auditar(c, req.usuario!.id, 'preparo', 'pedido', id, { etapa });
      return p;
    });
  });

  // Marca o pedido como expedido a partir do preparo pronto.
  app.put('/api/pedidos/:id/expedir', { preHandler: exigir('gestor', 'expedicao') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    return tx(async (c) => {
      const [pedido] = await q('select * from pedido where id = $1', [id], c);
      if (!pedido) return reply.code(404).send({ erro: 'Pedido não encontrado.' });
      if (pedido.preparo_etapa !== 'pronto' && pedido.situacao !== 'em_preparo')
        return reply.code(400).send({ erro: 'Pedido ainda não está pronto para expedição.' });
      const [p] = await q(
        `update pedido set situacao = 'expedido', preparo_etapa = null where id = $1 returning *`, [id], c);
      await auditar(c, req.usuario!.id, 'mudou situação', 'pedido', id, { de: pedido.situacao, para: 'expedido' });
      notificarCliente('expedido', id);
      return p;
    });
  });

  // Pedidos do dia para o mapa de rota — só os que precisam sair.
  app.get('/api/pedidos/mapa', { preHandler: exigir('gestor', 'expedicao') }, async (req) => {
    const data = String((req.query as Corpo).data || new Date().toISOString().slice(0, 10));
    return q(
      `select p.id, p.situacao, p.forma, p.entrega_em, p.lat, p.lng, p.observacao,
              c.nome as cliente_nome, c.whatsapp as cliente_whatsapp, c.endereco as cliente_endereco,
              coalesce(json_agg(json_build_object(
                'nome', pr.nome, 'tamanho', pr.tamanho, 'quantidade', pi.quantidade
              ) order by pr.nome) filter (where pi.id is not null), '[]') as itens
       from pedido p
       left join cliente c on c.id = p.cliente_id
       left join pedido_item pi on pi.pedido_id = p.id
       left join produto pr on pr.id = pi.produto_id
       where p.entrega_em::date = $1
         and p.situacao in ('confirmado','em_preparo','expedido')
       group by p.id, c.id
       order by p.entrega_em, p.id`, [data]);
  });

  // ---------------------------------------------------------------- Fotos dos produtos

  app.get('/api/produtos/:id/foto', { preHandler: exigir() }, async (req, reply) => {
    const [f] = await q('select tipo, dados from produto_foto where produto_id = $1', [Number((req.params as Corpo).id) || 0]);
    if (!f) return reply.code(404).send({ erro: 'Este produto não tem foto.' });
    return reply.header('Content-Type', f.tipo).header('Cache-Control', 'private, max-age=31536000, immutable').send(f.dados);
  });
}
