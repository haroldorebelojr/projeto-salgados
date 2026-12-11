import { useState } from 'react';
import { createPortal } from 'react-dom';
import { api, brl, Busca, contem, DEMO, Erro, Modal, Passo, Selo, useDados, Vazio } from '../ui';

const SIT: Record<string, ['verde' | 'amarelo' | 'vermelho' | 'cinza', string]> = {
  rascunho: ['amarelo', 'a aprovar'], aprovada: ['verde', 'aprovada · a receber'], recebida: ['cinza', 'recebida'], cancelada: ['vermelho', 'cancelada'],
};
const dataBr = (d: string) => d.slice(0, 10).split('-').reverse().join('/');

export function Compras({ gestor }: { gestor: boolean }) {
  const { dados, erro, recarregar } = useDados<any[]>('/compras');
  const [nova, setNova] = useState(false);
  const [receber, setReceber] = useState<any>(null);
  const [falha, setFalha] = useState('');
  const [filtro, setFiltro] = useState('');

  const acao = (id: number, qual: string) => api(`/compras/${id}/${qual}`, {}).then(recarregar).catch((e) => setFalha(e.message));

  const [folha, setFolha] = useState<any>(null);
  const [envio, setEnvio] = useState<any>(null);

  return (
    <section className="pilha">
      <div className="barra">
        {gestor && <button className="primario" onClick={() => setNova(true)}>+ Nova compra</button>}
        <Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar por fornecedor, insumo ou situação" />
      </div>
      <Erro msg={erro || falha} />
      {dados && !dados.length && <Vazio>{gestor ? 'Nenhuma compra lançada.' : 'Nenhuma compra aprovada esperando recebimento.'}</Vazio>}
      {dados?.filter((c) => !filtro.trim() || contem(`#${c.id} ${c.fornecedor_nome ?? 'sem fornecedor'} ${SIT[c.situacao][1]} ${c.itens.map((i: any) => i.nome).join(' ')}`, filtro)).map((c) => (
        <article className="cartao" key={c.id}>
          <header className="entre">
            <h3>#{c.id} · {c.fornecedor_nome ?? 'Sem fornecedor'} <small>{dataBr(c.data)}</small></h3>
            <Selo cor={SIT[c.situacao][0]}>{SIT[c.situacao][1]}</Selo>
          </header>
          <ul className="itens-compra">{c.itens.map((i: any) => (
            <li key={i.id}>
              <span>{i.embalagens} × {i.nome} <small>({i.embalagem_nome})</small>
                {c.situacao === 'recebida' && Number(i.embalagens_recebidas) !== Number(i.embalagens) && <Selo cor="amarelo">chegou {i.embalagens_recebidas}</Selo>}</span>
              {gestor && <span>{brl(i.embalagens * i.preco_embalagem)}</span>}
            </li>
          ))}</ul>
          {c.observacao && <p><small>{c.observacao}</small></p>}
          {c.enviada_em && <p><small>Enviada por WhatsApp em {new Date(c.enviada_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} para {c.enviada_para}.</small></p>}
          <footer className="entre">
            <strong>{gestor ? brl(c.total) : ''}</strong>
            <div className="barra">
              {gestor && c.situacao === 'rascunho' && <button className="primario" onClick={() => acao(c.id, 'aprovar')}>Aprovar</button>}
              {c.situacao === 'aprovada' && <button className="primario" onClick={() => setReceber(c)}>Receber</button>}
              {c.situacao === 'aprovada' && <button onClick={() => setFolha(c)}>Imprimir lista</button>}
              {gestor && c.situacao === 'aprovada' && <button onClick={() => setEnvio(c)}>Enviar por WhatsApp</button>}
              {gestor && (c.situacao === 'rascunho' || c.situacao === 'aprovada') && <button className="fantasma" onClick={() => acao(c.id, 'cancelar')}>Cancelar</button>}
            </div>
          </footer>
        </article>
      ))}
      {folha && <Folha compra={folha} onFechar={() => setFolha(null)} />}
      {envio && <Enviar compra={envio} onFechar={() => setEnvio(null)} onEnviada={() => { setEnvio(null); recarregar(); }} />}
      {nova && <NovaCompra onFechar={() => setNova(false)} onSalvar={() => { setNova(false); recarregar(); }} />}
      {receber && <Receber compra={receber} gestor={gestor} onFechar={() => setReceber(null)} onSalvar={() => { setReceber(null); recarregar(); }} />}
    </section>
  );
}

function NovaCompra({ onFechar, onSalvar }: { onFechar: () => void; onSalvar: () => void }) {
  const { dados: insumos } = useDados<any[]>('/insumos');
  const { dados: fornecedores } = useDados<any[]>('/fornecedores');
  const [fornecedor, setFornecedor] = useState('');
  const [itens, setItens] = useState([{ insumo_id: '', embalagens: '', preco_embalagem: '' }]);
  const [erro, setErro] = useState('');
  const [codigo, setCodigo] = useState('');
  const mudar = (i: number, parte: object) => setItens(itens.map((l, j) => (j === i ? { ...l, ...parte } : l)));

  // Leitor de código de barras: acha o insumo e põe na compra (soma 1 se já estiver na lista).
  function lerCodigo() {
    const cod = codigo.replace(/\D/g, '');
    if (!cod) return;
    const ins = insumos?.find((x) => String(x.codigos ?? '').split(', ').includes(cod));
    setCodigo('');
    if (!ins) return setErro(`Nenhum insumo com o código ${cod}. Cadastre o código em Receitas e fichas → Insumos.`);
    setErro('');
    const ja = itens.findIndex((l) => l.insumo_id === String(ins.id));
    if (ja >= 0) return mudar(ja, { embalagens: String((Number(itens[ja].embalagens) || 0) + 1) });
    const nova = { insumo_id: String(ins.id), embalagens: '1', preco_embalagem: String(ins.ultimo_preco ?? '') };
    const vazia = itens.findIndex((l) => !l.insumo_id);
    setItens(vazia >= 0 ? itens.map((l, j) => (j === vazia ? nova : l)) : [...itens, nova]);
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/compras', {
        fornecedor_id: fornecedor ? Number(fornecedor) : null,
        itens: itens.filter((i) => i.insumo_id).map((i) => ({
          insumo_id: Number(i.insumo_id), embalagens: Number(i.embalagens),
          preco_embalagem: i.preco_embalagem === '' ? undefined : Number(i.preco_embalagem),
        })),
      });
      onSalvar();
    } catch (err: any) { setErro(err.message); }
  }

  return (
    <Modal titulo="Nova compra" onFechar={onFechar} largo>
      <form onSubmit={salvar} className="pilha">
        <label className="campo"><span>Fornecedor</span>
          <select value={fornecedor} onChange={(e) => setFornecedor(e.target.value)}>
            <option value="">Sem fornecedor (supermercado)</option>
            {(fornecedores ?? []).filter((f) => f.ativo).map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
          </select></label>
        <label className="campo"><span>Ler código de barras</span>
          <input value={codigo} inputMode="numeric" placeholder="Passe o leitor ou digite o código e tecle Enter"
            onChange={(e) => setCodigo(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); lerCodigo(); } }} /></label>
        {itens.map((l, i) => {
          const ins = insumos?.find((x) => String(x.id) === l.insumo_id);
          return (
            <div className="linha-item" key={i}>
              <select value={l.insumo_id} required aria-label="Insumo"
                onChange={(e) => mudar(i, { insumo_id: e.target.value, preco_embalagem: String(insumos?.find((x) => String(x.id) === e.target.value)?.ultimo_preco ?? '') })}>
                <option value="">Insumo…</option>
                {(insumos ?? []).filter((x) => x.ativo).map((x) => <option key={x.id} value={x.id}>{x.nome} — {x.embalagem_nome}</option>)}
              </select>
              <input className="curto" type="number" min="0" step="any" placeholder="Qtd." required aria-label={`Embalagens${ins ? ` de ${ins.embalagem_nome}` : ''}`}
                value={l.embalagens} onChange={(e) => mudar(i, { embalagens: e.target.value })} />
              <input className="curto" type="number" min="0" step="0.01" placeholder="R$ cada" aria-label="Preço por embalagem"
                value={l.preco_embalagem} onChange={(e) => mudar(i, { preco_embalagem: e.target.value })} />
              {itens.length > 1 && <button type="button" className="fantasma" aria-label="Remover" onClick={() => setItens(itens.filter((_, j) => j !== i))}>✕</button>}
            </div>
          );
        })}
        <Erro msg={erro} />
        <footer>
          <button type="button" className="fantasma" onClick={() => setItens([...itens, { insumo_id: '', embalagens: '', preco_embalagem: '' }])}>+ Item</button>
          <button type="submit" className="primario">Salvar rascunho</button>
        </footer>
      </form>
    </Modal>
  );
}

