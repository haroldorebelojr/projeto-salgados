import type { FastifyInstance } from 'fastify';
import { ehGestor, exigir, gerarHash } from '../auth.js';
import { carregarBase, fracao, parametros } from '../base.js';
import { auditar, type Cx, pool, q, tx } from '../db.js';
import { consumoPorUnidade, custoComPerda, custoDireto, custoIndireto, precoMinimo } from '../dominio/calculos.js';

type Corpo = Record<string, any>;
const EXIB = new Set(['g', 'kg', 'ml', 'L']);
const exib = (v: unknown) => (typeof v === 'string' && EXIB.has(v) ? v : null);
const escolher = (corpo: Corpo, campos: string[]) =>
  Object.fromEntries(campos.filter((c) => corpo[c] !== undefined).map((c) => [c, corpo[c] === '' && c.endsWith('_id') ? null : corpo[c]]));

async function inserir(tabela: string, dados: Corpo, cx: Cx = pool) {
  const cols = Object.keys(dados);
  const [linha] = await q(
    `insert into ${tabela} (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning *`,
    Object.values(dados), cx);
  return linha;
}

async function atualizar(tabela: string, id: number, dados: Corpo, cx: Cx = pool) {
  const cols = Object.keys(dados);
  if (!cols.length) return (await q(`select * from ${tabela} where id = $1`, [id], cx))[0];
  const [linha] = await q(
    `update ${tabela} set ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} where id = $1 returning *`,
    [id, ...Object.values(dados)], cx);
  return linha;
}

type Ctx = { novo: boolean; usuarioId: number; cx: Cx };
interface Ganchos {
  /** Roda antes de gravar; lançar erro cancela tudo. */
  antes?: (id: number | null, corpo: Corpo, ctx: Ctx) => Promise<void>;
  /** Roda depois de gravar, na mesma transação: se falhar, o cadastro não fica pela metade. */
  depois?: (id: number, corpo: Corpo, ctx: Ctx) => Promise<void>;
}

/** CRUD simples: lista, cria e altera. Ninguém apaga; desativa (ativo = false). Cada gravação é uma transação. */
function crud(app: FastifyInstance, rota: string, tabela: string, campos: string[], g: Ganchos = {}) {
  app.post(`/api/${rota}`, { preHandler: exigir('gestor') }, async (req) => tx(async (c) => {
    const corpo = req.body as Corpo;
    const ctx: Ctx = { novo: true, usuarioId: req.usuario!.id, cx: c };
    await g.antes?.(null, corpo, ctx);
    const linha = await inserir(tabela, escolher(corpo, campos), c);
    await g.depois?.(linha.id, corpo, ctx);
    await auditar(c, req.usuario!.id, 'criou', tabela, linha.id, linha);
    return linha;
  }));
  app.put(`/api/${rota}/:id`, { preHandler: exigir('gestor') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const corpo = req.body as Corpo;
    const linha = await tx(async (c) => {
      const ctx: Ctx = { novo: false, usuarioId: req.usuario!.id, cx: c };
      await g.antes?.(id, corpo, ctx);
      const l = await atualizar(tabela, id, escolher(corpo, campos), c);
      if (!l) return null;
      await g.depois?.(id, corpo, ctx);
      await auditar(c, req.usuario!.id, 'alterou', tabela, id, { ...corpo, foto: corpo.foto ? '(nova foto)' : corpo.foto });
      return l;
    });
    if (!linha) return reply.code(404).send({ erro: 'Registro não encontrado.' });
    return linha;
  });
}

/** Troca os códigos de barras do insumo pelos informados (texto com códigos separados por vírgula, espaço ou linha). */
async function gravarCodigos(insumoId: number, corpo: Corpo, cx: Cx) {
  if (corpo.codigos === undefined) return;
  const codigos = [...new Set(String(corpo.codigos ?? '').split(/[^0-9]+/).filter(Boolean))];
  const ruim = codigos.find((c) => c.length < 8 || c.length > 14);
  if (ruim) throw Object.assign(new Error(`Código de barras inválido: ${ruim}. Use os 8 a 14 números impressos sob as barras.`), { statusCode: 400 });
  const emUso = codigos.length ? await q(
    `select c.codigo, i.nome from insumo_codigo c join insumo i on i.id = c.insumo_id where c.codigo = any($1::text[]) and c.insumo_id <> $2`,
    [codigos, insumoId], cx) : [];
  if (emUso.length) throw Object.assign(new Error(`O código ${emUso[0].codigo} já está no insumo "${emUso[0].nome}".`), { statusCode: 400 });
  await cx.query('delete from insumo_codigo where insumo_id = $1', [insumoId]);
  for (const cod of codigos) await cx.query('insert into insumo_codigo (codigo, insumo_id) values ($1,$2)', [cod, insumoId]);
}

