import type { FastifyInstance } from 'fastify';
import Anthropic from '@anthropic-ai/sdk';
import { ehGestor, exigir } from '../auth.js';
import { auditar, pool, q, tx } from '../db.js';

type Corpo = Record<string, any>;
const erro400 = (msg: string) => Object.assign(new Error(msg), { statusCode: 400 });

// ─── Freezer ──────────────────────────────────────────────────────────────────

/** Retorna o freezer completo: zonas → slots → ocupação atual + última temperatura. */
async function carregarFreezer() {
  const zonas = await q(`
    select z.*,
           coalesce(
             (select row_to_json(t) from (
               select temperatura, registrado_em,
                      u.nome as registrado_por_nome
               from temperatura_registro tr
               join usuario u on u.id = tr.registrado_por
               where tr.zona_id = z.id
               order by tr.registrado_em desc limit 1
             ) t), null
           ) as ultima_temperatura
    from freezer_zona z
    where z.ativo
    order by z.ordem, z.id`);

  const slots = await q(`
    select s.*,
           so.id as ocup_id,
           so.produto_id, so.quantidade_inicial, so.quantidade_atual,
           so.produzido_em, so.validade_dias, so.situacao as ocup_situacao,
           so.descartado_em, so.motivo_descarte,
           p.nome as produto_nome, p.tamanho as produto_tamanho,
           p.temperatura_min, p.temperatura_max,
           b.id as batelada_id,
           (so.produzido_em + make_interval(days => so.validade_dias))::date as vence_em
    from freezer_slot s
    left join slot_ocupacao so on so.slot_id = s.id and so.situacao = 'ativo'
    left join produto p on p.id = so.produto_id
    left join batelada b on b.id = so.batelada_id
    where s.ativo
    order by s.zona_id, s.codigo`);

  return zonas.map((z: any) => ({
    ...z,
    slots: slots.filter((s: any) => s.zona_id === z.id),
  }));
}

// ─── Bateladas ────────────────────────────────────────────────────────────────

const SQL_BATELADA = `
  select b.*, p.nome as produto_nome, p.tamanho as produto_tamanho,
         p.validade_congelado_dias,
         uc.nome as criado_por_nome,
         ui.nome as iniciado_por_nome,
         uf.nome as concluido_por_nome,
         so.id as slot_ocup_id, s.codigo as slot_codigo,
         z.nome as zona_nome
  from batelada b
  join produto p on p.id = b.produto_id
  left join usuario uc on uc.id = b.criado_por
  left join usuario ui on ui.id = b.iniciado_por
  left join usuario uf on uf.id = b.concluido_por
  left join slot_ocupacao so on so.batelada_id = b.id
  left join freezer_slot s on s.id = so.slot_id
  left join freezer_zona z on z.id = s.zona_id`;

// ─── Agente IA ────────────────────────────────────────────────────────────────

