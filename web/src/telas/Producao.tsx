import { useState } from 'react';
import { createPortal } from 'react-dom';
import { api, brl, Busca, contem, Erro, Modal, Passo, Selo, useDados, Vazio } from '../ui';

type Situacao = 'planejada' | 'em_producao' | 'congelada' | 'cancelada';

interface Batelada {
  id: number; produto_id: number; produto_nome: string; produto_tamanho: string;
  unidades_previstas: number; quantidade_real: number | null; situacao: Situacao;
  observacao: string; criado_por_nome: string; criado_em: string;
  iniciado_por_nome: string | null; iniciada_em: string | null;
  concluido_por_nome: string | null; concluido_em: string | null;
  slot_codigo: string | null; zona_nome: string | null;
  validade_congelado_dias: number;
}

const COLS: { id: Situacao; rotulo: string; cor: string }[] = [
  { id: 'planejada',    rotulo: 'Planejado',   cor: 'cinza' },
  { id: 'em_producao', rotulo: 'Em produção',  cor: 'amarelo' },
  { id: 'congelada',   rotulo: 'No freezer',   cor: 'verde' },
];

function fmtDH(s: string | null) {
  if (!s) return '—';
  return new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function Producao({ gestor }: { gestor: boolean }) {
  const { dados, erro, recarregar } = useDados<Batelada[]>('/bateladas');
  const [filtro, setFiltro] = useState('');
  const [aberto, setAberto] = useState<Batelada | null>(null);
  const [novo, setNovo] = useState(false);
  const [relatorio, setRelatorio] = useState(false);

  const bateladas = (dados ?? []).filter((b) =>
    b.situacao !== 'cancelada' &&
    (!filtro.trim() || contem(`${b.produto_nome} ${b.produto_tamanho} ${b.situacao}`, filtro)));

  return (
    <>
      <div className="barra">
        {gestor && <button className="primario" onClick={() => setNovo(true)}>+ Novo lote</button>}
        <Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar produto ou lote" />
        <button className="fantasma" onClick={() => setRelatorio(true)}>Relatório do dia</button>
      </div>
      <Erro msg={erro} />

      <div className="kanban">
        {COLS.map((col) => {
          const cards = bateladas.filter((b) => b.situacao === col.id);
          return (
            <div key={col.id} className="kanban-coluna">
              <header className="kanban-col-header">
                <Selo cor={col.cor as any}>{col.rotulo}</Selo>
                <span className="kanban-cont">{cards.length}</span>
              </header>
              {cards.length === 0 && <p className="vazio" style={{ fontSize: '.85rem' }}>Nenhum lote</p>}
              {cards.map((b) => (
                <button key={b.id} className="kanban-card" onClick={() => setAberto(b)}>
                  <strong>{b.produto_nome} {b.produto_tamanho}</strong>
                  <span className="kanban-qty">{b.quantidade_real ?? b.unidades_previstas} un</span>
                  {col.id === 'planejada' && <small>Planejado por {b.criado_por_nome}</small>}
                  {col.id === 'em_producao' && <small>Iniciado {fmtDH(b.iniciada_em)} por {b.iniciado_por_nome}</small>}
                  {col.id === 'congelada' && (
                    <>
                      <small>Concluído {fmtDH(b.concluido_em)}</small>
                      {b.slot_codigo
                        ? <small style={{ color: 'var(--verde)' }}>Slot {b.zona_nome} · {b.slot_codigo}</small>
                        : <small style={{ color: 'var(--vermelho)' }}>Aguardando alocação no freezer</small>}
                    </>
                  )}
                  {b.observacao && <small style={{ color: 'var(--suave)' }}>{b.observacao}</small>}
                </button>
              ))}
            </div>
          );
        })}
      </div>

      {aberto && (
        <DetalheBatelada
          batelada={aberto}
          gestor={gestor}
          onFechar={() => setAberto(null)}
          onAtualizar={(b) => { setAberto(b); recarregar(); }}
        />
      )}
      {novo && <NovaBatelada onFechar={() => setNovo(false)} onSalvar={() => { setNovo(false); recarregar(); }} />}
      {relatorio && <Relatorio onFechar={() => setRelatorio(false)} />}
    </>
  );
}

// ─── Detalhe / ações ─────────────────────────────────────────────────────────

function DetalheBatelada({ batelada, gestor, onFechar, onAtualizar }:
  { batelada: Batelada; gestor: boolean; onFechar: () => void; onAtualizar: (b: Batelada) => void }) {
  const [qtdReal, setQtdReal] = useState(batelada.unidades_previstas);
  const [slotId, setSlotId] = useState('');
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');
  const { dados: slots } = useDados<any[]>('/freezer');
  const [imprimindo, setImprimindo] = useState(false);

  const slotsLivres = (slots ?? []).flatMap((z: any) =>
    z.slots.filter((s: any) => !s.ocup_id).map((s: any) => ({ ...s, zona_nome: z.nome })));

  async function acao(url: string, body?: any) {
    setErro(''); setSucesso('');
    try {
      await api(url, body ?? {}, 'PUT');
      const atualizado = await api<Batelada[]>('/bateladas');
      const b = atualizado.find((x) => x.id === batelada.id);
      if (b) onAtualizar(b);
      setSucesso('Atualizado com sucesso.');
    } catch (e: any) { setErro(e.message); }
  }

  async function concluir() {
    setErro(''); setSucesso('');
    try {
      await api(`/bateladas/${batelada.id}/concluir`, { quantidade_real: qtdReal }, 'PUT');
      const atualizado = await api<Batelada[]>('/bateladas');
      const b = atualizado.find((x) => x.id === batelada.id);
      if (b) onAtualizar(b);
      setSucesso('Lote concluído! Agora aloque no freezer.');
    } catch (e: any) { setErro(e.message); }
  }

  async function alocar() {
    if (!slotId) return setErro('Selecione um slot.');
    setErro(''); setSucesso('');
    try {
      await api(`/bateladas/${batelada.id}/alocar`, { slot_id: Number(slotId) }, 'POST');
      const atualizado = await api<Batelada[]>('/bateladas');
      const b = atualizado.find((x) => x.id === batelada.id);
      if (b) onAtualizar(b);
      setSucesso('Slot alocado! Imprima a etiqueta.');
      setImprimindo(true);
    } catch (e: any) { setErro(e.message); }
  }

  function imprimir() {
    document.body.dataset.printTipo = 'etiqueta-lote';
    window.print();
    setTimeout(() => { delete document.body.dataset.printTipo; }, 500);
  }

  const slotSelecionado = slotsLivres.find((s: any) => String(s.id) === slotId);
  const refLote = `LOT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(batelada.id).padStart(3, '0')}`;
  const validade = new Date();
  validade.setDate(validade.getDate() + batelada.validade_congelado_dias);

  return (
    <Modal titulo={`${batelada.produto_nome} ${batelada.produto_tamanho}`} onFechar={onFechar}>
      <div className="pilha">
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
          <Selo cor={batelada.situacao === 'planejada' ? 'cinza' : batelada.situacao === 'em_producao' ? 'amarelo' : 'verde'}>
            {batelada.situacao === 'planejada' ? 'Planejado' : batelada.situacao === 'em_producao' ? 'Em produção' : 'No freezer'}
          </Selo>
          <span><strong>{batelada.unidades_previstas}</strong> un planejadas</span>
          {batelada.quantidade_real != null && <span><strong>{batelada.quantidade_real}</strong> un reais</span>}
        </div>

        {batelada.observacao && <p><small>{batelada.observacao}</small></p>}

        {batelada.situacao === 'congelada' && batelada.slot_codigo && (
          <div style={{ background: 'var(--verde-f)', padding: '.75rem', borderRadius: '8px' }}>
            <strong>Slot: {batelada.zona_nome} · {batelada.slot_codigo}</strong>
            <br /><small>Validade: {validade.toLocaleDateString('pt-BR')} ({batelada.validade_congelado_dias} dias)</small>
          </div>
        )}

        {sucesso && <p className="aviso" style={{ background: 'var(--verde-f)', color: 'var(--verde)' }}>{sucesso}</p>}
        <Erro msg={erro} />

        {/* Ações conforme situação */}
        {batelada.situacao === 'planejada' && (
          <button className="primario" style={{ width: '100%' }}
            onClick={() => acao(`/bateladas/${batelada.id}/iniciar`)}>
            Iniciar produção agora
          </button>
        )}

        {batelada.situacao === 'em_producao' && (
          <div className="pilha">
            <label className="campo"><span>Quantidade real produzida</span>
              <Passo valor={qtdReal} onMudar={setQtdReal} passo={10} rotulo="Quantidade real" />
              <small>Planejado: {batelada.unidades_previstas} un</small>
            </label>
            {batelada.unidades_previstas > qtdReal && (
              <p className="aviso" style={{ background: 'var(--amarelo-f)', color: 'var(--amarelo)' }}>
                {(() => {
                  const perdaPct = ((batelada.unidades_previstas - qtdReal) / batelada.unidades_previstas * 100);
                  return perdaPct > 5
                    ? `Atenção: perda de ${perdaPct.toFixed(1)}% — acima do esperado. Verificar processo.`
                    : `Perda de ${perdaPct.toFixed(1)}% — dentro do normal.`;
                })()}
              </p>
            )}
            <button className="primario" style={{ width: '100%' }} onClick={concluir}>
              Concluir e registrar quantidade real
            </button>
          </div>
        )}

        {batelada.situacao === 'congelada' && !batelada.slot_codigo && (
          <div className="pilha">
            <label className="campo"><span>Alocar no slot do freezer</span>
              <select value={slotId} onChange={(e) => setSlotId(e.target.value)}>
                <option value="">Selecione um slot livre…</option>
                {slotsLivres.map((s: any) => (
                  <option key={s.id} value={s.id}>{s.zona_nome} · {s.codigo} (cap: {s.capacidade} un)</option>
                ))}
              </select>
              {slotSelecionado && (batelada.quantidade_real ?? batelada.unidades_previstas) > slotSelecionado.capacidade && (
                <small style={{ color: 'var(--vermelho)' }}>
                  Capacidade insuficiente: {slotSelecionado.capacidade} un disponíveis.
                </small>
              )}
            </label>
            <button className="primario" style={{ width: '100%' }} onClick={alocar}>
              Confirmar alocação no freezer
            </button>
          </div>
        )}

        {(imprimindo || batelada.slot_codigo) && (
          <button className="fantasma" onClick={imprimir}>Imprimir etiqueta do lote</button>
        )}

        {gestor && batelada.situacao !== 'congelada' && (
          <button className="fantasma" style={{ color: 'var(--vermelho)' }}
            onClick={() => acao(`/bateladas/${batelada.id}/cancelar`)}>
            Cancelar lote
          </button>
        )}
      </div>

      {/* Etiqueta para impressão */}
      {createPortal(
        <div className="etiqueta-lote so-impressao">
          <div className="etiq-lote-caixa">
            <div className="etiq-lote-titulo">{batelada.produto_nome} {batelada.produto_tamanho}</div>
            <div className="etiq-lote-linha">Lote: <strong>{refLote}</strong></div>
            <div className="etiq-lote-linha">Slot: <strong>{batelada.slot_codigo ?? slotSelecionado?.codigo ?? '—'}</strong></div>
            <div className="etiq-lote-linha">Produzido: <strong>{new Date().toLocaleDateString('pt-BR')}</strong></div>
            <div className="etiq-lote-linha">Validade: <strong>{validade.toLocaleDateString('pt-BR')}</strong></div>
            <div className="etiq-lote-linha">Quantidade: <strong>{batelada.quantidade_real ?? batelada.unidades_previstas} un</strong></div>
          </div>
        </div>,
        document.body
      )}
    </Modal>
  );
}

// ─── Novo lote (gestor) ───────────────────────────────────────────────────────

function NovaBatelada({ onFechar, onSalvar }: { onFechar: () => void; onSalvar: () => void }) {
  const { dados: produtos } = useDados<any[]>('/produtos');
  const [produtoId, setProdutoId] = useState('');
  const [qtd, setQtd] = useState(100);
  const [dia, setDia] = useState(new Date().toISOString().slice(0, 10));
  const [obs, setObs] = useState('');
  const [erro, setErro] = useState('');

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!produtoId) return setErro('Selecione o produto.');
    try {
      await api('/bateladas', { produto_id: Number(produtoId), quantidade_planejada: qtd, dia, observacao: obs }, 'POST');
      onSalvar();
    } catch (err: any) { setErro(err.message); }
  }

  const ativos = (produtos ?? []).filter((p) => p.ativo);
  return (
    <Modal titulo="Planejar novo lote" onFechar={onFechar}>
      <form onSubmit={salvar} className="grade">
        <label className="campo"><span>Produto *</span>
          <select value={produtoId} onChange={(e) => setProdutoId(e.target.value)} required>
            <option value="">Selecione…</option>
            {ativos.map((p) => (
              <option key={p.id} value={p.id}>{p.nome} {p.tamanho}</option>
            ))}
          </select>
        </label>
        <label className="campo"><span>Quantidade planejada (unidades)</span>
          <Passo valor={qtd} onMudar={setQtd} passo={50} rotulo="Quantidade" />
        </label>
        <label className="campo"><span>Data do lote</span>
          <input type="date" value={dia} onChange={(e) => setDia(e.target.value)} required />
        </label>
        <label className="campo"><span>Observação (opcional)</span>
          <input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex: usar estoque antigo de frango" />
        </label>
        <Erro msg={erro} />
        <footer>
          <button type="submit" className="primario">Planejar lote</button>
        </footer>
      </form>
    </Modal>
  );
}