function Receber({ compra, gestor, onFechar, onSalvar }: { compra: any; gestor: boolean; onFechar: () => void; onSalvar: () => void }) {
  const [itens, setItens] = useState(compra.itens.map((i: any) => ({ id: i.id, embalagens_recebidas: String(i.embalagens), preco_embalagem: String(i.preco_embalagem ?? '') })));
  const [erro, setErro] = useState('');
  const mudar = (id: number, parte: object) => setItens(itens.map((l: any) => (l.id === id ? { ...l, ...parte } : l)));

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api(`/compras/${compra.id}/receber`, {
        itens: itens.map((i: any) => ({
          id: i.id, embalagens_recebidas: Number(i.embalagens_recebidas),
          preco_embalagem: gestor && i.preco_embalagem !== '' ? Number(i.preco_embalagem) : undefined,
        })),
      });
      onSalvar();
    } catch (err: any) { setErro(err.message); }
  }

  return (
    <Modal titulo={`Receber compra #${compra.id}`} onFechar={onFechar} largo>
      <form onSubmit={salvar} className="pilha">
        <p className="explica">Confira o que chegou. Ajuste a quantidade se veio diferente{gestor ? ' e o preço pago, que passa a valer no custo' : ''}.</p>
        {compra.itens.map((i: any) => {
          const l = itens.find((x: any) => x.id === i.id);
          return (
            <div className="linha-item" key={i.id}>
              <span className="cresce">{i.nome} <small>({i.embalagem_nome}) · pedido: {i.embalagens}</small></span>
              <Passo valor={l.embalagens_recebidas} rotulo={`recebido de ${i.nome}`} onMudar={(v) => mudar(i.id, { embalagens_recebidas: String(v) })} />
              {gestor && <input className="curto" type="number" min="0" step="0.01" aria-label={`Preço pago por ${i.embalagem_nome}`}
                value={l.preco_embalagem} onChange={(e) => mudar(i.id, { preco_embalagem: e.target.value })} />}
            </div>
          );
        })}
        <Erro msg={erro} />
        <footer><button type="submit" className="primario">Confirmar recebimento</button></footer>
      </form>
    </Modal>
  );
}

