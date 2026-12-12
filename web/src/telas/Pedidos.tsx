import { useState } from 'react';
import { api, brl, Busca, contem, Erro, Modal, Objeto, Passo, Selo, useDados, Vazio } from '../ui';

type Situacao = 'aguardando_pagamento' | 'confirmado' | 'em_preparo' | 'expedido' | 'cancelado';

const COR_SIT: Record<Situacao, 'amarelo' | 'verde' | 'vermelho' | 'cinza'> = {
  aguardando_pagamento: 'amarelo', confirmado: 'verde', em_preparo: 'verde', expedido: 'cinza', cancelado: 'vermelho',
};
const NOME_SIT: Record<Situacao, string> = {
  aguardando_pagamento: 'Aguardando pagamento', confirmado: 'Confirmado', em_preparo: 'Em preparo',
  expedido: 'Expedido', cancelado: 'Cancelado',
};
const PROXIMA: Record<Situacao, Situacao | null> = {
  aguardando_pagamento: 'confirmado', confirmado: 'em_preparo', em_preparo: 'expedido', expedido: null, cancelado: null,
};
const ROTULO_PROXIMA: Record<string, string> = {
  confirmado: 'Confirmar pedido', em_preparo: 'Iniciar preparo', expedido: 'Marcar como expedido',
};

