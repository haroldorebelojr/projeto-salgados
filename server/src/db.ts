import pg from 'pg';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// numeric e bigint chegam como texto; aqui viram número. date fica como 'AAAA-MM-DD'.
pg.types.setTypeParser(1700, (v) => parseFloat(v));
pg.types.setTypeParser(20, (v) => parseInt(v, 10));
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgres://salgados:salgados@localhost:5432/salgados',
});

export type Cx = pg.PoolClient | pg.Pool;

export async function q<T = any>(text: string, params: unknown[] = [], cx: Cx = pool): Promise<T[]> {
  const r = await cx.query(text, params as any[]);
  return r.rows as T[];
}

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}

export async function auditar(
  cx: Cx, usuarioId: number | null, acao: string, entidade: string, entidadeId: unknown, dados?: unknown,
) {
  await cx.query(
    'insert into auditoria (usuario_id, acao, entidade, entidade_id, dados) values ($1,$2,$3,$4,$5)',
    [usuarioId, acao, entidade, entidadeId == null ? null : String(entidadeId), dados == null ? null : JSON.stringify(dados)],
  );
}

/** Aplica, em ordem, os arquivos .sql de /migrations que ainda não rodaram. */
export async function migrar() {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
  await pool.query('create table if not exists migracao (nome text primary key, aplicada_em timestamptz not null default now())');
  const feitas = new Set((await q<{ nome: string }>('select nome from migracao')).map((r) => r.nome));
  for (const nome of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (feitas.has(nome)) continue;
    await tx(async (c) => {
      await c.query(readFileSync(path.join(dir, nome), 'utf8'));
      await c.query('insert into migracao (nome) values ($1)', [nome]);
    });
    console.log(`migração aplicada: ${nome}`);
  }
}