async function rodarCerebro(): Promise<{ sugestoes: any[]; alertas: string[]; resumo: string }> {
  // 1. Estoque no freezer por produto
  const freezer = await q(`
    select so.produto_id, p.nome, p.tamanho,
           sum(so.quantidade_atual) as quantidade,
           count(*) filter (where (so.produzido_em + make_interval(days => so.validade_dias)) < now() + interval '3 days') as slots_vencendo,
           count(*) filter (where (so.produzido_em + make_interval(days => so.validade_dias)) < now()) as slots_vencidos
    from slot_ocupacao so
    join produto p on p.id = so.produto_id
    where so.situacao = 'ativo'
    group by so.produto_id, p.nome, p.tamanho`);

  // 2. Demanda média semanal (últimas 4 semanas)
  const demanda = await q(`
    select pi.produto_id, p.nome, p.tamanho,
           round(sum(pi.quantidade) / 4.0) as media_semanal
    from pedido_item pi
    join produto p on p.id = pi.produto_id
    join pedido pd on pd.id = pi.pedido_id
    where pd.entrega_em >= now() - interval '4 weeks'
      and pd.situacao != 'cancelado'
    group by pi.produto_id, p.nome, p.tamanho`);

  // 3. Pedidos confirmados pendentes (já vendidos, ainda não preparados)
  const pendentes = await q(`
    select pi.produto_id,
           sum(pi.quantidade) as quantidade_pedida
    from pedido_item pi
    join pedido pd on pd.id = pi.pedido_id
    where pd.situacao in ('confirmado','em_preparo')
    group by pi.produto_id`);

  // 4. Slots disponíveis no freezer
  const slotsLivres = await q(`
    select z.nome as zona, s.codigo, s.capacidade
    from freezer_slot s
    join freezer_zona z on z.id = s.zona_id
    where s.ativo
      and not exists (
        select 1 from slot_ocupacao so where so.slot_id = s.id and so.situacao = 'ativo'
      )
    order by z.ordem, s.codigo`);

  // 5. Produtos ativos (todos os que podem ser produzidos)
  const produtos = await q(`
    select p.id, p.nome, p.tamanho, p.validade_congelado_dias,
           p.temperatura_min, p.temperatura_max,
           exists(select 1 from ficha_tecnica ft where ft.produto_id = p.id and ft.vigente) as tem_ficha
    from produto p where p.ativo order by p.nome, p.tamanho`);

  // 6. Alertas de temperatura
  const alertasTemp = await q(`
    select z.nome as zona,
           tr.temperatura,
           tr.registrado_em,
           count(so.id) as produtos_em_risco
    from temperatura_registro tr
    join freezer_zona z on z.id = tr.zona_id
    left join freezer_slot s on s.zona_id = z.id
    left join slot_ocupacao so on so.slot_id = s.id and so.situacao = 'ativo'
    left join produto p on p.id = so.produto_id
    where tr.registrado_em = (
      select max(registrado_em) from temperatura_registro tr2 where tr2.zona_id = z.id
    )
    and (tr.temperatura < p.temperatura_min or tr.temperatura > p.temperatura_max)
    group by z.nome, tr.temperatura, tr.registrado_em`);

  // 7. Eficiência recente (perda prevista vs real nas últimas 2 semanas)
  const eficiencia = await q(`
    select b.produto_id, p.nome, p.tamanho,
           round(avg(b.quantidade_real::float / b.unidades_previstas::float * 100), 1) as eficiencia_pct,
           round(avg(b.unidades_previstas - b.quantidade_real), 0) as perda_media_unidades,
           ft.perda_prevista_pct,
           count(*) as lotes_analisados
    from batelada b
    join produto p on p.id = b.produto_id
    join ficha_tecnica ft on ft.produto_id = b.produto_id and ft.vigente
    where b.situacao = 'congelada'
      and b.concluido_em >= now() - interval '2 weeks'
      and b.quantidade_real is not null
      and b.unidades_previstas > 0
    group by b.produto_id, p.nome, p.tamanho, ft.perda_prevista_pct`);

  // 8. Insumos com estoque atual
  const insumos = await q(`
    select i.id, i.nome, i.unidade, i.tipo, i.estoque_minimo,
           coalesce(sum(me.quantidade), 0) as saldo_atual
    from insumo i
    left join movimento_estoque me on me.insumo_id = i.id
    where i.ativo and i.tipo = 'ingrediente'
    group by i.id, i.nome, i.unidade, i.tipo, i.estoque_minimo
    having coalesce(sum(me.quantidade), 0) > 0 or i.estoque_minimo > 0
    order by i.nome`);

  // 9. Slots vencidos (descartes pendentes)
  const vencidos = await q(`
    select so.id, so.quantidade_atual, so.produzido_em, so.validade_dias,
           s.codigo as slot_codigo, z.nome as zona_nome,
           p.nome as produto_nome, p.tamanho as produto_tamanho
    from slot_ocupacao so
    join freezer_slot s on s.id = so.slot_id
    join freezer_zona z on z.id = s.zona_id
    join produto p on p.id = so.produto_id
    where so.situacao = 'ativo'
      and (so.produzido_em + make_interval(days => so.validade_dias)) < now()`);

  const contexto = {
    data_atual: new Date().toLocaleString('pt-BR', { timeZone: 'America/Belem' }),
    estoque_freezer: freezer,
    demanda_media_semanal: demanda,
    pedidos_confirmados_pendentes: pendentes,
    slots_livres: slotsLivres,
    capacidade_livre_total: slotsLivres.reduce((s: number, sl: any) => s + sl.capacidade, 0),
    produtos_ativos: produtos,
    alertas_temperatura: alertasTemp,
    eficiencia_producao: eficiencia,
    estoque_insumos: insumos,
    slots_vencidos: vencidos,
  };

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    // Fallback: cálculo sem IA
    return calcularSugestaoLocal(contexto);
  }

  const client = new Anthropic({ apiKey });
  const msg = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 2048,
    system: `Você é o gerente de produção IA da Grão Pará, uma mini fábrica de salgados em Belém/PA.
Você é a "mente" da operação. Os funcionários são os manipuladores que executam. O gestor acompanha presencialmente e corrige as ações.
Sua função é analisar dados e retornar orientações claras, práticas e em português simples.

Diferencie sempre:
- PERDA (esperada): dentro da perda_prevista_pct da ficha técnica. É normal, faz parte do processo.
- DESPERDÍCIO (evitável): acima da perda prevista. Indica falha no processo que deve ser corrigida.

IMPORTANTE: retorne APENAS JSON válido, sem markdown, sem explicações fora do JSON.`,
    messages: [
      {
        role: 'user',
        content: `Analise os dados abaixo e retorne um JSON com esta estrutura exata:
{
  "sugestoes": [
    {
      "produto_id": número,
      "produto_nome": "Nome Tamanho",
      "quantidade": número de unidades a produzir (0 se não precisar),
      "prioridade": "urgente" | "normal" | "desnecessario",
      "motivo": "explicação curta em 1-2 frases",
      "slot_sugerido": "código do slot ou null"
    }
  ],
  "analise_perdas": [
    {
      "produto_nome": "Nome Tamanho",
      "eficiencia_pct": número,
      "perda_prevista_pct": número,
      "classificacao": "perda_normal" | "desperdicio" | "sem_dados",
      "recomendacao": "o que fazer para melhorar, em 1 frase"
    }
  ],
  "insumos_criticos": [
    {
      "insumo_nome": "nome",
      "saldo_atual": número,
      "unidade": "g/ml/un",
      "alerta": "texto do alerta"
    }
  ],
  "alertas": ["texto do alerta em português"],
  "conduta_diaria": [
    {
      "perfil": "producao" | "expedicao" | "gestor",
      "tarefas": ["tarefa 1", "tarefa 2"]
    }
  ],
  "resumo": "parágrafo de 2-4 frases para o gestor: situação atual, prioridades do dia e ponto de atenção"
}

Regras de sugestão de produção:
- Urgente: estoque_liquido (freezer - pedidos_pendentes) < 0
- Normal: estoque_liquido < demanda_semanal
- Desnecessário: estoque cobre > 2 semanas
- Se não há slots livres: quantidade = 0 e alertar

Regras de análise de perdas:
- eficiencia < (100 - perda_prevista_pct - 2): desperdício, investigar causa
- eficiencia dentro da margem: perda_normal
- Desperdício recorrente no mesmo produto = problema de processo

Regras de insumos:
- Alertar quando saldo < estoque_minimo
- Alertar quando o insumo é necessário para produção urgente mas o saldo parece insuficiente
- Slots vencidos precisam ser descartados imediatamente (risco sanitário)

Conduta diária:
- Produção: o que produzir hoje, em que ordem, cuidados específicos
- Expedição: quais slots retirar (FEFO), quais pedidos priorizar
- Gestor: o que verificar, o que corrigir, decisões necessárias

DADOS:
${JSON.stringify(contexto, null, 2)}`,
      },
    ],
  });

  try {
    const texto = (msg.content[0] as any).text;
    return JSON.parse(texto);
  } catch {
    return calcularSugestaoLocal(contexto);
  }
}