// ─── Relatório do dia ─────────────────────────────────────────────────────────

function Relatorio({ onFechar }: { onFechar: () => void }) {
  const hoje = new Date().toISOString().slice(0, 10);
  const [data, setData] = useState(hoje);
  const { dados, erro, recarregar } = useDados<any>(`/producao/relatorio?data=${data}`);

  function imprimir() {
    document.body.dataset.printTipo = 'relatorio-producao';
    window.print();
    setTimeout(() => { delete document.body.dataset.printTipo; }, 500);
  }

  return (
    <Modal titulo="Relatório de produção" onFechar={onFechar} largo>
      <div className="pilha">
        <div className="barra">
          <label className="campo" style={{ flexDirection: 'row', alignItems: 'center', gap: '.5rem' }}>
            <span>Data:</span>
            <input type="date" value={data} onChange={(e) => { setData(e.target.value); recarregar(); }}
              style={{ width: 'auto' }} />
          </label>
          <button className="fantasma" onClick={imprimir}>Imprimir relatório</button>
        </div>
        <Erro msg={erro} />
        {dados && (
          <>
            <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
              <div className="stat-caixa"><span>{dados.total_lotes}</span><small>lotes concluídos</small></div>
              <div className="stat-caixa"><span>{dados.total_produzido}</span><small>unidades produzidas</small></div>
              <div className="stat-caixa"><span>{dados.slots_alocados?.length ?? 0}</span><small>slots alocados</small></div>
            </div>

            {dados.lotes.length === 0
              ? <Vazio>Nenhum lote concluído em {new Date(data + 'T12:00:00').toLocaleDateString('pt-BR')}.</Vazio>
              : dados.lotes.map((l: any) => (
                <div key={l.id} className="cartao" style={{ padding: '1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '.5rem' }}>
                    <strong>{l.produto_nome} {l.produto_tamanho}</strong>
                    <div style={{ display: 'flex', gap: '.5rem' }}>
                      <Selo cor="cinza">{l.unidades_previstas} plan.</Selo>
                      <Selo cor="verde">{l.quantidade_real} real</Selo>
                      {l.unidades_previstas > l.quantidade_real && (
                        <Selo cor={((l.unidades_previstas - l.quantidade_real) / l.unidades_previstas * 100) > 5 ? 'vermelho' : 'amarelo'}>
                          {((l.unidades_previstas - l.quantidade_real) / l.unidades_previstas * 100).toFixed(1)}% perda
                        </Selo>
                      )}
                    </div>
                  </div>
                  <small>Concluído por {l.concluido_por_nome} às {new Date(l.concluido_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</small>
                  {l.insumos.length > 0 && (
                    <details style={{ marginTop: '.5rem' }}>
                      <summary style={{ cursor: 'pointer', fontSize: '.85rem' }}>Insumos consumidos</summary>
                      <ul style={{ marginTop: '.25rem' }}>
                        {l.insumos.map((i: any) => (
                          <li key={i.insumo_id} style={{ fontSize: '.85rem' }}>
                            {i.insumo_nome}: {Number(i.quantidade_teorica).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} {i.unidade}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              ))}
          </>
        )}
      </div>
    </Modal>
  );
}
