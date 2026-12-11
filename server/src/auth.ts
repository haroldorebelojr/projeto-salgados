import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { auditar, pool, q } from './db.js';

export type Perfil = 'gestor' | 'producao' | 'expedicao';
export interface Usuario { id: number; nome: string; perfil: Perfil }

declare module 'fastify' {
  interface FastifyRequest { usuario: Usuario | null }
}

export function gerarHash(segredo: string): string {
  const sal = randomBytes(16);
  return `${sal.toString('hex')}:${scryptSync(segredo, sal, 32).toString('hex')}`;
}

export function conferirHash(segredo: string, guardado: string | null): boolean {
  if (!guardado) return false;
  const [salHex, hashHex] = guardado.split(':');
  if (!salHex || !hashHex) return false;
  const esperado = Buffer.from(hashHex, 'hex');
  const obtido = scryptSync(segredo, Buffer.from(salHex, 'hex'), esperado.length);
  return timingSafeEqual(esperado, obtido);
}

const COOKIE = 'sessao';
const HASH_FALSO = gerarHash(randomBytes(8).toString('hex'));
const seguro = process.env.COOKIE_SEGURO !== 'nao';

async function abrirSessao(reply: FastifyReply, u: Usuario) {
  const token = randomBytes(32).toString('hex');
  const horas = u.perfil === 'gestor' ? 24 * 7 : 14; // equipe: um turno
  await q(`insert into sessao (token, usuario_id, expira_em) values ($1,$2, now() + ($3 || ' hours')::interval)`,
    [token, u.id, String(horas)]);
  reply.setCookie(COOKIE, token, {
    path: '/', httpOnly: true, sameSite: 'strict', secure: seguro, maxAge: horas * 3600,
  });
}

// Trava simples contra tentativa e erro: 5 falhas → 5 minutos de espera.
const falhas = new Map<string, { n: number; ate: number }>();
function travado(chave: string) {
  const f = falhas.get(chave);
  return !!f && f.n >= 5 && f.ate > Date.now();
}
function registrarFalha(chave: string) {
  const f = falhas.get(chave);
  const n = f && f.ate > Date.now() ? f.n + 1 : 1;
  falhas.set(chave, { n, ate: Date.now() + 5 * 60_000 });
}

export function exigir(...perfis: Perfil[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.usuario) return reply.code(401).send({ erro: 'Entre no sistema para continuar.' });
    if (perfis.length && !perfis.includes(req.usuario.perfil)) {
      return reply.code(403).send({ erro: 'Seu perfil não tem acesso a esta função.' });
    }
  };
}

export const ehGestor = (req: FastifyRequest) => req.usuario?.perfil === 'gestor';

export async function registrarAuth(app: FastifyInstance) {
  app.decorateRequest('usuario', null);

  app.addHook('onRequest', async (req) => {
    const token = req.cookies[COOKIE];
    if (!token) return;
    const [u] = await q<Usuario>(
      `select u.id, u.nome, u.perfil from sessao s join usuario u on u.id = s.usuario_id
       where s.token = $1 and s.expira_em > now() and u.ativo`, [token]);
    req.usuario = u ?? null;
  });

  // Nomes de quem entra por PIN, para a tela do tablet da cozinha.
  app.get('/api/auth/equipe', async () =>
    q(`select id, nome, perfil from usuario where ativo and pin_hash is not null and perfil <> 'gestor' order by nome`));

  app.post('/api/auth/login', async (req, reply) => {
    const { email, senha } = (req.body ?? {}) as { email?: string; senha?: string };
    const chave = `email:${String(email).toLowerCase()}`;
    if (travado(chave)) return reply.code(429).send({ erro: 'Muitas tentativas. Aguarde 5 minutos.' });
    const [u] = await q<Usuario & { senha_hash: string | null }>(
      `select id, nome, perfil, senha_hash from usuario where ativo and lower(email) = lower($1)`, [email ?? '']);
    // E-mail desconhecido gasta o mesmo tempo que senha errada, para não revelar quem tem cadastro.
    if (!u) conferirHash(String(senha ?? ''), HASH_FALSO);
    if (!u || !senha || !conferirHash(senha, u.senha_hash)) {
      registrarFalha(chave);
      return reply.code(401).send({ erro: 'E-mail ou senha incorretos.' });
    }
    falhas.delete(chave);
    await abrirSessao(reply, u);
    await auditar(pool, u.id, 'entrou', 'usuario', u.id);
    return { id: u.id, nome: u.nome, perfil: u.perfil };
  });

  app.post('/api/auth/pin', async (req, reply) => {
    const { usuario_id, pin } = (req.body ?? {}) as { usuario_id?: number; pin?: string };
    const chave = `pin:${usuario_id}`;
    if (travado(chave)) return reply.code(429).send({ erro: 'Muitas tentativas. Aguarde 5 minutos.' });
    const [u] = await q<Usuario & { pin_hash: string | null }>(
      `select id, nome, perfil, pin_hash from usuario where ativo and perfil <> 'gestor' and id = $1`, [Number(usuario_id) || 0]);
    if (!u || !pin || !conferirHash(String(pin), u.pin_hash)) {
      registrarFalha(chave);
      return reply.code(401).send({ erro: 'PIN incorreto.' });
    }
    falhas.delete(chave);
    await abrirSessao(reply, u);
    await auditar(pool, u.id, 'entrou', 'usuario', u.id);
    return { id: u.id, nome: u.nome, perfil: u.perfil };
  });

  app.get('/api/auth/eu', async (req, reply) => {
    if (!req.usuario) return reply.code(401).send({ erro: 'Sem sessão.' });
    return req.usuario;
  });

  app.post('/api/auth/sair', async (req, reply) => {
    const token = req.cookies[COOKIE];
    if (token) await q('delete from sessao where token = $1', [token]);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });
}
