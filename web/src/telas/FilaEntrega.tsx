import { useEffect, useRef, useState } from 'react';
import { api, Erro, Selo } from '../ui';

type PreparoEtapa = 'separando' | 'fritando' | 'embalando' | 'pronto' | null;

interface ItemPedido {
  id: number; produto_id: number; produto_nome: string; produto_tamanho: string;
  quantidade: number; preco_unitario: number;
  fefo: { ocup_id: number; slot_codigo: string; zona_nome: string; quantidade_atual: number; vence_em: string; dias_restantes: number }[];
  estoque_total: number;
}

interface Pedido {
  id: number; situacao: string; forma: 'congelado' | 'frito';
  entrega_em: string; preparo_etapa: PreparoEtapa;
  cliente_nome: string | null; observacao: string;
  itens: ItemPedido[];
}

interface Lote {
  pedidos: Pedido[];
  itens: { produto_id: number; nome: string; tamanho: string; total: number }[];
  entregaMin: number; // timestamp ms
  entregaMax: number;
}

const ETAPAS_FRITO: { id: PreparoEtapa; rotulo: string; icone: string }[] = [
  { id: 'separando', rotulo: 'Separando', icone: '❄' },
  { id: 'fritando',  rotulo: 'Fritando',  icone: '🔥' },
  { id: 'embalando', rotulo: 'Embalando', icone: '📦' },
  { id: 'pronto',    rotulo: 'Pronto',    icone: '✓' },
];

const ETAPAS_CONGELADO: { id: PreparoEtapa; rotulo: string; icone: string }[] = [
  { id: 'separando', rotulo: 'Separando', icone: '❄' },
  { id: 'embalando', rotulo: 'Embalando', icone: '📦' },
  { id: 'pronto',    rotulo: 'Pronto',    icone: '✓' },
];

function minutosAte(ts: number): number {
  return Math.floor((ts - Date.now()) / 60000);
}

function corUrgencia(minutos: number): string {
  if (minutos < 0) return 'var(--vermelho)';
  if (minutos < 60) return 'var(--vermelho)';
  if (minutos < 180) return 'var(--amarelo)';
  return 'var(--verde)';
}

function labelTempo(minutos: number): string {
  if (minutos < 0) return `${Math.abs(minutos)}min atrasado`;
  if (minutos < 60) return `${minutos}min`;
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return m > 0 ? `${h}h${m}min` : `${h}h`;
}

/** Agrupa pedidos em lotes de produção: se a diferença entre entregas consecutivas
 *  for > 4h, começa um novo lote. Dentro do lote, itens iguais são somados. */
function agruparLotes(pedidos: Pedido[]): Lote[] {
  if (!pedidos.length) return [];
  const sorted = [...pedidos].sort((a, b) =>
    new Date(a.entrega_em).getTime() - new Date(b.entrega_em).getTime());
  const lotes: Lote[] = [];
  let grupo: Pedido[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(sorted[i - 1].entrega_em).getTime();
    const curr = new Date(sorted[i].entrega_em).getTime();
    if (curr - prev > 4 * 3600_000) { lotes.push(montarLote(grupo)); grupo = []; }
    grupo.push(sorted[i]);
  }
  lotes.push(montarLote(grupo));
  return lotes;
}

function montarLote(pedidos: Pedido[]): Lote {
  const mapa = new Map<number, { nome: string; tamanho: string; total: number }>();
  for (const p of pedidos) {
    for (const it of p.itens) {
      const ex = mapa.get(it.produto_id);
      if (ex) ex.total += it.quantidade;
      else mapa.set(it.produto_id, { nome: it.produto_nome, tamanho: it.produto_tamanho, total: it.quantidade });
    }
  }
  const tempos = pedidos.map(p => new Date(p.entrega_em).getTime());
  return {
    pedidos,
    itens: [...mapa.entries()].map(([produto_id, v]) => ({ produto_id, ...v }))
      .sort((a, b) => b.total - a.total),
    entregaMin: Math.min(...tempos),
    entregaMax: Math.max(...tempos),
  };
}