function calcularSugestaoLocal(ctx: any): { sugestoes: any[]; alertas: string[]; resumo: string } {
  const alertas: string[] = [];
  const sugestoes: any[] = [];

  // Slots vencendo
  for (const f of ctx.estoque_freezer) {
    if (Number(f.slots_vencidos) > 0) alertas.push(`${f.nome} ${f.tamanho}: ${f.slots_vencidos} slot(s) vencido(s) — descartar imediatamente.`);
    if (Number(f.slots_vencendo) > 0) alertas.push(`${f.nome} ${f.tamanho}: ${f.slots_vencendo} slot(s) vence(m) em 3 dias — priorizar em pedidos.`);
  }
  if (ctx.alertas_temperatura.length > 0) {
    for (const a of ctx.alertas_temperatura) alertas.push(`Temperatura fora da faixa na ${a.zona}: ${a.temperatura}°C.`);
  }
  if (ctx.capacidade_livre_total === 0) alertas.push('Freezer cheio! Sem slots disponíveis para nova produção.');

  for (const p of ctx.produtos_ativos) {
    if (!p.tem_ficha) continue;
    const estoque = Number(ctx.estoque_freezer.find((f: any) => f.produto_id === p.id)?.quantidade ?? 0);
    const demanda = Number(ctx.demanda_media_semanal.find((d: any) => d.produto_id === p.id)?.media_semanal ?? 0);
    const pedido = Number(ctx.pedidos_confirmados_pendentes.find((pp: any) => pp.produto_id === p.id)?.quantidade_pedida ?? 0);
    const liquido = estoque - pedido;
    const necessidade = Math.max(0, Math.ceil(demanda - liquido));
    const slot = ctx.slots_livres[0] ?? null;
    sugestoes.push({
      produto_id: p.id,
      produto_nome: `${p.nome} ${p.tamanho}`,
      quantidade: necessidade,
      prioridade: liquido < 0 ? 'urgente' : necessidade === 0 ? 'desnecessario' : 'normal',
      motivo: necessidade === 0 ? `Estoque (${estoque}) cobre demanda semanal (${demanda}).` : `Estoque líquido (${liquido}) abaixo da demanda semanal (${demanda}).`,
      slot_sugerido: necessidade > 0 ? slot?.codigo ?? null : null,
    });
  }

  const urgentes = sugestoes.filter((s) => s.prioridade === 'urgente').length;
  const normais = sugestoes.filter((s) => s.prioridade === 'normal').length;
  const resumo = urgentes > 0
    ? `${urgentes} produto(s) com estoque abaixo dos pedidos já vendidos — produção urgente necessária. ${normais > 0 ? `Mais ${normais} produto(s) precisam de reposição normal.` : ''} ${alertas.length > 0 ? 'Verifique os alertas de vencimento.' : ''}`
    : normais > 0
      ? `Situação sob controle. ${normais} produto(s) precisam de reposição esta semana. ${alertas.length > 0 ? 'Verifique os alertas.' : ''}`
      : 'Estoque do freezer está bem abastecido. Nenhuma produção urgente necessária hoje.';

  return { sugestoes, alertas, resumo };
}