/** Foto enviada pelo navegador como data URL já reduzida. '' remove a foto; ausente não mexe. */
async function gravarFoto(insumoId: number, corpo: Corpo, cx: Cx) {
  if (corpo.foto === undefined) return;
  if (!corpo.foto) { await q('delete from insumo_foto where insumo_id = $1', [insumoId], cx); return; }
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(corpo.foto));
  if (!m) throw Object.assign(new Error('A foto precisa ser uma imagem JPG, PNG ou WebP.'), { statusCode: 400 });
  const dados = Buffer.from(m[2], 'base64');
  if (dados.length > 500_000) throw Object.assign(new Error('Foto grande demais. Tire outra ou escolha uma imagem menor.'), { statusCode: 400 });
  await q(
    `insert into insumo_foto (insumo_id, tipo, dados) values ($1,$2,$3)
     on conflict (insumo_id) do update set tipo = excluded.tipo, dados = excluded.dados, atualizada_em = now()`,
    [insumoId, m[1], dados], cx);
}

export async function registrarCadastros(app: FastifyInstance) {
  // ---------- Fornecedores ----------
  // Custos do mês (energia, internet, aluguel, salários…): só o gestor vê e altera.
  app.get('/api/custos-mensais', { preHandler: exigir('gestor') }, async () => q('select * from custo_mensal order by tipo, nome'));
  crud(app, 'custos-mensais', 'custo_mensal', ['nome', 'tipo', 'valor', 'ativo']);

  crud(app, 'fornecedores', 'fornecedor', ['nome', 'contato', 'whatsapp', 'prazo_entrega_dias', 'ativo']);
  app.get('/api/fornecedores', { preHandler: exigir() }, async () =>
    q(`select f.*, coalesce((select json_agg(i.id order by i.nome) from insumo i where i.fornecedor_id = f.id and i.ativo), '[]') as insumo_ids
       from fornecedor f order by f.ativo desc, f.nome`));

  // Vincula insumos já cadastrados a este fornecedor (fornecedor fixo). Os que saem da lista ficam sem fornecedor;
  // os que vinham de outro fornecedor passam para este.
  app.put('/api/fornecedores/:id/insumos', { preHandler: exigir('gestor') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const ids: number[] = [...new Set<number>(((req.body as Corpo).insumo_ids ?? []).map(Number).filter(Boolean))];
    return tx(async (c) => {
      const f = await c.query('select 1 from fornecedor where id = $1', [id]);
      if (!f.rowCount) return reply.code(404).send({ erro: 'Fornecedor não encontrado.' });
      await c.query('update insumo set fornecedor_id = null where fornecedor_id = $1 and not (id = any($2::int[]))', [id, ids]);
      await c.query('update insumo set fornecedor_id = $1 where id = any($2::int[])', [id, ids]);
      await auditar(c, req.usuario!.id, 'vinculou insumos', 'fornecedor', id, ids);
      return { ok: true, vinculados: ids.length };
    });
  });

  // ---------- Insumos (inclui embalagens) ----------
  crud(app, 'insumos', 'insumo', ['nome', 'tipo', 'unidade', 'embalagem_nome', 'embalagem_qtd', 'fornecedor_id',
    'ultimo_preco', 'preco_estimado', 'estoque_minimo', 'alergenico', 'ativo'],
    {
      // A medida (peso, volume ou unidade) não muda depois que o material já foi usado: os números gravados perderiam o sentido.
      antes: async (id, corpo, ctx) => {
        if (id == null || corpo.unidade === undefined) return;
        const [a] = await q<{ unidade: string; usos: number }>(
          `select i.unidade,
             (select count(*) from movimento_estoque m where m.insumo_id = i.id)
           + (select count(*) from receita_base_item r where r.insumo_id = i.id)
           + (select count(*) from ficha_item f where f.insumo_id = i.id)
           + (select count(*) from compra_item ci where ci.insumo_id = i.id) as usos
           from insumo i where i.id = $1`, [id], ctx.cx);
        if (a && a.unidade !== corpo.unidade && Number(a.usos) > 0) {
          throw Object.assign(new Error('Este material já tem estoque, receita ou compra lançada; a medida (peso, volume ou unidade) não pode mais mudar. Cadastre um material novo.'), { statusCode: 400 });
        }
      },
      depois: async (id, corpo, ctx) => {
        await gravarCodigos(id, corpo, ctx.cx); await gravarFoto(id, corpo, ctx.cx);
        // "Quanto tenho agora": no cadastro novo, a quantidade inicial já entra no estoque como movimento.
        const inicial = Number(corpo.estoque_inicial);
        if (ctx.novo && inicial > 0) {
          await q(`insert into movimento_estoque (insumo_id, tipo, quantidade, origem, usuario_id) values ($1,'ajuste',$2,'estoque inicial',$3)`,
            [id, inicial, ctx.usuarioId], ctx.cx);
        }
      },
    });

  app.get('/api/insumos/:id/foto', { preHandler: exigir() }, async (req, reply) => {
    const [f] = await q('select tipo, dados from insumo_foto where insumo_id = $1', [Number((req.params as Corpo).id) || 0]);
    if (!f) return reply.code(404).send({ erro: 'Este insumo não tem foto.' });
    return reply.header('Content-Type', f.tipo).header('Cache-Control', 'private, max-age=31536000, immutable').send(f.dados);
  });

  // Leitor de código de barras: acha o insumo pelo código do produto.
  app.get('/api/insumos/por-codigo/:codigo', { preHandler: exigir() }, async (req, reply) => {
    const [i] = await q(
      `select i.id, i.nome, i.unidade, i.embalagem_nome, i.embalagem_qtd from insumo_codigo c join insumo i on i.id = c.insumo_id where c.codigo = $1`,
      [String((req.params as Corpo).codigo).replace(/\D/g, '')]);
    if (!i) return reply.code(404).send({ erro: 'Nenhum insumo cadastrado com este código de barras.' });
    return i;
  });
  app.get('/api/insumos', { preHandler: exigir() }, async (req) => {
    const linhas = await q(
      `select i.*, f.nome as fornecedor_nome,
         coalesce((select string_agg(c.codigo, ', ' order by c.codigo) from insumo_codigo c where c.insumo_id = i.id), '') as codigos,
         (select extract(epoch from ft.atualizada_em)::bigint from insumo_foto ft where ft.insumo_id = i.id) as foto_v
       from insumo i left join fornecedor f on f.id = i.fornecedor_id
       order by i.ativo desc, i.tipo desc, i.nome`);
    // Funcionários não veem preços.
    return ehGestor(req) ? linhas : linhas.map(({ ultimo_preco, preco_estimado, ...resto }) => resto);
  });

  // ---------- Usuários ----------
  const publico = `id, nome, perfil, email, ativo, (pin_hash is not null) as tem_pin, (senha_hash is not null) as tem_senha`;
  app.get('/api/usuarios', { preHandler: exigir('gestor') }, async () =>
    q(`select ${publico} from usuario order by ativo desc, nome`));

  const dadosUsuario = (b: Corpo) => {
    const d: Corpo = escolher(b, ['nome', 'perfil', 'ativo']);
    if (b.email !== undefined) d.email = b.email ? String(b.email).trim().toLowerCase() : null;
    if (b.senha) {
      if (String(b.senha).length < 8) throw Object.assign(new Error('A senha precisa ter pelo menos 8 caracteres.'), { statusCode: 400 });
      d.senha_hash = gerarHash(String(b.senha));
    }
    if (b.pin) {
      if (!/^\d{4,6}$/.test(String(b.pin))) throw Object.assign(new Error('O PIN precisa ter de 4 a 6 números.'), { statusCode: 400 });
      d.pin_hash = gerarHash(String(b.pin));
    }
    return d;
  };
  // Gestor vê preços e custos: entra só com e-mail e senha. PIN de 4 números é para a equipe.
  const semPinParaGestor = (perfil: string, b: Corpo, d: Corpo) => {
    if (perfil !== 'gestor') return;
    if (b.pin) throw Object.assign(new Error('Gestor entra com e-mail e senha, sem PIN: o PIN é curto demais para proteger preços e custos.'), { statusCode: 400 });
    d.pin_hash = null;
  };
  app.post('/api/usuarios', { preHandler: exigir('gestor') }, async (req) => {
    const d0 = dadosUsuario(req.body as Corpo);
    semPinParaGestor(String(d0.perfil), req.body as Corpo, d0);
    if (d0.perfil === 'gestor' && (!d0.email || !d0.senha_hash)) throw Object.assign(new Error('Gestor precisa de e-mail e senha.'), { statusCode: 400 });
    const u = await inserir('usuario', d0);
    await auditar(pool, req.usuario!.id, 'criou', 'usuario', u.id, { nome: u.nome, perfil: u.perfil });
    return (await q(`select ${publico} from usuario where id = $1`, [u.id]))[0];
  });
  app.put('/api/usuarios/:id', { preHandler: exigir('gestor') }, async (req, reply) => {
    const id = Number((req.params as Corpo).id);
    const b = req.body as Corpo;
    if (id === req.usuario!.id && (b.ativo === false || (b.perfil && b.perfil !== 'gestor'))) {
      return reply.code(400).send({ erro: 'Você não pode desativar nem rebaixar o próprio acesso.' });
    }
    const [atual] = await q<{ perfil: string }>('select perfil from usuario where id = $1', [id]);
    if (!atual) return reply.code(404).send({ erro: 'Usuário não encontrado.' });
    const d = dadosUsuario(b);
    semPinParaGestor(String(d.perfil ?? atual.perfil), b, d);
    await atualizar('usuario', id, d);
    // Desativou, trocou senha, PIN ou perfil: as outras sessões dessa pessoa caem na hora.
    if (b.ativo === false || b.senha || b.pin || (b.perfil && b.perfil !== atual.perfil)) {
      await q('delete from sessao where usuario_id = $1 and token <> $2', [id, id === req.usuario!.id ? req.cookies.sessao ?? '' : '']);
    }
    await auditar(pool, req.usuario!.id, 'alterou', 'usuario', id,
      { ...b, senha: b.senha ? '***' : undefined, pin: b.pin ? '***' : undefined });
    return (await q(`select ${publico} from usuario where id = $1`, [id]))[0];
  });

  // ---------- Parâmetros ----------
  app.get('/api/parametros', { preHandler: exigir('gestor') }, async () => q(`select * from parametro where chave not in ('fichas_iniciais','precos_iniciais','precos_sugeridos') order by chave`));
  app.put('/api/parametros/:chave', { preHandler: exigir('gestor') }, async (req, reply) => {
    const chave = (req.params as Corpo).chave;
    const [p] = await q('update parametro set valor = $2 where chave = $1 returning *', [chave, String((req.body as Corpo).valor ?? '')]);
    if (!p) return reply.code(404).send({ erro: 'Parâmetro não encontrado.' });
    await auditar(pool, req.usuario!.id, 'alterou', 'parametro', chave, p);
    return p;
  });

  // ---------- Receitas base ----------
  app.get('/api/receitas', { preHandler: exigir('gestor', 'producao') }, async (req) => {
    const base = await carregarBase();
    const linhas = await q('select * from receita_base order by ativo desc, tipo, nome');
    const gestor = ehGestor(req);
    return linhas.map((r) => {
      const itens = (base.receitas.get(r.id)?.itens ?? []).map((it) => {
        const ins = base.insumos.get(it.insumoId)!;
        return { insumo_id: it.insumoId, nome: ins.nome, unidade: ins.unidade, quantidade: it.quantidade, unidade_exibicao: it.exib ?? null };
      });
      if (!gestor) return { ...r, itens };
      const custo = custoDireto(new Map(itens.map((i) => [i.insumo_id, i.quantidade])), base.insumos);
      return { ...r, itens, custo_total: custo, custo_por_kg: (custo / r.rendimento_g) * 1000 };
    });
  });

  const salvarReceita = async (req: any, id?: number) => {
    const b = req.body as Corpo;
    const itens: { insumo_id: number; quantidade: number; unidade_exibicao?: string }[] = b.itens ?? [];
    if (!itens.length) throw Object.assign(new Error('Informe pelo menos um ingrediente.'), { statusCode: 400 });
    return tx(async (c) => {
      const dados: Corpo = escolher(b, ['nome', 'tipo', 'rendimento_g', 'modo_preparo', 'ativo']);
      if (b.rendimento_exibicao !== undefined) dados.rendimento_exibicao = b.rendimento_exibicao === 'kg' ? 'kg' : b.rendimento_exibicao === 'g' ? 'g' : null;
      const cols = Object.keys(dados);
      let rid = id;
      if (rid) {
        await c.query(`update receita_base set ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`, [rid, ...Object.values(dados)]);
        await c.query('delete from receita_base_item where receita_id = $1', [rid]);
      } else {
        const r = await c.query(
          `insert into receita_base (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning id`,
          Object.values(dados));
        rid = r.rows[0].id as number;
      }
      for (const it of itens) {
        await c.query('insert into receita_base_item (receita_id, insumo_id, quantidade, unidade_exibicao) values ($1,$2,$3,$4)',
          [rid, it.insumo_id, it.quantidade, exib(it.unidade_exibicao)]);
      }
      await auditar(c, req.usuario.id, id ? 'alterou' : 'criou', 'receita_base', rid, b);
      return { id: rid };
    });
  };
  app.post('/api/receitas', { preHandler: exigir('gestor') }, (req) => salvarReceita(req));
  app.put('/api/receitas/:id', { preHandler: exigir('gestor') }, (req) => salvarReceita(req, Number((req.params as Corpo).id)));

  // ---------- Produtos e fichas técnicas ----------
  crud(app, 'produtos', 'produto', ['nome', 'tipo', 'categoria', 'tamanho', 'peso_g', 'formato', 'bico', 'validade_dias',
    'alergenico', 'ordem_recheio', 'codigo', 'descricao', 'preco_venda_cento', 'ativo'], {
    depois: async (id, corpo, ctx) => {
      if (corpo.foto === undefined) return;
      if (!corpo.foto) { await q('delete from produto_foto where produto_id = $1', [id], ctx.cx); return; }
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(corpo.foto));
      if (!m) throw Object.assign(new Error('A foto precisa ser uma imagem JPG, PNG ou WebP.'), { statusCode: 400 });
      const dados = Buffer.from(m[2], 'base64');
      if (dados.length > 500_000) throw Object.assign(new Error('Foto grande demais. Tire outra ou escolha uma menor.'), { statusCode: 400 });
      await q(
        `insert into produto_foto (produto_id, tipo, dados) values ($1,$2,$3)
         on conflict (produto_id) do update set tipo = excluded.tipo, dados = excluded.dados, atualizada_em = now()`,
        [id, m[1], dados], ctx.cx);
    },
  });

  app.get('/api/produtos', { preHandler: exigir() }, async (req) => {
    const [base, par, produtos] = await Promise.all([
      carregarBase(), parametros(),
      q(`select p.*,
         (select extract(epoch from ft.atualizada_em)::bigint from produto_foto ft where ft.produto_id = p.id) as foto_v
       from produto p order by p.ativo desc, p.categoria desc, p.nome,
         case p.tamanho when 'P' then 1 when 'M' then 2 else 3 end`),
    ]);
    const gestor = ehGestor(req);
    const margem = fracao(par, 'margem_desejada_pct');
    const taxasDireto = fracao(par, 'taxa_pagamento_pct') + fracao(par, 'imposto_pct');
    const taxasIfood = taxasDireto + fracao(par, 'taxa_ifood_pct');
    // Custos que não estão na ficha (aluguel, energia, gás, salários) entram rateados pelo peso produzido no mês.
    const [{ total: totalMes }] = await q<{ total: string }>('select coalesce(sum(valor),0) as total from custo_mensal where ativo');
    const fixosMes = Number(totalMes);
    const fritura = parseFloat(par.custo_fritura_cento ?? '0') || 0;
    const kgMes = parseFloat(par.producao_prevista_kg_mes ?? '0') || 0;

    return produtos.map((p) => {
      const f = base.fichas.get(p.id);
      if (!f) return { ...p, ficha: null };
      const itens = f.itens.map((it) => it.receitaId != null
        ? { receita_id: it.receitaId, nome: base.receitas.get(it.receitaId)?.nome, unidade: 'g', quantidade_por_unidade: it.qtdPorUnidade, unidade_exibicao: it.exib ?? null }
        : { insumo_id: it.insumoId, nome: base.insumos.get(it.insumoId!)?.nome, unidade: base.insumos.get(it.insumoId!)?.unidade, quantidade_por_unidade: it.qtdPorUnidade, unidade_exibicao: it.exib ?? null });
      const ficha = { id: f.id, versao: f.versao, observacao: f.observacao, unidades_por_batelada: f.unidadesPorBatelada, perda_prevista_pct: f.perdaPrevistaPct, itens };
      if (!gestor) return { ...p, ficha };
      const consumo = consumoPorUnidade(f, base.receitas);
      const custo = custoDireto(consumo, base.insumos);
      // Insumo com preço zerado deixa o custo incompleto: a tela avisa em vez de mostrar um número baixo demais.
      const semPreco = [...consumo.keys()].map((id) => base.insumos.get(id)!).filter((i) => !(i.precoEmbalagem > 0)).map((i) => i.nome);
      // Custo de cada unidade BOA: o que se perde na produção é pago pelas que sobram.
      const comPerda = custoComPerda(custo, f.perdaPrevistaPct / 100);
      const indireto = custoIndireto(p.peso_g, fixosMes, kgMes);
      const total = comPerda + indireto;
      return {
        ...p, ficha, sem_preco: semPreco,
        preco_estimado: [...consumo.keys()].map((id) => base.insumos.get(id)!).filter((i) => i.precoEstimado).map((i) => i.nome),
        custo_unitario: custo,
        custo_cento: custo * 100,
        custo_perda_cento: (comPerda - custo) * 100,
        custo_indireto_cento: indireto * 100,
        custo_total_cento: total * 100,
        // Sem custos fixos e mão de obra informados, o preço mínimo cobre só a matéria-prima.
        sem_indiretos: !(fixosMes > 0 && kgMes > 0),
        preco_minimo_cento_direto: precoMinimo(total * 100, taxasDireto, margem),
        preco_minimo_cento_ifood: precoMinimo(total * 100, taxasIfood, margem),
        // Pedido entregue frito: soma o óleo e o gás da fritura.
        preco_minimo_cento_frito: fritura > 0 ? precoMinimo(total * 100 + fritura, taxasDireto, margem) : null,
      };
    });
  });

  // Nova versão da ficha: a anterior deixa de ser vigente, mas nunca é apagada.
  app.post('/api/produtos/:id/ficha', { preHandler: exigir('gestor') }, async (req) => {
    const produtoId = Number((req.params as Corpo).id);
    const b = req.body as Corpo;
    const itens: Corpo[] = b.itens ?? [];
    if (!itens.length) throw Object.assign(new Error('A ficha precisa de pelo menos um item.'), { statusCode: 400 });
    return tx(async (c) => {
      const v = await c.query('select coalesce(max(versao), 0) + 1 as v from ficha_tecnica where produto_id = $1', [produtoId]);
      await c.query('update ficha_tecnica set vigente = false where produto_id = $1 and vigente', [produtoId]);
      const f = await c.query(
        `insert into ficha_tecnica (produto_id, versao, unidades_por_batelada, perda_prevista_pct, observacao, criado_por)
         values ($1,$2,$3,$4,$5,$6) returning id, versao`,
        [produtoId, v.rows[0].v, b.unidades_por_batelada, b.perda_prevista_pct ?? 3, b.observacao ?? '', req.usuario!.id]);
      for (const it of itens) {
        await c.query(
          `insert into ficha_item (ficha_id, papel, receita_id, insumo_id, quantidade_por_unidade, unidade_exibicao) values ($1,$2,$3,$4,$5,$6)`,
          [f.rows[0].id, it.papel ?? 'outro', it.receita_id ?? null, it.insumo_id ?? null, it.quantidade_por_unidade, exib(it.unidade_exibicao)]);
      }
      await auditar(c, req.usuario!.id, 'nova versão', 'ficha_tecnica', f.rows[0].id, b);
      return f.rows[0];
    });
  });

  app.get('/api/produtos/:id/fichas', { preHandler: exigir('gestor') }, async (req) =>
    q(`select f.id, f.versao, f.vigente, f.unidades_por_batelada, f.perda_prevista_pct, f.observacao, f.criado_em, u.nome as criado_por
       from ficha_tecnica f left join usuario u on u.id = f.criado_por where f.produto_id = $1 order by f.versao desc`,
      [Number((req.params as Corpo).id)]));
}