export function FilaEntrega({ gestor: _gestor }: { gestor: boolean }) {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [erro, setErro] = useState('');
  const [countDown, setCountDown] = useState(60);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  async function carregar() {
    try {
      const r = await api<Pedido[]>('/pedidos/fila');
      setPedidos(r);
      setErro('');
      setCountDown(60);
    } catch (e: any) { setErro(e.message); }
  }

  useEffect(() => {
    carregar();
    intervalRef.current = setInterval(() => {
      setCountDown((c) => {
        if (c <= 1) { carregar(); return 60; }
        return c - 1;
      });
    }, 1000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, []);

  // Separar por coluna kanban
  const naFila    = pedidos.filter(p => p.situacao === 'confirmado' && !p.preparo_etapa);
  const separando = pedidos.filter(p => p.preparo_etapa === 'separando');
  const produzindo = pedidos.filter(p => p.preparo_etapa === 'fritando' || p.preparo_etapa === 'embalando');
  const prontos   = pedidos.filter(p => p.preparo_etapa === 'pronto');
  const lotes     = agruparLotes(naFila);

  return (
    <div className="pilha">
      {/* Barra de status + atualização */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem' }}>
        <div style={{ display: 'flex', gap: '.75rem', flexWrap: 'wrap' }}>
          {naFila.length > 0    && <Selo cor="cinza">{naFila.length} na fila</Selo>}
          {separando.length > 0 && <Selo cor="cinza">{separando.length} separando</Selo>}
          {produzindo.length > 0 && <Selo cor="amarelo">{produzindo.length} produzindo</Selo>}
          {prontos.length > 0   && <Selo cor="verde">{prontos.length} pronto{prontos.length !== 1 ? 's' : ''}</Selo>}
        </div>
        <small style={{ color: 'var(--suave)' }}>
          Atualiza em {countDown}s ·{' '}
          <button className="fantasma" style={{ minHeight: '28px', padding: '0 .5rem', fontSize: '.82rem' }} onClick={carregar}>
            Atualizar agora
          </button>
        </small>
      </div>

      <Erro msg={erro} />

      {pedidos.length === 0 && !erro && (
        <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--suave)' }}>
          <p style={{ fontSize: '1.2rem' }}>Nenhum pedido aguardando preparo.</p>
        </div>
      )}

      {pedidos.length > 0 && (
        <div className="kanban-board">
          {/* Coluna 1 — Na fila */}
          <div className="kanban-col">
            <div className="kanban-col-header" style={{ background: '#e8dfd3', borderBottom: '3px solid #c4b5a8' }}>
              <span className="kanban-col-titulo">Na fila</span>
              {naFila.length > 0 && <span className="kanban-col-count">{naFila.length}</span>}
            </div>
            {lotes.length === 0
              ? <div className="kanban-vazio">Nenhum aguardando</div>
              : lotes.map((lote, i) => (
                <LoteCard key={i} lote={lote} numLote={i + 1} totalLotes={lotes.length} onAtualizar={carregar} />
              ))}
          </div>

          {/* Coluna 2 — Separando */}
          <div className="kanban-col">
            <div className="kanban-col-header" style={{ background: '#dbeafe', borderBottom: '3px solid #93c5fd' }}>
              <span className="kanban-col-titulo">❄ Separando</span>
              {separando.length > 0 && <span className="kanban-col-count">{separando.length}</span>}
            </div>
            {separando.length === 0
              ? <div className="kanban-vazio">–</div>
              : separando.map(p => <CardKanban key={p.id} pedido={p} onAtualizar={carregar} />)}
          </div>

          {/* Coluna 3 — Produzindo */}
          <div className="kanban-col">
            <div className="kanban-col-header" style={{ background: '#fef3c7', borderBottom: '3px solid #fcd34d' }}>
              <span className="kanban-col-titulo">🔥 Produzindo</span>
              {produzindo.length > 0 && <span className="kanban-col-count">{produzindo.length}</span>}
            </div>
            {produzindo.length === 0
              ? <div className="kanban-vazio">–</div>
              : produzindo.map(p => <CardKanban key={p.id} pedido={p} onAtualizar={carregar} />)}
          </div>

          {/* Coluna 4 — Pronto */}
          <div className="kanban-col">
            <div className="kanban-col-header" style={{ background: '#dcfce7', borderBottom: '3px solid #86efac' }}>
              <span className="kanban-col-titulo">✓ Pronto</span>
              {prontos.length > 0 && <span className="kanban-col-count">{prontos.length}</span>}
            </div>
            {prontos.length === 0
              ? <div className="kanban-vazio">–</div>
              : prontos.map(p => <CardKanban key={p.id} pedido={p} onAtualizar={carregar} />)}
          </div>
        </div>
      )}
    </div>
  );
}

/** Card de lote na coluna "Na fila" — consolida itens de pedidos próximos. */
function LoteCard({ lote, numLote, totalLotes, onAtualizar }: {
  lote: Lote; numLote: number; totalLotes: number; onAtualizar: () => void;
}) {
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const minutos = minutosAte(lote.entregaMin);
  const mais24h = minutos > 24 * 60;
  const corTempo = corUrgencia(minutos);

  const fmt = (ts: number) => new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const fmtH = (ts: number) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const janela = lote.entregaMin === lote.entregaMax
    ? fmt(lote.entregaMin)
    : `${fmt(lote.entregaMin)} – ${fmtH(lote.entregaMax)}`;

  async function iniciarLote() {
    setCarregando(true); setErro('');
    try {
      for (const p of lote.pedidos) {
        await api(`/pedidos/${p.id}/preparo`, { etapa: 'separando' }, 'PUT');
      }
      onAtualizar();
    } catch (e: any) { setErro(e.message); }
    finally { setCarregando(false); }
  }

  return (
    <div className="lote-card">
      {/* Cabeçalho do lote */}
      <div className="lote-header">
        <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          {totalLotes > 1 && <strong style={{ fontSize: '.9rem' }}>Lote {numLote}/{totalLotes}</strong>}
          <span style={{ color: corTempo, fontWeight: 700, fontSize: '.88rem' }}>{janela}</span>
          <span style={{ color: 'var(--suave)', fontSize: '.82rem' }}>{labelTempo(minutos)}</span>
        </div>
        <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', marginTop: '.3rem' }}>
          {lote.pedidos.map(p => (
            <Selo key={p.id} cor={p.forma === 'frito' ? 'vermelho' : 'cinza'}>
              {p.forma === 'frito' ? '🔥' : '❄'} GPA-{String(p.id).padStart(5, '0')}
              {p.cliente_nome ? ` · ${p.cliente_nome.split(' ')[0]}` : ''}
            </Selo>
          ))}
        </div>
      </div>

      {/* Lista consolidada de itens a produzir */}
      <div className="lote-producao">
        <div className="lote-producao-titulo">
          {lote.pedidos.length > 1 ? `Produzir em lote (${lote.pedidos.length} pedidos)` : 'Produzir'}
        </div>
        {lote.itens.map(it => (
          <div key={it.produto_id} className="lote-item-linha">
            <span className="lote-item-qty">{it.total}</span>
            <span className="lote-item-nome">{it.nome} {it.tamanho}</span>
          </div>
        ))}
      </div>

      <Erro msg={erro} />

      <button className="primario lote-btn-iniciar" disabled={carregando || mais24h} onClick={iniciarLote}>
        {lote.pedidos.length > 1 ? `▶ Iniciar lote` : '▶ Iniciar preparo'}
      </button>
      {mais24h && (
        <small style={{ display: 'block', textAlign: 'center', marginTop: '.25rem' }}>
          Preparo libera em {labelTempo(minutos - 24 * 60)}
        </small>
      )}
    </div>
  );
}

/** Card individual nas colunas Separando / Produzindo / Pronto. */
function CardKanban({ pedido: p, onAtualizar }: { pedido: Pedido; onAtualizar: () => void }) {
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const minutos = minutosAte(new Date(p.entrega_em).getTime());
  const corTempo = corUrgencia(minutos);
  const etapas = p.forma === 'frito' ? ETAPAS_FRITO : ETAPAS_CONGELADO;
  const idxAtual = p.preparo_etapa ? etapas.findIndex(e => e.id === p.preparo_etapa) : -1;
  const proxima = etapas[idxAtual + 1]?.id ?? null;
  const anterior = idxAtual > 0 ? etapas[idxAtual - 1]?.id ?? null : null;
  const ref = `GPA-${String(p.id).padStart(5, '0')}`;
  const horaEntrega = new Date(p.entrega_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  async function avancar(etapa: PreparoEtapa) {
    if (!etapa) return;
    setCarregando(true); setErro('');
    try {
      await api(`/pedidos/${p.id}/preparo`, { etapa }, 'PUT');
      onAtualizar();
    } catch (e: any) { setErro(e.message); }
    finally { setCarregando(false); }
  }

  async function expedir() {
    setCarregando(true); setErro('');
    try {
      await api(`/pedidos/${p.id}/expedir`, {}, 'PUT');
      onAtualizar();
    } catch (e: any) { setErro(e.message); }
    finally { setCarregando(false); }
  }

  return (
    <div className={`kanban-card ${p.forma === 'frito' ? 'card-frito' : 'card-congelado'} ${p.preparo_etapa === 'pronto' ? 'card-pronto' : ''}`}>
      {/* Referência + cliente */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '.4rem' }}>
        <div>
          <strong>{ref}</strong>
          {p.cliente_nome && <div style={{ fontSize: '.82rem', color: 'var(--suave)' }}>{p.cliente_nome}</div>}
        </div>
        <Selo cor={p.forma === 'frito' ? 'vermelho' : 'cinza'}>{p.forma === 'frito' ? '🔥' : '❄'}</Selo>
      </div>

      {/* Tempo */}
      <div style={{ color: corTempo, fontWeight: 700, fontSize: '.88rem', margin: '.25rem 0' }}>
        {horaEntrega} · {labelTempo(minutos)}
      </div>

      {/* Itens */}
      <div style={{ display: 'grid', gap: '.25rem', margin: '.3rem 0' }}>
        {p.itens.map(it => (
          <div key={it.id} className="lote-item-linha">
            <span className="lote-item-qty">{it.quantidade}</span>
            <span className="lote-item-nome">{it.produto_nome} {it.produto_tamanho}</span>
          </div>
        ))}
      </div>

      {/* Etapa atual */}
      {p.preparo_etapa && p.preparo_etapa !== 'pronto' && (
        <div className="etapas-barra" style={{ marginBottom: '.4rem' }}>
          {etapas.map((e, i) => (
            <div key={e.id} className={`etapa-passo ${i < idxAtual ? 'feito' : i === idxAtual ? 'atual' : 'pendente'}`}>
              <span className="etapa-icone">{i <= idxAtual ? e.icone : '○'}</span>
              <span className="etapa-rotulo">{e.rotulo}</span>
            </div>
          ))}
        </div>
      )}

      {p.observacao && <small style={{ display: 'block', marginBottom: '.4rem' }}>{p.observacao}</small>}

      <Erro msg={erro} />

      {/* Botões de ação */}
      <div style={{ display: 'flex', gap: '.4rem' }}>
        {anterior && (
          <button className="fantasma" style={{ minHeight: '48px', fontSize: '.85rem', padding: '0 .75rem', border: '1px solid var(--linha)' }}
            disabled={carregando} onClick={() => avancar(anterior)}
            title="Voltar etapa">
            ← {etapas.find(e => e.id === anterior)?.rotulo}
          </button>
        )}
        {p.preparo_etapa !== 'pronto' && proxima && (
          <button className="primario" style={{ flex: 1, minHeight: '48px', fontSize: '.92rem',
            background: p.forma === 'frito' && proxima === 'fritando' ? '#dc2626' : undefined,
            borderColor: p.forma === 'frito' && proxima === 'fritando' ? '#dc2626' : undefined }}
            disabled={carregando} onClick={() => avancar(proxima)}>
            {etapas.find(e => e.id === proxima)?.icone}{' '}{etapas.find(e => e.id === proxima)?.rotulo}
          </button>
        )}
        {p.preparo_etapa === 'pronto' && (
          <button className="primario" style={{ flex: 1, minHeight: '48px', background: 'var(--verde)', borderColor: 'var(--verde)' }}
            disabled={carregando} onClick={expedir}>
            ✓ Expedir
          </button>
        )}
      </div>
    </div>
  );
}