/** Folha de papel da lista de compras: uma linha por item, com caixa para marcar e espaço para o preço pago. */
function Folha({ compra, onFechar }: { compra: any; onFechar: () => void }) {
  const imprimir = () => { try { window.print(); } catch { /* sem impressora neste aparelho */ } };
  const folha = (
    <div className="folha">
      <h2>{compra.fornecedor_nome ? `Pedido de compra nº ${compra.id}` : `Lista de compras nº ${compra.id}`}</h2>
      <p>{compra.fornecedor_nome ?? 'Compra da equipe no supermercado'} · {dataBr(compra.data)}</p>
      <table>
        <thead><tr><th className="col-marca">✓</th><th>Qtd.</th><th>Item</th><th>Embalagem</th><th className="dir">Preço pago</th></tr></thead>
        <tbody>{compra.itens.map((i: any) => (
          <tr key={i.id}><td className="col-marca"><span className="quadrado" /></td><td><strong>{i.embalagens}</strong></td><td>{i.nome}</td><td>{i.embalagem_nome}</td><td className="linha-preco" /></tr>
        ))}</tbody>
      </table>
      {compra.observacao && <p>Obs.: {compra.observacao}</p>}
      <p className="rodape-folha">Quem comprou: ______________________ &nbsp; Total pago: R$ ____________</p>
    </div>
  );
  return (
    <Modal titulo="Lista para imprimir" onFechar={onFechar} largo>
      {folha}
      {/* Cópia fora da tela, que é a única coisa que vai para o papel. */}
      {createPortal(<div className="so-impressao">{folha}</div>, document.body)}
      {DEMO && <p className="aviso demo">Na demonstração a impressora não abre. No sistema instalado, o botão manda esta folha para a impressora do tablet ou do computador.</p>}
      <footer><button className="primario grande" onClick={imprimir}>Imprimir</button></footer>
    </Modal>
  );
}

/** Confere a mensagem e os celulares antes de mandar. O envio passa pelo n8n, que fala com o WhatsApp. */
function Enviar({ compra, onFechar, onEnviada }: { compra: any; onFechar: () => void; onEnviada: () => void }) {
  const { dados: m, erro } = useDados<any>(`/compras/${compra.id}/mensagem`);
  const [falha, setFalha] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar() {
    setEnviando(true);
    try { await api(`/compras/${compra.id}/enviar`, {}); onEnviada(); }
    catch (e: any) { setFalha(e.message); setEnviando(false); }
  }

  return (
    <Modal titulo="Enviar por WhatsApp" onFechar={onFechar} largo>
      <Erro msg={erro} />
      {m && (
        <div className="pilha">
          <h3>Quem recebe</h3>
          {m.destinatarios.length
            ? <ul className="itens-compra">{m.destinatarios.map((d: any) => <li key={d.numero}><span>{d.nome} <Selo cor="cinza">{d.tipo}</Selo></span><span>+{d.numero}</span></li>)}</ul>
            : <p className="aviso erro">Nenhum celular cadastrado. Informe o WhatsApp do fornecedor (Receitas e fichas → Fornecedores) ou os celulares da equipe (Configurações → Parâmetros).</p>}
          <h3>Mensagem</h3>
          <pre className="mensagem">{m.texto}</pre>
          {!m.configurado && <p className="aviso demo">O envio automático depende do n8n, que ainda não está configurado (Configurações → Parâmetros). Enquanto isso, dá para abrir a mensagem no WhatsApp deste aparelho.</p>}
          <Erro msg={falha} />
          <footer>
            <a className="botao" href={'https://wa.me/?text=' + encodeURIComponent(m.texto)} target="_blank" rel="noreferrer">Abrir no WhatsApp deste aparelho</a>
            <button className="primario grande" disabled={enviando || !m.configurado || !m.destinatarios.length} onClick={enviar}>{enviando ? 'Enviando…' : `Enviar para ${m.destinatarios.length} celular(es)`}</button>
          </footer>
        </div>
      )}
    </Modal>
  );
}
