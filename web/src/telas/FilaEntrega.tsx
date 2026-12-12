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

function etapaAtual(p: Pedido): number {
  const lista = p.forma === 'frito' ? ETAPAS_FRITO : ETAPAS_CONGELADO;
  if (!p.preparo_etapa) return -1;
  return lista.findIndex((e) => e.id === p.preparo_etapa);
}

function proximaEtapa(p: Pedido): PreparoEtapa {
  const lista = p.forma === 'frito' ? ETAPAS_FRITO : ETAPAS_CONGELADO;
  const atual = etapaAtual(p);
  return lista[atual + 1]?.id ?? null;
}

function minutosAteEntrega(entrega_em: string): number {
  return Math.floor((new Date(entrega_em).getTime() - Date.now()) / 60000);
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

export function FilaEntrega({ gestor }: { gestor: boolean }) {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [erro, setErro] = useState('');
  const [countDown, setCountDown] = useState(30);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  async function carregar() {
    try {
      const r = await api<Pedido[]>('/pedidos/fila');
      setPedidos(r);
      setErro('');
      setCountDown(30);
    } catch (e: any) { setErro(e.message); }
  }

  useEffect(() => {
    carregar();
    intervalRef.current = setInterval(() => {
      setCountDown((c) => {
        if (c <= 1) { carregar(); return 30; }
        return c - 1;
      });
    }, 1000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, []);

  const emPreparo = pedidos.filter((p) => p.situacao === 'em_preparo');
  const confirmados = pedidos.filter((p) => p.situacao === 'confirmado');

  if (!pedidos.length && !erro) {
    return (
      <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--suave)' }}>
        <p style={{ fontSize: '1.2rem' }}>Nenhum pedido aguardando preparo.</p>
        <small>Atualiza em {countDown}s</small>
      </div>
    );
  }

  return (
    <div className="pilha">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem' }}>
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
          {emPreparo.length > 0 && <Selo cor="amarelo">{emPreparo.length} em preparo</Selo>}
          {confirmados.length > 0 && <Selo cor="cinza">{confirmados.length} aguardando início</Selo>}
        </div>
        <small style={{ color: 'var(--suave)' }}>Atualiza em {countDown}s · <button className="fantasma" style={{ minHeight: '28px', padding: '0 .5rem', fontSize: '.82rem' }} onClick={carregar}>Atualizar agora</button></small>
      </div>

      <Erro msg={erro} />

      {pedidos.map((p) => (
        <CardPedido key={p.id} pedido={p} gestor={gestor} onAtualizar={carregar} />
      ))}
    </div>
  );
}

function CardPedido({ pedido: p, gestor, onAtualizar }:
  { pedido: Pedido; gestor: boolean; onAtualizar: () => void }) {
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const minutos = minutosAteEntrega(p.entrega_em);
  const corTemp = corUrgencia(minutos);
  const etapas = p.forma === 'frito' ? ETAPAS_FRITO : ETAPAS_CONGELADO;
  const idxAtual = etapaAtual(p);
  const proxima = proximaEtapa(p);
  const estaEmPreparo = p.situacao === 'em_preparo';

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

  const ref = `GPA-${String(p.id).padStart(5, '0')}`;
  const horaEntrega = new Date(p.entrega_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  return (
    <div className={`card-preparo ${p.forma === 'frito' ? 'card-frito' : 'card-congelado'} ${p.preparo_etapa === 'pronto' ? 'card-pronto' : ''}`}>
      {/* Cabeçalho */}
      <div className="preparo-header">
        <div>
          <div style={{ display: 'flex', gap: '.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '1.1rem' }}>{ref}</strong>
            {p.cliente_nome && <span>{p.cliente_nome}</span>}
            <Selo cor={p.forma === 'frito' ? 'vermelho' : 'cinza'}>
              {p.forma === 'frito' ? '🔥 FRITO' : '❄ CONGELADO'}
            </Selo>
          </div>
          <div style={{ color: corTemp, fontWeight: 700, marginTop: '.2rem' }}>
            {horaEntrega} · {labelTempo(minutos)}
          </div>
          {p.observacao && <small style={{ color: 'var(--suave)' }}>{p.observacao}</small>}
        </div>

        {/* Barra de etapas */}
        {estaEmPreparo && (
          <div className="etapas-barra">
            {etapas.map((e, i) => (
              <div key={e.id} className={`etapa-passo ${i < idxAtual ? 'feito' : i === idxAtual ? 'atual' : 'pendente'}`}>
                <span className="etapa-icone">{i <= idxAtual ? e.icone : '○'}</span>
                <span className="etapa-rotulo">{e.rotulo}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Itens com FEFO */}
      <div className="preparo-itens">
        {p.itens.map((it) => {
          const slotPrincipal = it.fefo[0];
          const semEstoque = it.estoque_total < it.quantidade;
          return (
            <div key={it.id} className="preparo-item">
              <div className="item-qty">{it.quantidade}<small>un</small></div>
              <div className="item-info">
                <strong>{it.produto_nome} {it.produto_tamanho}</strong>
                {slotPrincipal ? (
                  <div className={`fefo-slot ${slotPrincipal.dias_restantes <= 3 ? 'fefo-urgente' : ''}`}>
                    ❄ {slotPrincipal.zona_nome} · <strong>{slotPrincipal.slot_codigo}</strong>
                    <span style={{ marginLeft: '.5rem', color: 'var(--suave)' }}>
                      {slotPrincipal.quantidade_atual} disp.
                      {slotPrincipal.dias_restantes <= 3 && <span style={{ color: 'var(--amarelo)', marginLeft: '.3rem' }}>· {slotPrincipal.dias_restantes}d</span>}
                    </span>
                    {it.fefo.length > 1 && <span style={{ color: 'var(--suave)', marginLeft: '.3rem', fontSize: '.8rem' }}>+{it.fefo.length - 1} slot(s)</span>}
                  </div>
                ) : (
                  <div style={{ color: 'var(--vermelho)', fontSize: '.85rem' }}>⚠ Sem estoque no freezer</div>
                )}
                {semEstoque && slotPrincipal && (
                  <div style={{ color: 'var(--amarelo)', fontSize: '.82rem' }}>
                    ⚠ Estoque ({it.estoque_total}) insuficiente para {it.quantidade} unidades
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Erro msg={erro} />

      {/* Ações */}
      <div className="preparo-acoes">
        {!estaEmPreparo && (
          <button className="primario" style={{ flex: 1 }} disabled={carregando}
            onClick={() => avancar('separando')}>
            ▶ Iniciar preparo
          </button>
        )}

        {estaEmPreparo && p.preparo_etapa !== 'pronto' && proxima && (
          <button className="primario" style={{ flex: 1, background: p.forma === 'frito' && proxima === 'fritando' ? '#dc2626' : undefined }}
            disabled={carregando} onClick={() => avancar(proxima)}>
            {etapas.find((e) => e.id === proxima)?.icone} {etapas.find((e) => e.id === proxima)?.rotulo}
          </button>
        )}

        {p.preparo_etapa === 'pronto' && (
          <button className="primario"
            style={{ flex: 1, background: 'var(--verde)', borderColor: 'var(--verde)' }}
            disabled={carregando} onClick={expedir}>
            ✓ Confirmar expedição
          </button>
        )}
      </div>
    </div>
  );
}
