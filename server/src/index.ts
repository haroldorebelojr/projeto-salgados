import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import fstatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registrarAuth } from './auth.js';
import { migrar, pool, q } from './db.js';
import { registrarCadastros } from './rotas/cadastros.js';
import { registrarCalculos } from './rotas/calculos.js';
import { registrarEstoque } from './rotas/estoque.js';
import { registrarVendas } from './rotas/vendas.js';
import { registrarProducao } from './rotas/producao.js';
import { semear } from './semente.js';

const app = Fastify({ logger: { level: process.env.LOG_NIVEL ?? 'info' }, trustProxy: true });

// Erros do banco viram mensagens que a equipe entende.
const ERROS_PG: Record<string, string> = {
  '23505': 'Já existe um registro com esse nome.',
  '23503': 'Este registro está em uso ou aponta para algo que não existe.',
  '23514': 'Algum valor está fora do permitido (confira quantidades e opções).',
  '23502': 'Falta preencher um campo obrigatório.',
  '22P02': 'Algum número foi digitado em formato inválido.',
};
app.setErrorHandler((err: any, req, reply) => {
  if (err.code && ERROS_PG[err.code]) return reply.code(400).send({ erro: ERROS_PG[err.code] });
  if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ erro: err.message });
  req.log.error(err);
  return reply.code(500).send({ erro: 'Erro interno. Tente de novo; se persistir, avise o gestor.' });
});

await app.register(cookie);
await registrarAuth(app);
await registrarCadastros(app);
await registrarEstoque(app);
await registrarCalculos(app);
await registrarVendas(app);
await registrarProducao(app);

app.get('/api/saude', async () => {
  await q('select 1');
  return { ok: true };
});

// Em produção o servidor também entrega as telas (web/dist copiado para ./public).
const publico = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
if (existsSync(publico)) {
  await app.register(fstatic, { root: publico });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ erro: 'Rota não encontrada.' });
    return reply.sendFile('index.html');
  });
}

await migrar();
await semear();
// Limpa sessões vencidas uma vez por hora.
setInterval(() => q('delete from sessao where expira_em < now()').catch(() => {}), 3600_000).unref();

await app.listen({ port: Number(process.env.PORT ?? 3000), host: '0.0.0.0' });

for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sinal, async () => { await app.close(); await pool.end(); process.exit(0); });
}
