import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, brl, Busca, contem, Erro, mascaraTelefone, Modal, Objeto, Passo, Selo, useDados, Vazio } from '../ui';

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

type Periodo = 'proximos' | 'dia' | 'semana' | '15' | 'mes';

function calcularRange(ref: string, periodo: Periodo): { inicio: string; fim: string } {
  const d = new Date(ref + 'T00:00:00');
  if (periodo === 'dia') return { inicio: ref, fim: ref };
  if (periodo === 'semana') {
    const dia = d.getDay(); // 0=dom
    const seg = new Date(d); seg.setDate(d.getDate() - ((dia + 6) % 7));
    const sex = new Date(seg); sex.setDate(seg.getDate() + 6);
    return { inicio: seg.toISOString().slice(0, 10), fim: sex.toISOString().slice(0, 10) };
  }
  if (periodo === '15') {
    const fim = new Date(d); fim.setDate(d.getDate() + 14);
    return { inicio: ref, fim: fim.toISOString().slice(0, 10) };
  }
  // mes
  const inicio = new Date(d.getFullYear(), d.getMonth(), 1);
  const fim = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return { inicio: inicio.toISOString().slice(0, 10), fim: fim.toISOString().slice(0, 10) };
}

export function Pedidos({ gestor }: { gestor: boolean }) {
  const [data, setData] = useState(() => new Date().toISOString().slice(0, 10));
  const [periodo, setPeriodo] = useState<Periodo>('proximos');
  const [situacao, setSituacao] = useState('');
  const [filtro, setFiltro] = useState('');
  const [aberto, setAberto] = useState<any>(null);
  const [novo, setNovo] = useState(false);

  const { inicio, fim } = calcularRange(data, periodo === 'proximos' ? 'dia' : periodo);
  const url = periodo === 'proximos'
    ? `/pedidos?proximos=10${situacao ? `&situacao=${situacao}` : ''}`
    : periodo === 'dia'
      ? `/pedidos?data=${data}${situacao ? `&situacao=${situacao}` : ''}`
      : `/pedidos?data_inicio=${inicio}&data_fim=${fim}${situacao ? `&situacao=${situacao}` : ''}`;
  const { dados, erro, recarregar } = useDados<any[]>(url);

  const termo = filtro.trim();

  function pedidoCasa(p: any): boolean {
    if (!termo) return true;
    const ref = `GPA-${String(p.id).padStart(5, '0')}`;
    const dataStr = new Date(p.entrega_em).toLocaleDateString('pt-BR');
    const itensStr = (p.itens as any[] ?? []).map((i: any) => `${i.produto_nome} ${i.produto_tamanho}`).join(' ');
    return contem(`${p.cliente_nome ?? ''} ${ref} ${p.id} ${dataStr} ${itensStr}`, termo);
  }

  function itensMarcados(p: any): any[] {
    if (!termo) return [];
    const itensStr = (i: any) => contem(`${i.produto_nome} ${i.produto_tamanho}`, termo);
    return (p.itens as any[] ?? []).filter(itensStr);
  }

  const linhas = (dados ?? []).filter(pedidoCasa);

  const LABEL_PERIODO: Record<Periodo, string> = { proximos: 'Próximos 10', dia: 'Hoje', semana: 'Semana', '15': '15 dias', mes: 'Mês' };

  return (
    <>
      <div className="barra">
        {gestor && <button className="primario" onClick={() => setNovo(true)}>+ Pedido</button>}
        <div style={{ display: 'flex', gap: '.3rem', flexWrap: 'wrap' }}>
          {(['proximos', 'dia', 'semana', '15', 'mes'] as Periodo[]).map((p) => (
            <button key={p} className={periodo === p ? 'marcado' : 'fantasma'} style={{ minHeight: 44, padding: '0 .6rem', fontSize: '.85rem' }}
              onClick={() => setPeriodo(p)}>{LABEL_PERIODO[p]}</button>
          ))}
        </div>
        {periodo === 'dia'
          ? <input type="date" value={data} onChange={(e) => setData(e.target.value)} style={{ width: 'auto', minHeight: 52 }} aria-label="Data" />
          : periodo !== 'proximos'
            ? <span style={{ alignSelf: 'center', fontSize: '.9rem', color: 'var(--suave)' }}>
                {inicio === fim ? inicio : `${inicio} → ${fim}`}
              </span>
            : null
        }
        <select value={situacao} onChange={(e) => setSituacao(e.target.value)}
          style={{ width: 'auto', minHeight: 52 }} aria-label="Situação">
          <option value="">Todas as situações</option>
          {Object.entries(NOME_SIT).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
        </select>
        <Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar cliente ou salgado" />
      </div>
      <Erro msg={erro} />
      {dados && !linhas.length && <Vazio>{periodo === 'proximos' ? 'Nenhum pedido pendente.' : `Nenhum pedido no período${filtro ? ` com "${filtro}"` : ''}.`}</Vazio>}
      <div className="grade-obj">
        {linhas.map((p) => {
          const marcados = itensMarcados(p);
          return (
            <Objeto key={p.id} titulo={p.cliente_nome ?? 'Sem cliente'} sub={`GPA-${String(p.id).padStart(5, '0')}`} onClick={() => setAberto(p)}
              cor={p.situacao === 'cancelado' ? 'vermelho' : p.situacao === 'aguardando_pagamento' ? 'amarelo' : undefined}>
              <Selo cor={COR_SIT[p.situacao as Situacao]}>{NOME_SIT[p.situacao as Situacao]}</Selo>
              <small>{p.forma === 'frito' ? '🔥 Frito' : '❄ Congelado'} · {new Date(p.entrega_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small>
              {marcados.length > 0 ? (
                <div className="marcadores-busca">
                  {marcados.map((i: any) => (
                    <span key={i.id} className="marcador-item">{i.quantidade}× {i.produto_nome} {i.produto_tamanho}</span>
                  ))}
                  {(p.itens as any[]).length > marcados.length && (
                    <span className="marcador-resto">+{(p.itens as any[]).length - marcados.length} outros</span>
                  )}
                </div>
              ) : (
                <small>{(p.itens as any[]).map((i: any) => `${i.quantidade}× ${i.produto_nome} ${i.produto_tamanho}`).join(', ')}</small>
              )}
              {gestor && p.valor_total > 0 && <span className="obj-numero">{brl(Math.max(0, Number(p.valor_total) - Number(p.desconto ?? 0) + Number(p.taxa_entrega)))}</span>}
            </Objeto>
          );
        })}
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

type AcaoPendente = { texto: string; executar: () => Promise<void> };

function DetalhePedido({ pedido, gestor, onFechar, onAtualizar }: {
  pedido: any; gestor: boolean; onFechar: () => void; onAtualizar: (p: any) => void;
}) {
  const [erro, setErro] = useState('');
  const [aguarda, setAguarda] = useState(false);
  const [sucesso, setSucesso] = useState('');
  const [acao, setAcao] = useState<AcaoPendente | null>(null);
  const proxima = PROXIMA[pedido.situacao as Situacao];

  // Sempre re-busca o pedido completo (com itens e cliente) após qualquer ação.
  async function recarregarPedido() {
    const atualizado = await api(`/pedidos/${pedido.id}`);
    onAtualizar(atualizado);
  }

  async function executarAcao(fn: () => Promise<string>) {
    setAcao(null);
    setAguarda(true);
    setErro('');
    try {
      const msg = await fn();
      await recarregarPedido();
      setSucesso(msg);
      setTimeout(() => setSucesso(''), 3000);
    } catch (e: any) { setErro(e.message); } finally { setAguarda(false); }
  }

  function pedirConfirmacao(texto: string, fn: () => Promise<string>) {
    setAcao({ texto, executar: () => executarAcao(fn) });
  }

  function avancar() {
    if (!proxima) return;
    pedirConfirmacao(
      `${ROTULO_PROXIMA[proxima]}?`,
      async () => { await api(`/pedidos/${pedido.id}/situacao`, { situacao: proxima }, 'PUT'); return `Pedido movido para: ${NOME_SIT[proxima]}`; }
    );
  }

  function cancelar() {
    pedirConfirmacao(
      'Cancelar este pedido? Essa ação não pode ser desfeita.',
      async () => { await api(`/pedidos/${pedido.id}/situacao`, { situacao: 'cancelado' }, 'PUT'); return 'Pedido cancelado.'; }
    );
  }

  function pagarSinal(forma: 'pix' | 'cartao') {
    const rotulo = forma === 'pix' ? 'Pix' : 'Cartão';
    pedirConfirmacao(
      `Confirmar recebimento do sinal via ${rotulo}?`,
      async () => { await api(`/pedidos/${pedido.id}/sinal`, { forma }); return `Sinal registrado via ${rotulo}.`; }
    );
  }

  async function geocodificar() {
    setAguarda(true);
    try {
      const { lat, lng } = await api(`/pedidos/${pedido.id}/geocodificar`, { endereco: pedido.cliente_endereco });
      onAtualizar({ ...pedido, lat, lng });
    } catch (e: any) { setErro(e.message); } finally { setAguarda(false); }
  }

  const total = gestor ? Math.max(0, Number(pedido.valor_total) - Number(pedido.desconto ?? 0) + Number(pedido.taxa_entrega)) : null;
  const sinalPago = !!pedido.sinal_pago_em;
  const refNum = String(pedido.id).padStart(5, '0');

  return (
    <Modal titulo={`Pedido GPA-${refNum}`} onFechar={onFechar} largo>
      <div className="pilha">

        {/* Número de referência em destaque */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '1.4rem', fontWeight: 700, letterSpacing: '.05em' }}>GPA-{refNum}</span>
          <Selo cor={COR_SIT[pedido.situacao as Situacao]}>{NOME_SIT[pedido.situacao as Situacao]}</Selo>
          <span style={{ color: 'var(--suave)', fontSize: '.9rem' }}>{pedido.cliente_nome ?? 'Sem cliente'}</span>
        </div>

        {/* Caixa de confirmação de ação */}
        {acao && (
          <div style={{ background: '#fff3cd', border: '1px solid #ffc107', borderRadius: '.5rem', padding: '.75rem 1rem' }}>
            <p style={{ margin: '0 0 .6rem', fontWeight: 600 }}>{acao.texto}</p>
            <div style={{ display: 'flex', gap: '.5rem' }}>
              <button className="primario" style={{ minHeight: 44 }} onClick={acao.executar} disabled={aguarda}>Confirmar</button>
              <button className="fantasma" style={{ minHeight: 44 }} onClick={() => setAcao(null)}>Cancelar</button>
            </div>
          </div>
        )}

        {/* Feedback de sucesso */}
        {sucesso && <p style={{ background: '#d1fae5', border: '1px solid #6ee7b7', borderRadius: '.5rem', padding: '.6rem 1rem', margin: 0, color: '#065f46', fontWeight: 600 }}>{sucesso}</p>}

        <div className="grade duas">
          <p><strong>Entrega:</strong> {new Date(pedido.entrega_em).toLocaleString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</p>
          <p><strong>Forma:</strong> {pedido.forma === 'frito' ? '🔥 Entrega frito' : '❄ Entrega congelado'}</p>
          <p><strong>Canal:</strong> {pedido.canal}</p>
          {pedido.cliente_whatsapp && <p><strong>WhatsApp:</strong> {pedido.cliente_whatsapp}</p>}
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
          <div style={{ background: 'var(--fundo-alt, #f5f5f5)', borderRadius: '.5rem', padding: '.75rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '.25rem .5rem' }}>
              <span>Subtotal dos produtos</span><span style={{ textAlign: 'right' }}>{brl(pedido.valor_total)}</span>
              {Number(pedido.taxa_entrega) > 0 && <><span>Frete</span><span style={{ textAlign: 'right' }}>+ {brl(pedido.taxa_entrega)}</span></>}
              {Number(pedido.desconto) > 0 && <><span>Desconto</span><span style={{ textAlign: 'right', color: 'var(--verde)' }}>− {brl(pedido.desconto)}</span></>}
              <strong>Total</strong><strong style={{ textAlign: 'right' }}>{brl(total)}</strong>
              <span>Sinal (50%)</span>
              <span style={{ textAlign: 'right' }}>
                {brl(pedido.sinal)} {sinalPago ? <Selo cor="verde">pago via {pedido.sinal_forma}</Selo> : <Selo cor="amarelo">não pago</Selo>}
              </span>
            </div>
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
  const { dados: clientes, recarregar: recarregarClientes } = useDados<any[]>('/clientes');
  const { dados: produtos } = useDados<any[]>('/produtos');
  const [passo, setPasso] = useState(1);
  const [erro, setErro] = useState('');
  const [aguarda, setAguarda] = useState(false);
  const [pedidoSalvo, setPedidoSalvo] = useState<any>(null);
  const areaImpressao = useRef<HTMLDivElement>(null);

  // Dados do pedido
  const [clienteId, setClienteId] = useState('');
  const [clienteSelecionado, setClienteSelecionado] = useState(false);
  const [buscaCliente, setBuscaCliente] = useState('');
  const [canal, setCanal] = useState('direto');
  const [entregaEm, setEntregaEm] = useState('');
  const [forma, setForma] = useState<'congelado' | 'frito'>('frito');
  const [taxaEntrega, setTaxaEntrega] = useState(0);
  const [desconto, setDesconto] = useState(0);
  const [observacao, setObservacao] = useState('');
  const [itens, setItens] = useState<{ produto_id: number; quantidade: number; preco: number; nome: string; tamanho: string }[]>([]);
  const [tipoAtivo, setTipoAtivo] = useState('salgado');
  const [grupoAberto, setGrupoAberto] = useState<string | null>(null);
  const [filtroItens, setFiltroItens] = useState('');
  const [cadastrandoCliente, setCadastrandoCliente] = useState(false);
  const [novoNome, setNovoNome] = useState('');
  const [novoWhatsapp, setNovoWhatsapp] = useState('');
  const [novoCep, setNovoCep] = useState('');
  const [novoRua, setNovoRua] = useState('');
  const [novoBairro, setNovoBairro] = useState('');
  const [novoCidade, setNovoCidade] = useState('');
  const [novoNumero, setNovoNumero] = useState('');
  const [novoComplemento, setNovoComplemento] = useState('');
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [erroCliente, setErroCliente] = useState('');
  const [salvandoCliente, setSalvandoCliente] = useState(false);

  // Produtos ativos com ficha
  const produtosAtivos = (produtos ?? []).filter((p) => p.ativo && p.ficha);

  // Tipos disponíveis (deduzidos dos produtos)
  const tipos = [...new Set(produtosAtivos.map((p: any) => p.tipo || 'salgado'))];
  const ROTULO_TIPO: Record<string, string> = { salgado: 'Salgados', bebida: 'Bebidas', doce: 'Doces', outro: 'Outros' };

  // Grupos por nome dentro do tipo ativo
  const grupoPorNome = produtosAtivos
    .filter((p: any) => (p.tipo || 'salgado') === tipoAtivo)
    .reduce((acc: Record<string, any>, p: any) => {
      if (!acc[p.nome]) acc[p.nome] = { nome: p.nome, foto_v: p.foto_v, id: p.id, variantes: [] };
      acc[p.nome].variantes.push(p);
      return acc;
    }, {});
  const grupos = Object.values(grupoPorNome).filter((g: any) =>
    !filtroItens.trim() || contem(g.nome, filtroItens));

  function qtdNoItem(produtoId: number) {
    return itens.find((i) => i.produto_id === produtoId)?.quantidade ?? 0;
  }

  function definirQtd(produto: any, qtd: number) {
    const nova = Math.max(0, qtd);
    if (nova === 0) {
      setItens((prev) => prev.filter((i) => i.produto_id !== produto.id));
    } else if (!itens.find((i) => i.produto_id === produto.id)) {
      const precoCento = produto.preco_venda_cento ?? produto.preco_minimo_cento_direto;
      const precoBase = gestor && precoCento ? Math.ceil(precoCento / 100 * 100) / 100 : 0;
      setItens((prev) => [...prev, { produto_id: produto.id, quantidade: nova, preco: precoBase, nome: produto.nome, tamanho: produto.tamanho }]);
    } else {
      setItens((prev) => prev.map((i) => i.produto_id === produto.id ? { ...i, quantidade: nova } : i));
    }
  }

  function atualizarQtd(produto: any, delta: number) {
    definirQtd(produto, qtdNoItem(produto.id) + delta);
  }

  function digitarQtd(produto: any, texto: string) {
    const n = parseInt(texto, 10);
    if (isNaN(n) || n <= 0) { definirQtd(produto, 0); return; }
    // Arredonda para cima para o múltiplo de 10 mais próximo
    definirQtd(produto, Math.ceil(n / 10) * 10);
  }

  async function buscarCep(cep: string) {
    const digits = cep.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setBuscandoCep(true);
    try {
      const r = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const d = await r.json();
      if (!d.erro) {
        setNovoRua(d.logradouro ?? '');
        setNovoBairro(d.bairro ?? '');
        setNovoCidade(`${d.localidade}/${d.uf}`);
      }
    } catch { /* ignora falha de CEP */ }
    finally { setBuscandoCep(false); }
  }

  async function salvarNovoCliente() {
    if (!novoNome.trim()) return;
    if (!novoNumero.trim()) { setErroCliente('Informe o número ou marque S/N (sem número).'); return; }
    setSalvandoCliente(true); setErroCliente('');
    try {
      const partes = [novoRua, novoNumero, novoComplemento, novoBairro, novoCidade].filter(Boolean);
      const endereco = partes.length ? partes.join(', ') : null;
      const c = await api<any>('/clientes', { nome: novoNome.trim(), whatsapp: novoWhatsapp.trim() || null, endereco });
      setClienteId(String(c.id));
      setClienteSelecionado(true);
      setCadastrandoCliente(false);
      setBuscaCliente('');
      recarregarClientes();
    } catch (e: any) { setErroCliente(e.message); }
    finally { setSalvandoCliente(false); }
  }

  function atualizarItem(id: number, parte: Partial<{ quantidade: number; preco: number }>) {
    setItens(itens.map((i) => i.produto_id === id ? { ...i, ...parte } : i));
  }

  const subtotal = itens.reduce((s, i) => s + i.quantidade * i.preco, 0);
  const total = Math.max(0, subtotal - desconto + taxaEntrega);
  const sinalSugerido = Math.round(total * 0.5 * 100) / 100;

  async function salvar() {
    setAguarda(true);
    try {
      const p = await api('/pedidos', {
        cliente_id: clienteId ? Number(clienteId) : null,
        canal, entrega_em: entregaEm, forma, taxa_entrega: taxaEntrega, desconto, observacao,
        itens: itens.map((i) => ({ produto_id: i.produto_id, quantidade: i.quantidade, preco_unitario: i.preco })),
      });
      setPedidoSalvo(p);
    } catch (e: any) { setErro(e.message); setAguarda(false); }
  }

  function imprimir(tipo: 'recibo' | 'etiquetas') {
    if (!pedidoSalvo) return;
    document.body.dataset.printTipo = tipo;
    window.print();
    // limpa após imprimir
    setTimeout(() => delete document.body.dataset.printTipo, 500);
  }

  const modal = (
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
            <div className="campo">
              <span>Cliente</span>
              {clienteId ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '.5rem', background: 'var(--verde-f)', border: '1px solid #86efac', borderRadius: 10, padding: '.6rem .8rem' }}>
                  <span style={{ flex: 1, fontWeight: 600 }}>✓ {(clientes ?? []).find((c: any) => String(c.id) === clienteId)?.nome}</span>
                  <button type="button" className="fantasma" aria-label="Remover cliente" onClick={() => { setClienteId(''); setClienteSelecionado(false); setBuscaCliente(''); setCadastrandoCliente(false); }}>✕ Trocar</button>
                </div>
              ) : cadastrandoCliente ? (
                <div className="pilha" style={{ background: 'var(--fundo)', border: '1px solid var(--linha)', borderRadius: 10, padding: '.9rem' }}>
                  <strong style={{ fontSize: '.95rem' }}>Novo cliente</strong>
                  <label className="campo"><span>Nome *</span>
                    <input type="text" value={novoNome} onChange={(e) => setNovoNome(e.target.value)} autoFocus placeholder="Nome completo" />
                  </label>
                  <label className="campo"><span>WhatsApp</span>
                    <input type="tel" value={novoWhatsapp} onChange={(e) => setNovoWhatsapp(mascaraTelefone(e.target.value))} placeholder="(91) 9 0000-0000" inputMode="tel" />
                  </label>
                  <div className="linha-campos">
                    <label className="campo"><span>CEP</span>
                      <input type="text" value={novoCep} inputMode="numeric" placeholder="00000-000" maxLength={9}
                        onChange={(e) => { const v = e.target.value.replace(/\D/g,'').replace(/^(\d{5})(\d)/,'$1-$2'); setNovoCep(v); buscarCep(v); }}
                      />
                      {buscandoCep && <small>Buscando…</small>}
                    </label>
                    <label className="campo"><span>Rua / Logradouro</span>
                      <input type="text" value={novoRua} onChange={(e) => setNovoRua(e.target.value)} placeholder="Preenchido pelo CEP" />
                    </label>
                  </div>
                  <div className="linha-campos">
                    <label className="campo" style={{ maxWidth: '10rem' }}><span>Número *</span>
                      <input type="text" value={novoNumero} onChange={(e) => setNovoNumero(e.target.value)} placeholder="Ex: 123" inputMode="numeric" />
                      <button type="button" className="fantasma" style={{ minHeight: 36, fontSize: '.82rem', padding: '0 .5rem', marginTop: '.2rem' }}
                        onClick={() => setNovoNumero('S/N')}>S/N (sem número)</button>
                    </label>
                    <label className="campo"><span>Complemento</span>
                      <input type="text" value={novoComplemento} onChange={(e) => setNovoComplemento(e.target.value)} placeholder="Apto, bloco, referência…" />
                    </label>
                  </div>
                  <div className="linha-campos">
                    <label className="campo"><span>Bairro</span>
                      <input type="text" value={novoBairro} onChange={(e) => setNovoBairro(e.target.value)} />
                    </label>
                    <label className="campo"><span>Cidade/UF</span>
                      <input type="text" value={novoCidade} onChange={(e) => setNovoCidade(e.target.value)} />
                    </label>
                  </div>
                  {erroCliente && <p style={{ color: 'var(--vermelho)', fontSize: '.88rem', margin: 0 }}>{erroCliente}</p>}
                  <div style={{ display: 'flex', gap: '.5rem' }}>
                    <button type="button" className="primario" style={{ flex: 1 }} onClick={salvarNovoCliente} disabled={salvandoCliente || !novoNome.trim()}>Cadastrar e usar</button>
                    <button type="button" className="fantasma" onClick={() => { setCadastrandoCliente(false); setErroCliente(''); }}>Cancelar</button>
                  </div>
                </div>
              ) : (
                <>
                  <Busca valor={buscaCliente} onMudar={(v) => { setBuscaCliente(v); setCadastrandoCliente(false); }} dica="Buscar cliente por nome ou telefone…" />
                  {buscaCliente.trim().length >= 2 && (() => {
                    const encontrados = (clientes ?? []).filter((c: any) => c.ativo !== false && contem(`${c.nome} ${c.whatsapp}`, buscaCliente));
                    return encontrados.length > 0 ? (
                      <div style={{ marginTop: '.25rem', border: '1px solid var(--linha)', borderRadius: 10, background: '#fff', overflow: 'hidden' }}>
                        {encontrados.slice(0, 15).map((c: any) => (
                          <button key={c.id} type="button" className="escolha" style={{ width: '100%', textAlign: 'left', borderRadius: 0, borderBottom: '1px solid var(--linha)' }}
                            onClick={() => { setClienteId(String(c.id)); setClienteSelecionado(true); setBuscaCliente(''); }}>
                            <span><strong>{c.nome}</strong><small>{c.whatsapp ? mascaraTelefone(c.whatsapp) : 'sem WhatsApp'}{c.endereco ? ` · ${c.endereco}` : ''}</small></span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p style={{ color: 'var(--suave)', fontSize: '.88rem', margin: '.25rem 0 0' }}>Nenhum cliente encontrado para "{buscaCliente}".</p>
                    );
                  })()}
                  <div style={{ display: 'flex', gap: '.5rem', marginTop: '.5rem', flexWrap: 'wrap' }}>
                    <button type="button" className="fantasma" style={{ flex: 1 }}
                      onClick={() => { setClienteId(''); setClienteSelecionado(true); setBuscaCliente(''); }}>
                      🛒 Sem cliente (balcão)
                    </button>
                    <button type="button" className="primario" style={{ flex: 1 }}
                      onClick={() => { setNovoNome(buscaCliente.trim()); setCadastrandoCliente(true); }}>
                      + Cadastrar novo cliente
                    </button>
                  </div>
                </>
              )}
            </div>
            <div className="campo">
              <span>Canal de venda</span>
              <div className="opcoes">
                {([['direto','🤝 Direto'],['whatsapp','💬 WhatsApp'],['ifood','🛵 iFood'],['site','🌐 Site']] as [string,string][]).map(([v,r]) => (
                  <button key={v} type="button" className={'opcao' + (canal === v ? ' sim' : '')} onClick={() => setCanal(v)}>
                    <strong>{r}</strong>
                  </button>
                ))}
              </div>
            </div>
            <label className="campo"><span>Data e hora de entrega / retirada *</span>
              <input type="datetime-local" value={entregaEm}
                min={(() => { const d = new Date(); d.setSeconds(0,0); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0,16); })()}
                onChange={(e) => setEntregaEm(e.target.value)} required />
            </label>
            <div className="opcoes" role="radiogroup" aria-label="Forma de entrega">
              <button type="button" role="radio" aria-checked={forma === 'frito'} className={'opcao' + (forma === 'frito' ? ' sim' : '')} onClick={() => setForma('frito')}>
                <strong>🔥 Frito</strong><small>Entregue já frito na hora</small>
              </button>
              <button type="button" role="radio" aria-checked={forma === 'congelado'} className={'opcao' + (forma === 'congelado' ? ' sim' : '')} onClick={() => setForma('congelado')}>
                <strong>❄ Congelado</strong><small>Entregue congelado para fritar em casa</small>
              </button>
            </div>
            {(() => {
              const dataPreenchida = !!entregaEm;
              const dataFutura = dataPreenchida && (() => {
                const [dp, tp] = entregaEm.split('T');
                const [y, m, d] = dp.split('-').map(Number);
                const [h, min] = tp.split(':').map(Number);
                return new Date(y, m - 1, d, h, min) > new Date();
              })();
              const podeAvancar = clienteSelecionado && dataPreenchida && dataFutura;
              return (
                <footer style={{ flexDirection: 'column', alignItems: 'stretch', gap: '.4rem' }}>
                  {!clienteSelecionado && <small style={{ color: 'var(--suave)', textAlign: 'center' }}>Escolha um cliente ou clique em "Sem cliente (balcão)"</small>}
                  {clienteSelecionado && !dataPreenchida && <small style={{ color: 'var(--suave)', textAlign: 'center' }}>Informe a data e hora de entrega</small>}
                  {dataPreenchida && !dataFutura && <small style={{ color: 'var(--vermelho)', textAlign: 'center' }}>⚠ Data retroativa — escolha uma data futura</small>}
                  <button className="primario" disabled={!podeAvancar} onClick={() => setPasso(2)}>Próximo →</button>
                </footer>
              );
            })()}
          </div>
        )}

        {passo === 2 && (
          <div className="pilha">
            <h3>2. Produtos</h3>

            {/* Sacola: itens já adicionados */}
            {itens.length > 0 && (
              <div style={{ background: 'var(--fundo-alt, #f5f5f5)', borderRadius: '.5rem', padding: '.75rem', marginBottom: '.25rem' }}>
                <strong style={{ fontSize: '.85rem' }}>No pedido ({itens.length} produto{itens.length > 1 ? 's' : ''}):</strong>
                <div style={{ marginTop: '.4rem', display: 'flex', flexWrap: 'wrap', gap: '.4rem' }}>
                  {itens.map((it) => (
                    <span key={it.produto_id} style={{ display: 'flex', alignItems: 'center', gap: '.3rem', background: 'var(--cor-fundo)', border: '1px solid var(--borda)', borderRadius: '.4rem', padding: '.2rem .5rem', fontSize: '.85rem' }}>
                      {it.quantidade}× {it.nome} {it.tamanho}
                      <button type="button" className="fantasma" aria-label="Remover" style={{ minHeight: 'auto', padding: '0 .2rem', fontSize: '.8rem' }}
                        onClick={() => setItens(itens.filter((i) => i.produto_id !== it.produto_id))}>✕</button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Tipo */}
            {tipos.length > 1 && (
              <div className="abas">
                {tipos.map((t: string) => (
                  <button key={t} className={tipoAtivo === t ? 'ativa' : ''} onClick={() => { setTipoAtivo(t); setGrupoAberto(null); setFiltroItens(''); }}>
                    {ROTULO_TIPO[t] ?? t}
                  </button>
                ))}
              </div>
            )}

            {/* Sub-view: tamanhos do grupo aberto */}
            {grupoAberto ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: '.75rem', borderBottom: '1px solid var(--borda)', paddingBottom: '.5rem' }}>
                  <button type="button" className="fantasma" style={{ minHeight: 44, minWidth: 44, fontSize: '1.3rem', padding: '0 .5rem' }} onClick={() => setGrupoAberto(null)} aria-label="Voltar">←</button>
                  <strong style={{ fontSize: '1.1rem' }}>{grupoAberto}</strong>
                </div>
                <div className="grade-obj">
                  {((grupoPorNome as any)[grupoAberto]?.variantes ?? []).map((v: any) => {
                    const q = qtdNoItem(v.id);
                    return (
                      <div key={v.id} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '.5rem', padding: '1rem', border: `2px solid ${q > 0 ? 'var(--verde)' : 'var(--borda)'}`, borderRadius: '.75rem', minWidth: '8rem' }}>
                        {v.foto_v && <img src={`/api/produtos/${v.id}/foto?v=${v.foto_v}`} alt="" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: '.5rem' }} loading="lazy" />}
                        <strong>{v.tamanho}</strong>
                        <small>{v.peso_g} g · {v.categoria === 'nobre' ? 'Nobre' : 'Padrão'}</small>
                        {/* Botões rápidos de adição */}
                        <div style={{ display: 'flex', gap: '.3rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                          {[10, 50, 100, 1000].map((n) => (
                            <button key={n} type="button" className="fantasma" style={{ minHeight: 40, padding: '0 .5rem', fontSize: '.85rem' }}
                              onClick={() => atualizarQtd(v, n)}>+{n}</button>
                          ))}
                        </div>
                        {/* Campo de digitação + quantidade atual */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem' }}>
                          <input type="number" min="0" step="10" inputMode="numeric"
                            value={q > 0 ? q : ''}
                            placeholder="0"
                            style={{ width: '5rem', textAlign: 'center', minHeight: 44, fontSize: '1.1rem' }}
                            onChange={(e) => digitarQtd(v, e.target.value)}
                            onBlur={(e) => { if (!e.target.value) definirQtd(v, 0); }}
                          />
                          <span style={{ fontSize: '.9rem', color: 'var(--suave)' }}>un.</span>
                        </div>
                        {/* Botões rápidos de redução */}
                        {q > 0 && (
                          <div style={{ display: 'flex', gap: '.3rem', flexWrap: 'wrap', justifyContent: 'center' }}>
                            {[10, 50, 100, 1000].filter((n) => n <= q).map((n) => (
                              <button key={n} type="button" className="fantasma" style={{ minHeight: 40, padding: '0 .5rem', fontSize: '.85rem', color: 'var(--vermelho)' }}
                                onClick={() => atualizarQtd(v, -n)}>−{n}</button>
                            ))}
                            <button type="button" className="fantasma" style={{ minHeight: 40, padding: '0 .5rem', fontSize: '.85rem', color: 'var(--vermelho)' }}
                              onClick={() => definirQtd(v, 0)}>✕ zerar</button>
                          </div>
                        )}
                        {q > 0 && <small style={{ color: 'var(--verde)', fontWeight: 600 }}>✓ {q} unidades</small>}
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <Busca valor={filtroItens} onMudar={setFiltroItens} dica={`Pesquisar ${ROTULO_TIPO[tipoAtivo] ?? 'produto'}…`} />
                {grupos.length === 0 && <Vazio>Nenhum produto encontrado.</Vazio>}
                <div className="grade-obj">
                  {grupos.map((g: any) => {
                    const totalQtd = g.variantes.reduce((s: number, v: any) => s + qtdNoItem(v.id), 0);
                    return (
                      <Objeto key={g.nome} titulo={g.nome}
                        foto={g.foto_v ? `/api/produtos/${g.id}/foto?v=${g.foto_v}` : null}
                        cor={totalQtd > 0 ? 'verde' : undefined}
                        onClick={() => setGrupoAberto(g.nome)}>
                        <small>{g.variantes.length} tamanho{g.variantes.length > 1 ? 's' : ''}{totalQtd > 0 ? ` · ${totalQtd} un. no pedido` : ''}</small>
                      </Objeto>
                    );
                  })}
                </div>
              </>
            )}

            <footer>
              <button className="fantasma" onClick={() => { setPasso(1); setGrupoAberto(null); }}>← Voltar</button>
              <button className="primario" disabled={itens.length === 0} onClick={() => { setPasso(3); setGrupoAberto(null); }}>Próximo →</button>
            </footer>
          </div>
        )}

        {passo === 3 && (
          <div className="pilha">
            <h3>3. Preços e fechamento</h3>
            {!gestor && <p className="explica">Os preços serão definidos pelo gestor ao confirmar.</p>}

            {/* Preço por item */}
            {itens.map((it) => (
              <div key={it.produto_id} className="linha-item">
                <span style={{ flex: 1 }}><strong>{it.nome}</strong> {it.tamanho} · {it.quantidade} un.</span>
                {gestor && (
                  <label className="campo" style={{ width: 'auto', margin: 0 }}>
                    <span style={{ fontSize: '.8rem' }}>R$/un.</span>
                    <input type="number" min="0" step="0.01" value={it.preco || ''} style={{ width: '7rem' }}
                      onChange={(e) => atualizarItem(it.produto_id, { preco: Number(e.target.value) })} />
                  </label>
                )}
                {gestor && <span style={{ whiteSpace: 'nowrap', minWidth: '5rem', textAlign: 'right' }}>{brl(it.quantidade * it.preco)}</span>}
              </div>
            ))}

            {gestor && (
              <>
                <hr style={{ border: 'none', borderTop: '1px solid var(--borda)' }} />
                <div className="grade duas">
                  <label className="campo"><span>Frete / taxa de entrega (R$)</span>
                    <input type="number" min="0" step="0.5" value={taxaEntrega || ''}
                      onChange={(e) => setTaxaEntrega(Number(e.target.value))} />
                  </label>
                  <label className="campo"><span>Desconto (R$)</span>
                    <input type="number" min="0" step="0.5" value={desconto || ''}
                      onChange={(e) => setDesconto(Number(e.target.value))} />
                  </label>
                </div>
                <div style={{ background: 'var(--fundo-alt, #f5f5f5)', borderRadius: '.5rem', padding: '1rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '.25rem .5rem' }}>
                    <span>Subtotal dos produtos</span><span style={{ textAlign: 'right' }}>{brl(subtotal)}</span>
                    {taxaEntrega > 0 && <><span>Frete</span><span style={{ textAlign: 'right' }}>+ {brl(taxaEntrega)}</span></>}
                    {desconto > 0 && <><span>Desconto</span><span style={{ textAlign: 'right', color: 'var(--verde)' }}>− {brl(desconto)}</span></>}
                    <strong>Total</strong><strong style={{ textAlign: 'right', fontSize: '1.1rem' }}>{brl(total)}</strong>
                    <span style={{ color: 'var(--suave)', fontSize: '.85rem' }}>Sinal sugerido (50%)</span><span style={{ textAlign: 'right', color: 'var(--suave)', fontSize: '.85rem' }}>{brl(sinalSugerido)}</span>
                  </div>
                </div>
              </>
            )}
            <footer>
              <button className="fantasma" onClick={() => setPasso(2)}>← Voltar</button>
              <button className="primario" onClick={() => setPasso(4)}>Próximo →</button>
            </footer>
          </div>
        )}

        {passo === 4 && !pedidoSalvo && (() => {
          const cliente = (clientes ?? []).find((c: any) => String(c.id) === clienteId);
          return (
            <div className="pilha">
              <h3>4. Confirmar e salvar</h3>

              {/* Resumo do pedido */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '.5rem 1rem' }}>
                <div>
                  <p style={{ marginBottom: '.2rem' }}><strong>Cliente</strong></p>
                  <p>{cliente?.nome ?? '— Balcão —'}</p>
                  {cliente?.whatsapp && <p style={{ color: 'var(--suave)', fontSize: '.9rem' }}>{mascaraTelefone(cliente.whatsapp)}</p>}
                  {cliente?.endereco && <p style={{ color: 'var(--suave)', fontSize: '.9rem' }}>{cliente.endereco}</p>}
                </div>
                <div>
                  <p style={{ marginBottom: '.2rem' }}><strong>Entrega</strong></p>
                  <p>{new Date(entregaEm).toLocaleString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
                  <p style={{ color: 'var(--suave)', fontSize: '.9rem' }}>{new Date(entregaEm).toLocaleString('pt-BR', { hour: '2-digit', minute: '2-digit' })} · Canal: {canal} · {forma === 'frito' ? 'Frito' : 'Congelado'}</p>
                </div>
              </div>

              <h4 style={{ marginBottom: '.25rem' }}>Produtos</h4>
              <ul className="itens-compra">
                {itens.map((i) => (
                  <li key={i.produto_id}>
                    <span>{i.nome} {i.tamanho}</span>
                    <span>{i.quantidade} un. {gestor && i.preco > 0 && <small style={{ color: 'var(--suave)' }}>({brl(i.quantidade * i.preco)})</small>}</span>
                  </li>
                ))}
              </ul>

              {gestor && (
                <div style={{ background: 'var(--fundo-alt, #f5f5f5)', borderRadius: '.5rem', padding: '.75rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '.2rem .5rem' }}>
                    <span>Subtotal</span><span style={{ textAlign: 'right' }}>{brl(subtotal)}</span>
                    {taxaEntrega > 0 && <><span>Frete</span><span style={{ textAlign: 'right' }}>+ {brl(taxaEntrega)}</span></>}
                    {desconto > 0 && <><span>Desconto</span><span style={{ textAlign: 'right', color: 'var(--verde)' }}>− {brl(desconto)}</span></>}
                    <strong>Total</strong><strong style={{ textAlign: 'right' }}>{brl(total)}</strong>
                    <span style={{ color: 'var(--suave)', fontSize: '.85rem' }}>Sinal (50%)</span><span style={{ textAlign: 'right', color: 'var(--suave)', fontSize: '.85rem' }}>{brl(sinalSugerido)}</span>
                  </div>
                </div>
              )}

              <label className="campo"><span>Observação (opcional)</span>
                <textarea rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
              </label>
              <Erro msg={erro} />
              <footer>
                <button className="fantasma" onClick={() => setPasso(3)}>← Voltar</button>
                <button className="primario" onClick={salvar} disabled={aguarda}>Salvar pedido</button>
              </footer>
            </div>
          );
        })()}

        {/* Tela de sucesso após salvar */}
        {pedidoSalvo && (
          <div className="pilha" style={{ alignItems: 'center', textAlign: 'center', padding: '1.5rem 0' }}>
            <p style={{ fontSize: '2rem' }}>✅</p>
            <h3 style={{ margin: 0 }}>Pedido #{pedidoSalvo.id} salvo!</h3>
            <p style={{ color: 'var(--suave)' }}>
              {(clientes ?? []).find((c: any) => String(c.id) === clienteId)?.nome ?? 'Balcão'} · {new Date(entregaEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
            </p>
            <div style={{ display: 'flex', gap: '.75rem', flexWrap: 'wrap', justifyContent: 'center', marginTop: '.5rem' }}>
              <button className="fantasma" onClick={() => imprimir('recibo')}>Imprimir recibo</button>
              <button className="fantasma" onClick={() => imprimir('etiquetas')}>Imprimir etiquetas</button>
            </div>
            <footer style={{ marginTop: '1rem' }}>
              <button className="primario" onClick={onSalvar}>Fechar</button>
            </footer>
          </div>
        )}

      </div>

    </Modal>
  );

  // Portal: renderiza fora do #raiz para que o @media print funcione corretamente.
  const printPortal = pedidoSalvo ? createPortal(
    <div className="so-impressao" ref={areaImpressao}>
      <ImprimirPedido
        pedidoId={pedidoSalvo.id}
        cliente={(clientes ?? []).find((c: any) => String(c.id) === clienteId)}
        entregaEm={entregaEm} canal={canal} forma={forma}
        itens={itens} subtotal={subtotal} taxaEntrega={taxaEntrega} desconto={desconto} total={total}
        sinalSugerido={sinalSugerido} observacao={observacao} gestor={gestor}
      />
    </div>,
    document.body
  ) : null;

  return <>{modal}{printPortal}</>;
}

// ---------------------------------------------------------------- Impressão do pedido

function ImprimirPedido({ pedidoId, cliente, entregaEm, canal, forma, itens, subtotal, taxaEntrega, desconto, total, sinalSugerido, observacao, gestor }: {
  pedidoId: number; cliente: any; entregaEm: string; canal: string; forma: string;
  itens: { produto_id: number; quantidade: number; preco: number; nome: string; tamanho: string }[];
  subtotal: number; taxaEntrega: number; desconto: number; total: number; sinalSugerido: number;
  observacao: string; gestor: boolean;
}) {
  const qrRef = useRef<HTMLCanvasElement>(null);
  const qrTexto = `Pedido #${pedidoId}`;

  useEffect(() => {
    if (!qrRef.current) return;
    import('qrcode').then((QR) => QR.toCanvas(qrRef.current!, qrTexto, { width: 120, margin: 1 })).catch(() => {});
  }, [pedidoId]);

  const dataHora = new Date(entregaEm).toLocaleString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

  return (
    <div className="folha">
      {/* Recibo */}
      <div className="recibo-pedido">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
          <div>
            <h1 style={{ fontSize: '14pt', margin: 0 }}>Grão Pará Salgados</h1>
            <h2 style={{ fontSize: '12pt', margin: '.2rem 0 0' }}>Pedido #{pedidoId}</h2>
          </div>
          <canvas ref={qrRef} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '.3rem .8rem', marginBottom: '.8rem', fontSize: '10pt' }}>
          <div><strong>Cliente:</strong> {cliente?.nome ?? '— Balcão —'}{cliente?.whatsapp ? ` · ${cliente.whatsapp}` : ''}</div>
          <div><strong>Entrega:</strong> {dataHora}</div>
          <div><strong>Forma:</strong> {forma === 'frito' ? 'Entrega frito' : 'Entrega congelado'}</div>
          <div><strong>Canal:</strong> {canal}</div>
          {cliente?.endereco && <div style={{ gridColumn: '1/-1' }}><strong>Endereço:</strong> {cliente.endereco}</div>}
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10pt', marginBottom: '.6rem' }}>
          <thead><tr style={{ borderBottom: '1px solid #ccc' }}>
            <th style={{ textAlign: 'left', padding: '.2rem .4rem' }}>Produto</th>
            <th style={{ textAlign: 'center', padding: '.2rem .4rem' }}>Qtd.</th>
            {gestor && <><th style={{ textAlign: 'right', padding: '.2rem .4rem' }}>R$/un.</th><th style={{ textAlign: 'right', padding: '.2rem .4rem' }}>Subtotal</th></>}
          </tr></thead>
          <tbody>
            {itens.map((it) => (
              <tr key={it.produto_id} style={{ borderBottom: '1px solid #eee' }}>
                <td style={{ padding: '.2rem .4rem' }}>{it.nome} {it.tamanho}</td>
                <td style={{ textAlign: 'center', padding: '.2rem .4rem' }}>{it.quantidade} un.</td>
                {gestor && <><td style={{ textAlign: 'right', padding: '.2rem .4rem' }}>{it.preco > 0 ? `R$ ${it.preco.toFixed(2).replace('.', ',')}` : '—'}</td><td style={{ textAlign: 'right', padding: '.2rem .4rem' }}>{it.preco > 0 ? `R$ ${(it.quantidade * it.preco).toFixed(2).replace('.', ',')}` : '—'}</td></>}
              </tr>
            ))}
          </tbody>
          {gestor && (
            <tfoot>
              <tr style={{ borderTop: '1px solid #ccc' }}>
                <td colSpan={2} style={{ padding: '.3rem .4rem', textAlign: 'right' }}>Subtotal</td>
                <td colSpan={2} style={{ padding: '.3rem .4rem', textAlign: 'right' }}>R$ {subtotal.toFixed(2).replace('.', ',')}</td>
              </tr>
              {taxaEntrega > 0 && <tr><td colSpan={2} style={{ padding: '.1rem .4rem', textAlign: 'right' }}>Frete</td><td colSpan={2} style={{ padding: '.1rem .4rem', textAlign: 'right' }}>+ R$ {taxaEntrega.toFixed(2).replace('.', ',')}</td></tr>}
              {desconto > 0 && <tr><td colSpan={2} style={{ padding: '.1rem .4rem', textAlign: 'right' }}>Desconto</td><td colSpan={2} style={{ padding: '.1rem .4rem', textAlign: 'right' }}>- R$ {desconto.toFixed(2).replace('.', ',')}</td></tr>}
              <tr style={{ fontWeight: 'bold' }}><td colSpan={2} style={{ padding: '.3rem .4rem', textAlign: 'right' }}>TOTAL</td><td colSpan={2} style={{ padding: '.3rem .4rem', textAlign: 'right' }}>R$ {total.toFixed(2).replace('.', ',')}</td></tr>
              <tr><td colSpan={2} style={{ padding: '.1rem .4rem', textAlign: 'right', color: '#777' }}>Sinal (50%)</td><td colSpan={2} style={{ padding: '.1rem .4rem', textAlign: 'right', color: '#777' }}>R$ {sinalSugerido.toFixed(2).replace('.', ',')}</td></tr>
            </tfoot>
          )}
        </table>
        {observacao && <p style={{ fontSize: '10pt' }}><strong>Obs:</strong> {observacao}</p>}
      </div>

      {/* Etiquetas — uma por item */}
      <div className="etiquetas-pedido" style={{ marginTop: '1.5rem' }}>
        <h3 style={{ fontSize: '11pt', borderBottom: '1px solid #ccc', paddingBottom: '.3rem' }}>Etiquetas das caixas</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '.6rem', marginTop: '.6rem' }}>
          {itens.map((it, idx) => (
            <EtiquetaItem key={it.produto_id} pedidoId={pedidoId} item={it} idx={idx + 1} total={itens.length}
              clienteNome={cliente?.nome ?? 'Balcão'} entregaEm={entregaEm} />
          ))}
        </div>
      </div>
    </div>
  );
}

function EtiquetaItem({ pedidoId, item, idx, total, clienteNome, entregaEm }: {
  pedidoId: number; item: any; idx: number; total: number; clienteNome: string; entregaEm: string;
}) {
  const qrRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!qrRef.current) return;
    import('qrcode').then((QR) => QR.toCanvas(qrRef.current!, `Pedido #${pedidoId}`, { width: 72, margin: 1 })).catch(() => {});
  }, [pedidoId]);
  return (
    <div style={{ border: '1px solid #ccc', borderRadius: '4px', padding: '.5rem .6rem', display: 'flex', gap: '.5rem', alignItems: 'center', pageBreakInside: 'avoid' }}>
      <canvas ref={qrRef} />
      <div style={{ flex: 1, fontSize: '9pt', lineHeight: 1.4 }}>
        <div style={{ fontWeight: 'bold', fontSize: '10pt' }}>Pedido #{pedidoId} · Cx {idx}/{total}</div>
        <div>{item.nome} {item.tamanho}</div>
        <div><strong>{item.quantidade} unidades</strong></div>
        <div style={{ color: '#555' }}>{clienteNome}</div>
        <div style={{ color: '#555' }}>{new Date(entregaEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>
      </div>
    </div>
  );
}