// ─── Registro das rotas ───────────────────────────────────────────────────────

export async function registrarProducao(app: FastifyInstance) {

  // ── Freezer ──────────────────────────────────────────────────────────────

  app.get('/api/freezer', { preHandler: exigir('gestor', 'producao', 'expedicao') }, async () =>
    carregarFreezer());

  app.post('/api/freezer/zonas', { preHandler: exigir('gestor') }, async (req) => {
    const b = req.body as Corpo;
    if (!String(b.nome ?? '').trim()) throw erro400('Informe o nome da zona.');
    const [z] = await q(
      `insert into freezer_zona (nome, descricao, ordem) values ($1,$2,$3) returning *`,
      [String(b.nome).trim(), b.descricao ?? '', Number(b.ordem) || 0]);
    await auditar(pool, req.usuario!.id, 'criou', 'freezer_zona', z.id, z);
    return z;
  });

  app.put('/api/freezer/zonas/:id', { preHandler: exigir('gestor') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const b = req.body as Corpo;
    const campos: Corpo = {};
    for (const k of ['nome', 'descricao', 'ordem', 'ativo']) {
      if (b[k] !== undefined) campos[k] = k === 'nome' ? String(b[k]).trim() : b[k];
    }
    const cols = Object.keys(campos);
    if (!cols.length) return reply.code(400).send({ erro: 'Nenhum campo para alterar.' });
    const [z] = await q(
      `update freezer_zona set ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1 returning *`,
      [id, ...Object.values(campos)]);
    if (!z) return reply.code(404).send({ erro: 'Zona não encontrada.' });
    await auditar(pool, req.usuario!.id, 'alterou', 'freezer_zona', id, campos);
    return z;
  });

  app.post('/api/freezer/zonas/:id/slots', { preHandler: exigir('gestor') }, async (req, reply) => {
    const zona_id = Number((req.params as Corpo).id);
    const b = req.body as Corpo;
    if (!String(b.codigo ?? '').trim()) throw erro400('Informe o código do slot (ex: A1).');
    if (!Number(b.capacidade) || Number(b.capacidade) < 1) throw erro400('Capacidade deve ser maior que zero.');
    const [z] = await q('select id from freezer_zona where id = $1 and ativo', [zona_id]);
    if (!z) return reply.code(404).send({ erro: 'Zona não encontrada.' });
    const [s] = await q(
      `insert into freezer_slot (zona_id, codigo, capacidade, descricao) values ($1,$2,$3,$4) returning *`,
      [zona_id, String(b.codigo).trim().toUpperCase(), Number(b.capacidade), b.descricao ?? '']);
    await auditar(pool, req.usuario!.id, 'criou', 'freezer_slot', s.id, s);
    return s;
  });

  app.put('/api/freezer/slots/:id', { preHandler: exigir('gestor') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const b = req.body as Corpo;
    const campos: Corpo = {};
    for (const k of ['codigo', 'capacidade', 'descricao', 'ativo']) {
      if (b[k] !== undefined) campos[k] = k === 'codigo' ? String(b[k]).trim().toUpperCase() : b[k];
    }
    const cols = Object.keys(campos);
    if (!cols.length) return reply.code(400).send({ erro: 'Nenhum campo para alterar.' });
    const [s] = await q(
      `update freezer_slot set ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1 returning *`,
      [id, ...Object.values(campos)]);
    if (!s) return reply.code(404).send({ erro: 'Slot não encontrado.' });
    await auditar(pool, req.usuario!.id, 'alterou', 'freezer_slot', id, campos);
    return s;
  });

  app.post('/api/freezer/temperatura', { preHandler: exigir('gestor', 'producao') }, async (req, reply) => {
    const b = req.body as Corpo;
    const zona_id = Number(b.zona_id);
    const temperatura = Number(b.temperatura);
    if (!zona_id) return reply.code(400).send({ erro: 'Informe a zona.' });
    if (isNaN(temperatura)) return reply.code(400).send({ erro: 'Informe a temperatura.' });
    const [t] = await q(
      `insert into temperatura_registro (zona_id, temperatura, registrado_por) values ($1,$2,$3) returning *`,
      [zona_id, temperatura, req.usuario!.id]);
    await auditar(pool, req.usuario!.id, 'registrou temperatura', 'freezer_zona', zona_id, { temperatura });
    return t;
  });

  // ── Slot ocupação (expedição) ─────────────────────────────────────────────

  app.put('/api/slot_ocupacao/:id/retirar', { preHandler: exigir('gestor', 'expedicao') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const quantidade = Number((req.body as Corpo).quantidade);
    if (!quantidade || quantidade < 1) return reply.code(400).send({ erro: 'Informe a quantidade a retirar.' });
    return tx(async (c) => {
      const [so] = await q('select * from slot_ocupacao where id = $1', [id], c);
      if (!so) return reply.code(404).send({ erro: 'Slot não encontrado.' });
      if (so.situacao !== 'ativo') return reply.code(400).send({ erro: 'Este slot não está ativo.' });
      if (quantidade > so.quantidade_atual) return reply.code(400).send({ erro: `Só há ${so.quantidade_atual} unidades neste slot.` });
      const nova = so.quantidade_atual - quantidade;
      const [atualizado] = await q(
        `update slot_ocupacao set quantidade_atual = $2, situacao = case when $2 = 0 then 'consumido' else situacao end where id = $1 returning *`,
        [id, nova], c);
      await auditar(c, req.usuario!.id, 'retirou do slot', 'slot_ocupacao', id, { quantidade, restante: nova });
      return atualizado;
    });
  });

  app.put('/api/slot_ocupacao/:id/descartar', { preHandler: exigir('gestor') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const { motivo } = req.body as Corpo;
    return tx(async (c) => {
      const [so] = await q('select * from slot_ocupacao where id = $1', [id], c);
      if (!so) return reply.code(404).send({ erro: 'Slot não encontrado.' });
      const [atualizado] = await q(
        `update slot_ocupacao set situacao = 'descartado', descartado_em = now(), motivo_descarte = $2 where id = $1 returning *`,
        [id, motivo ?? ''], c);
      await auditar(c, req.usuario!.id, 'descartou slot', 'slot_ocupacao', id, { motivo });
      return atualizado;
    });
  });

  // ── Bateladas ─────────────────────────────────────────────────────────────

  app.get('/api/bateladas', { preHandler: exigir('gestor', 'producao') }, async (req) => {
    const qs = req.query as Corpo;
    const rows = await q(
      `${SQL_BATELADA}
       where ($1::text is null or b.situacao = $1)
         and ($2::date is null or b.criado_em::date = $2::date)
       order by b.criado_em desc`,
      [qs.situacao || null, qs.data || null]);
    return rows;
  });

  app.post('/api/bateladas', { preHandler: exigir('gestor') }, async (req) => {
    const b = req.body as Corpo;
    if (!b.produto_id) throw erro400('Informe o produto.');
    if (!Number(b.quantidade_planejada) || Number(b.quantidade_planejada) < 1) throw erro400('Informe a quantidade planejada.');
    const [bat] = await q(
      `insert into batelada (produto_id, unidades_previstas, quantidade_planejada, dia, observacao, criado_por, situacao)
       values ($1,$2,$2,$3,$4,$5,'planejada') returning *`,
      [Number(b.produto_id), Number(b.quantidade_planejada),
       b.dia || new Date().toISOString().slice(0, 10),
       b.observacao ?? '', req.usuario!.id]);
    await auditar(pool, req.usuario!.id, 'criou', 'batelada', bat.id, bat);
    return bat;
  });

  app.put('/api/bateladas/:id/iniciar', { preHandler: exigir('gestor', 'producao') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    return tx(async (c) => {
      const [bat] = await q('select * from batelada where id = $1', [id], c);
      if (!bat) return reply.code(404).send({ erro: 'Batelada não encontrada.' });
      if (bat.situacao !== 'planejada') return reply.code(400).send({ erro: 'Só bateladas planejadas podem ser iniciadas.' });
      const [atualizado] = await q(
        `update batelada set situacao = 'em_producao', etapa = 'massa_pronta', iniciado_por = $2, iniciada_em = now() where id = $1 returning *`,
        [id, req.usuario!.id], c);
      await auditar(c, req.usuario!.id, 'iniciou', 'batelada', id, {});
      return atualizado;
    });
  });

  app.put('/api/bateladas/:id/concluir', { preHandler: exigir('gestor', 'producao') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const quantidade_real = Number((req.body as Corpo).quantidade_real);
    if (!quantidade_real || quantidade_real < 1) return reply.code(400).send({ erro: 'Informe a quantidade real produzida.' });
    return tx(async (c) => {
      const [bat] = await q('select * from batelada where id = $1', [id], c);
      if (!bat) return reply.code(404).send({ erro: 'Batelada não encontrada.' });
      if (bat.situacao !== 'em_producao') return reply.code(400).send({ erro: 'Só bateladas em produção podem ser concluídas.' });
      const [atualizado] = await q(
        `update batelada set situacao = 'congelada', etapa = 'lote_fechado',
                             quantidade_real = $2, concluido_por = $3, concluido_em = now()
         where id = $1 returning *`,
        [id, quantidade_real, req.usuario!.id], c);
      // Calcula insumos da ficha técnica × quantidade real
      const itens = await q(`
        select fi.insumo_id, i.unidade,
               fi.quantidade_por_unidade * $1 as quantidade_teorica
        from ficha_tecnica ft
        join ficha_item fi on fi.ficha_id = ft.id
        join insumo i on i.id = fi.insumo_id
        where ft.produto_id = $2 and ft.vigente
          and fi.insumo_id is not null`,
        [quantidade_real, bat.produto_id], c);
      for (const it of itens) {
        await c.query(
          `insert into batelada_insumo (batelada_id, insumo_id, quantidade_teorica, unidade)
           values ($1,$2,$3,$4)`,
          [id, it.insumo_id, it.quantidade_teorica, it.unidade]);
      }
      await auditar(c, req.usuario!.id, 'concluiu', 'batelada', id, { quantidade_real });
      return { ...atualizado, insumos: itens };
    });
  });

  app.post('/api/bateladas/:id/alocar', { preHandler: exigir('gestor', 'producao') }, async (req, reply) => {
    const batelada_id = Number((req.params as Corpo).id);
    const { slot_id } = req.body as Corpo;
    if (!slot_id) return reply.code(400).send({ erro: 'Informe o slot.' });
    return tx(async (c) => {
      const [bat] = await q('select * from batelada where id = $1', [batelada_id], c);
      if (!bat) return reply.code(404).send({ erro: 'Batelada não encontrada.' });
      if (bat.situacao !== 'congelada') return reply.code(400).send({ erro: 'Só bateladas congeladas podem ser alocadas.' });
      // Verifica se já foi alocada
      const [jaAloc] = await q('select id from slot_ocupacao where batelada_id = $1', [batelada_id], c);
      if (jaAloc) return reply.code(400).send({ erro: 'Esta batelada já está alocada em um slot.' });
      // Verifica se slot está livre
      const [slotOcup] = await q(
        'select id from slot_ocupacao where slot_id = $1 and situacao = $2',
        [Number(slot_id), 'ativo'], c);
      if (slotOcup) return reply.code(400).send({ erro: 'Este slot já está ocupado.' });
      const [slot] = await q('select * from freezer_slot where id = $1 and ativo', [Number(slot_id)], c);
      if (!slot) return reply.code(404).send({ erro: 'Slot não encontrado.' });
      // Verifica capacidade
      const quantidade = bat.quantidade_real ?? bat.unidades_previstas;
      if (quantidade > slot.capacidade) return reply.code(400).send({ erro: `Capacidade do slot (${slot.capacidade}) insuficiente para ${quantidade} unidades.` });
      const [prod] = await q('select validade_congelado_dias from produto where id = $1', [bat.produto_id], c);
      const [oc] = await q(
        `insert into slot_ocupacao
           (slot_id, batelada_id, produto_id, quantidade_inicial, quantidade_atual, validade_dias, criado_por)
         values ($1,$2,$3,$4,$4,$5,$6) returning *`,
        [Number(slot_id), batelada_id, bat.produto_id, quantidade, prod.validade_congelado_dias, req.usuario!.id], c);
      await auditar(c, req.usuario!.id, 'alocou slot', 'batelada', batelada_id, { slot_id, quantidade });
      return oc;
    });
  });

  app.put('/api/bateladas/:id/cancelar', { preHandler: exigir('gestor') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    return tx(async (c) => {
      const [bat] = await q('select * from batelada where id = $1', [id], c);
      if (!bat) return reply.code(404).send({ erro: 'Batelada não encontrada.' });
      if (bat.situacao === 'congelada') return reply.code(400).send({ erro: 'Batelada já congelada. Para remover do freezer, use descartar no slot.' });
      const [atualizado] = await q(
        `update batelada set situacao = 'cancelada' where id = $1 returning *`, [id], c);
      await auditar(c, req.usuario!.id, 'cancelou', 'batelada', id, {});
      return atualizado;
    });
  });

  // ── Relatório diário ─────────────────────────────────────────────────────

  app.get('/api/producao/relatorio', { preHandler: exigir('gestor', 'producao') }, async (req) => {
    const data = String((req.query as Corpo).data || new Date().toISOString().slice(0, 10));
    const lotes = await q(`
      ${SQL_BATELADA}
      where b.concluido_em::date = $1
      order by b.concluido_em`, [data]);
    const insumos = await q(`
      select bi.batelada_id, bi.insumo_id, i.nome as insumo_nome,
             bi.quantidade_teorica, bi.unidade
      from batelada_insumo bi
      join insumo i on i.id = bi.insumo_id
      where bi.batelada_id = any(
        select id from batelada where concluido_em::date = $1
      )`, [data]);
    const slots = await q(`
      select so.*, s.codigo as slot_codigo, z.nome as zona_nome,
             p.nome as produto_nome, p.tamanho as produto_tamanho,
             (so.produzido_em + make_interval(days => so.validade_dias))::date as vence_em
      from slot_ocupacao so
      join freezer_slot s on s.id = so.slot_id
      join freezer_zona z on z.id = s.zona_id
      join produto p on p.id = so.produto_id
      where so.criado_em::date = $1`, [data]);
    return {
      data,
      lotes: lotes.map((l: any) => ({
        ...l,
        insumos: insumos.filter((i: any) => i.batelada_id === l.id),
      })),
      slots_alocados: slots,
      total_produzido: lotes.reduce((s: number, l: any) => s + (l.quantidade_real ?? 0), 0),
      total_lotes: lotes.length,
    };
  });

  // ── Cérebro IA ───────────────────────────────────────────────────────────

  app.post('/api/producao/cerebro', { preHandler: exigir('gestor') }, async () => {
    return rodarCerebro();
  });

  app.get('/api/producao/fefo/:produto_id', { preHandler: exigir('gestor', 'expedicao') }, async (req) => {
    const produto_id = Number((req.params as Corpo).produto_id);
    return q(`
      select so.id, so.quantidade_atual, so.produzido_em, so.validade_dias,
             s.codigo as slot_codigo, z.nome as zona_nome,
             (so.produzido_em + make_interval(days => so.validade_dias))::date as vence_em,
             (so.produzido_em + make_interval(days => so.validade_dias)) - now() as tempo_restante
      from slot_ocupacao so
      join freezer_slot s on s.id = so.slot_id
      join freezer_zona z on z.id = s.zona_id
      where so.produto_id = $1 and so.situacao = 'ativo' and so.quantidade_atual > 0
      order by so.produzido_em asc`, [produto_id]);
  });
}