export function Pedidos({ gestor }: { gestor: boolean }) {
  const [data, setData] = useState(() => new Date().toISOString().slice(0, 10));
  const [situacao, setSituacao] = useState('');
  const [filtro, setFiltro] = useState('');
  const { dados, erro, recarregar } = useDados<any[]>(`/pedidos?data=${data}${situacao ? `&situacao=${situacao}` : ''}`);
  const [aberto, setAberto] = useState<any>(null);
  const [novo, setNovo] = useState(false);

  const linhas = (dados ?? []).filter((p) =>
    !filtro.trim() || contem(`${p.cliente_nome ?? ''} ${p.itens?.map((i: any) => i.produto_nome).join(' ')}`, filtro));

  return (
    <>
      <div className="barra">
        {gestor && <button className="primario" onClick={() => setNovo(true)}>+ Pedido</button>}
        <input type="date" value={data} onChange={(e) => setData(e.target.value)}
          style={{ width: 'auto', minHeight: 52 }} aria-label="Data de entrega" />
        <select value={situacao} onChange={(e) => setSituacao(e.target.value)}
          style={{ width: 'auto', minHeight: 52 }} aria-label="Situação">
          <option value="">Todas as situações</option>
          {Object.entries(NOME_SIT).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
        </select>
        <Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar cliente ou salgado" />
      </div>
      <Erro msg={erro} />
      {dados && !linhas.length && <Vazio>Nenhum pedido para este dia{filtro ? ` com "${filtro}"` : ''}.</Vazio>}
      <div className="grade-obj">
        {linhas.map((p) => (
          <Objeto key={p.id} titulo={p.cliente_nome ?? 'Sem cliente'} onClick={() => setAberto(p)}
            cor={p.situacao === 'cancelado' ? 'vermelho' : p.situacao === 'aguardando_pagamento' ? 'amarelo' : undefined}>
            <Selo cor={COR_SIT[p.situacao as Situacao]}>{NOME_SIT[p.situacao as Situacao]}</Selo>
            <small>{p.forma === 'frito' ? '🔥 Frito' : '❄ Congelado'} · {new Date(p.entrega_em).toLocaleDateString('pt-BR')}</small>
            <small>{(p.itens as any[]).map((i) => `${i.quantidade}× ${i.produto_nome} ${i.produto_tamanho}`).join(', ')}</small>
            {gestor && p.valor_total > 0 && <span className="obj-numero">{brl(p.valor_total + p.taxa_entrega)}</span>}
          </Objeto>
        ))}
      </div>
      {aberto && (
        <DetalhePedido pedido={aberto} gestor={gestor} onFechar={() => setAberto(null)}
          onAtualizar={(p) => { setAberto(p); recarregar(); }} />
      )}
      {novo && <NovoPedido gestor={gestor} onFechar={() => setNovo(false)} onSalvar={() => { setNovo(false); recarregar(); }} />}
    </>
  );
}

// ---------------------------------------------------------------- Detalhe e ações do pedido

function DetalhePedido({ pedido, gestor, onFechar, onAtualizar }: {
  pedido: any; gestor: boolean; onFechar: () => void; onAtualizar: (p: any) => void;
}) {
  const [erro, setErro] = useState('');
  const [aguarda, setAguarda] = useState(false);
  const proxima = PROXIMA[pedido.situacao as Situacao];

  async function avancar() {
    if (!proxima) return;
    setAguarda(true);
    try {
      const p = await api(`/pedidos/${pedido.id}/situacao`, { situacao: proxima }, 'PUT');
      onAtualizar(p);
    } catch (e: any) { setErro(e.message); } finally { setAguarda(false); }
  }

  async function cancelar() {
    if (!confirm('Cancelar este pedido?')) return;
    try {
      const p = await api(`/pedidos/${pedido.id}/situacao`, { situacao: 'cancelado' }, 'PUT');
      onAtualizar(p);
    } catch (e: any) { setErro(e.message); }
  }

  async function pagarSinal(forma: 'pix' | 'cartao') {
    setAguarda(true);
    try {
      const p = await api(`/pedidos/${pedido.id}/sinal`, { forma });
      onAtualizar(p);
    } catch (e: any) { setErro(e.message); } finally { setAguarda(false); }
  }

  async function geocodificar() {
    setAguarda(true);
    try {
      const { lat, lng } = await api(`/pedidos/${pedido.id}/geocodificar`, { endereco: pedido.cliente_endereco });
      onAtualizar({ ...pedido, lat, lng });
    } catch (e: any) { setErro(e.message); } finally { setAguarda(false); }
  }

  const total = gestor ? (Number(pedido.valor_total) + Number(pedido.taxa_entrega)) : null;
  const sinalPago = !!pedido.sinal_pago_em;

  return (
    <Modal titulo={`Pedido #${pedido.id} — ${pedido.cliente_nome ?? 'Sem cliente'}`} onFechar={onFechar} largo>
      <div className="pilha">
        <div className="grade duas">
          <p><strong>Situação:</strong> <Selo cor={COR_SIT[pedido.situacao as Situacao]}>{NOME_SIT[pedido.situacao as Situacao]}</Selo></p>
          <p><strong>Entrega:</strong> {new Date(pedido.entrega_em).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <p><strong>Forma:</strong> {pedido.forma === 'frito' ? '🔥 Entrega frito' : '❄ Entrega congelado'}</p>
          <p><strong>Canal:</strong> {pedido.canal}</p>
        </div>

        <h3>Itens</h3>
        <ul className="itens-compra">
          {(pedido.itens as any[]).map((i: any) => (
            <li key={i.id}><span>{i.produto_nome} {i.produto_tamanho}</span>
              <span>{i.quantidade}× {gestor && <small>{brl(i.preco_unitario)} un.</small>}</span>
            </li>
          ))}
        </ul>

        {gestor && (
          <div className="grade duas">
            <p><strong>Subtotal:</strong> {brl(pedido.valor_total)}</p>
            <p><strong>Taxa de entrega:</strong> {brl(pedido.taxa_entrega)}</p>
            <p><strong>Total:</strong> <strong>{brl(total)}</strong></p>
            <p><strong>Sinal (50%):</strong> {brl(pedido.sinal)}
              {sinalPago ? <Selo cor="verde"> pago via {pedido.sinal_forma}</Selo> : <Selo cor="amarelo"> não pago</Selo>}
            </p>
          </div>
        )}

        {pedido.cliente_endereco && (
          <p><strong>Endereço:</strong> {pedido.cliente_endereco}
            {pedido.lat && pedido.lng
              ? <> · <a href={`https://www.google.com/maps?q=${pedido.lat},${pedido.lng}`} target="_blank" rel="noreferrer">Ver no Maps</a></>
              : gestor && <> · <button className="fantasma" style={{ minHeight: 'auto', padding: '0 .4rem' }} onClick={geocodificar} disabled={aguarda}>Localizar</button></>}
          </p>
        )}

        {pedido.observacao && <p><strong>Obs:</strong> {pedido.observacao}</p>}
        <Erro msg={erro} />

        <footer style={{ flexWrap: 'wrap', gap: '.5rem' }}>
          {gestor && !sinalPago && pedido.situacao !== 'cancelado' && pedido.situacao !== 'expedido' && (
            <>
              <button className="fantasma" onClick={() => pagarSinal('pix')} disabled={aguarda}>Sinal: Pix</button>
              <button className="fantasma" onClick={() => pagarSinal('cartao')} disabled={aguarda}>Sinal: Cartão</button>
            </>
          )}
          {proxima && pedido.situacao !== 'cancelado' && (
            <button className="primario" onClick={avancar} disabled={aguarda}>{ROTULO_PROXIMA[proxima]}</button>
          )}
          {gestor && pedido.situacao !== 'cancelado' && pedido.situacao !== 'expedido' && (
            <button className="fantasma" style={{ color: 'var(--vermelho)' }} onClick={cancelar}>Cancelar pedido</button>
          )}
        </footer>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Novo pedido (4 passos)

function NovoPedido({ gestor, onFechar, onSalvar }: { gestor: boolean; onFechar: () => void; onSalvar: () => void }) {
  const { dados: clientes } = useDados<any[]>('/clientes');
  const { dados: produtos } = useDados<any[]>('/produtos');
  const [passo, setPasso] = useState(1);
  const [erro, setErro] = useState('');
  const [aguarda, setAguarda] = useState(false);

  // Dados do pedido
  const [clienteId, setClienteId] = useState('');
  const [canal, setCanal] = useState('direto');
  const [entregaEm, setEntregaEm] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [forma, setForma] = useState<'congelado' | 'frito'>('congelado');
  const [taxaEntrega, setTaxaEntrega] = useState(0);
  const [observacao, setObservacao] = useState('');
  const [itens, setItens] = useState<{ produto_id: number; quantidade: number; preco: number; nome: string; tamanho: string }[]>([]);

  // Produtos ativos com ficha
  const produtosAtivos = (produtos ?? []).filter((p) => p.ativo && p.ficha);

  function adicionarProduto(produtoId: number) {
    const p = produtosAtivos.find((x) => x.id === produtoId);
    if (!p || itens.find((i) => i.produto_id === produtoId)) return;
    // Base: preço mínimo direto do cento ÷ 100
    const precoBase = gestor && p.preco_minimo_cento_direto
      ? Math.ceil(p.preco_minimo_cento_direto / 100 * 100) / 100 // arredonda para cima
      : 0;
    setItens([...itens, { produto_id: produtoId, quantidade: 100, preco: precoBase, nome: p.nome, tamanho: p.tamanho }]);
  }

  function atualizarItem(id: number, parte: Partial<{ quantidade: number; preco: number }>) {
    setItens(itens.map((i) => i.produto_id === id ? { ...i, ...parte } : i));
  }

  const subtotal = itens.reduce((s, i) => s + i.quantidade * i.preco, 0);
  const total = subtotal + taxaEntrega;
  const sinalSugerido = Math.round(total * 0.5 * 100) / 100;

  async function salvar() {
    setAguarda(true);
    try {
      await api('/pedidos', {
        cliente_id: clienteId ? Number(clienteId) : null,
        canal, entrega_em: entregaEm, forma, taxa_entrega: taxaEntrega, observacao,
        itens: itens.map((i) => ({ produto_id: i.produto_id, quantidade: i.quantidade, preco_unitario: i.preco })),
      });
      onSalvar();
    } catch (e: any) { setErro(e.message); setAguarda(false); }
  }

  return (
    <Modal titulo="Novo pedido" onFechar={onFechar} largo>
      <div className="pilha">
        {/* Indicador de passo */}
        <div className="passos-indicador">
          {[1, 2, 3, 4].map((n) => (
            <button key={n} type="button" className={'passo-ind' + (passo === n ? ' atual' : n < passo ? ' feito' : '')}
              onClick={() => n < passo && setPasso(n)}>{n}</button>
          ))}
        </div>

        {passo === 1 && (
          <div className="pilha">
            <h3>1. Cliente</h3>
            <label className="campo"><span>Cliente</span>
              <select value={clienteId} onChange={(e) => setClienteId(e.target.value)}>
                <option value="">— Sem cliente (balcão) —</option>
                {(clientes ?? []).map((c) => <option key={c.id} value={c.id}>{c.nome} {c.whatsapp ? `· ${c.whatsapp}` : ''}</option>)}
              </select>
            </label>
            <label className="campo"><span>Canal de venda</span>
              <select value={canal} onChange={(e) => setCanal(e.target.value)}>
                <option value="direto">Direto</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="ifood">iFood</option>
                <option value="site">Site</option>
              </select>
            </label>
            <label className="campo"><span>Data de entrega</span>
              <input type="date" value={entregaEm} onChange={(e) => setEntregaEm(e.target.value)} required />
            </label>
            <div className="opcoes" role="radiogroup" aria-label="Forma de entrega">
              <button type="button" role="radio" aria-checked={forma === 'congelado'} className={'opcao' + (forma === 'congelado' ? ' sim' : '')} onClick={() => setForma('congelado')}>
                <strong>❄ Congelado</strong><small>Entregue congelado para fritar em casa</small>
              </button>
              <button type="button" role="radio" aria-checked={forma === 'frito'} className={'opcao' + (forma === 'frito' ? ' sim' : '')} onClick={() => setForma('frito')}>
                <strong>🔥 Frito</strong><small>Entregue já frito na hora</small>
              </button>
            </div>
            <footer>
              <button className="primario" onClick={() => setPasso(2)}>Próximo →</button>
            </footer>
          </div>
        )}

        {passo === 2 && (
          <div className="pilha">
            <h3>2. Produtos</h3>
            <label className="campo"><span>Adicionar produto</span>
              <select value="" onChange={(e) => { adicionarProduto(Number(e.target.value)); e.target.value = ''; }}>
                <option value="">— Tocar para adicionar —</option>
                {produtosAtivos.filter((p) => !itens.find((i) => i.produto_id === p.id))
                  .map((p) => <option key={p.id} value={p.id}>{p.nome} {p.tamanho}</option>)}
              </select>
            </label>
            {itens.length === 0 && <Vazio>Nenhum produto adicionado ainda.</Vazio>}
            {itens.map((it) => (
              <div key={it.produto_id} className="linha-item">
                <span style={{ flex: 1 }}><strong>{it.nome}</strong> {it.tamanho}</span>
                <Passo valor={it.quantidade} onMudar={(v) => atualizarItem(it.produto_id, { quantidade: v })} passo={10} rotulo="Quantidade" />
                <span style={{ marginLeft: '.5rem', whiteSpace: 'nowrap' }}>unidades</span>
                <button type="button" className="fantasma" aria-label="Remover" onClick={() => setItens(itens.filter((i) => i.produto_id !== it.produto_id))}>✕</button>
              </div>
            ))}
            <footer>
              <button className="fantasma" onClick={() => setPasso(1)}>← Voltar</button>
              <button className="primario" disabled={itens.length === 0} onClick={() => setPasso(3)}>Próximo →</button>
            </footer>
          </div>
        )}

        {passo === 3 && (
          <div className="pilha">
            <h3>3. Preços</h3>
            {!gestor && <p className="explica">Os preços serão definidos pelo gestor ao confirmar.</p>}
            {itens.map((it) => (
              <div key={it.produto_id} className="linha-item">
                <span style={{ flex: 1 }}><strong>{it.nome}</strong> {it.tamanho} · {it.quantidade} unidades</span>
                {gestor && (
                  <label className="campo" style={{ width: 'auto' }}>
                    <span>Preço/unidade</span>
                    <input type="number" min="0" step="0.01" value={it.preco || ''} style={{ width: '7rem' }}
                      onChange={(e) => atualizarItem(it.produto_id, { preco: Number(e.target.value) })} />
                  </label>
                )}
                {gestor && <span style={{ whiteSpace: 'nowrap' }}>{brl(it.quantidade * it.preco)}</span>}
              </div>
            ))}
            {gestor && (
              <div className="grade duas">
                <label className="campo"><span>Taxa de entrega (R$)</span>
                  <input type="number" min="0" step="0.5" value={taxaEntrega || ''}
                    onChange={(e) => setTaxaEntrega(Number(e.target.value))} />
                </label>
                <div>
                  <p><strong>Subtotal:</strong> {brl(subtotal)}</p>
                  <p><strong>Total:</strong> {brl(total)}</p>
                  <p><strong>Sinal sugerido (50%):</strong> {brl(sinalSugerido)}</p>
                </div>
              </div>
            )}
            <footer>
              <button className="fantasma" onClick={() => setPasso(2)}>← Voltar</button>
              <button className="primario" onClick={() => setPasso(4)}>Próximo →</button>
            </footer>
          </div>
        )}

        {passo === 4 && (
          <div className="pilha">
            <h3>4. Confirmar</h3>
            <div className="grade duas">
              <p><strong>Cliente:</strong> {clientes?.find((c) => String(c.id) === clienteId)?.nome ?? 'Balcão'}</p>
              <p><strong>Entrega:</strong> {new Date(entregaEm).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
              <p><strong>Forma:</strong> {forma === 'frito' ? '🔥 Entrega frito' : '❄ Entrega congelado'}</p>
              {gestor && <p><strong>Total:</strong> {brl(total)} · sinal {brl(sinalSugerido)}</p>}
            </div>
            <ul className="itens-compra">
              {itens.map((i) => <li key={i.produto_id}><span>{i.nome} {i.tamanho}</span><span>{i.quantidade} un.</span></li>)}
            </ul>
            <label className="campo"><span>Observação (opcional)</span>
              <textarea rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
            </label>
            <Erro msg={erro} />
            <footer>
              <button className="fantasma" onClick={() => setPasso(3)}>← Voltar</button>
              <button className="primario" onClick={salvar} disabled={aguarda}>Salvar pedido</button>
            </footer>
          </div>
        )}
      </div>
    </Modal>
  );
}
