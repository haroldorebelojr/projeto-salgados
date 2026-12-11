import { useState } from 'react';
import { api, brl, Erro, num, qtd, Selo, useDados } from '../ui';

interface Linha { produto_id: string; quantidade: string }

export function CalcularPedido({ irPara }: { irPara: (tela: string) => void }) {
  const { dados: produtos } = useDados<any[]>('/produtos');
  const [linhas, setLinhas] = useState<Linha[]>([{ produto_id: '', quantidade: '' }]);
  const [r, setR] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState('');

  const mudar = (i: number, parte: Partial<Linha>) => { setLinhas(linhas.map((l, j) => (j === i ? { ...l, ...parte } : l))); setR(null); };

  async function calcular(e: React.FormEvent) {
    e.preventDefault(); setMsg('');
    try {
      setR(await api('/calculos/pedido', {
        itens: linhas.filter((l) => l.produto_id && Number(l.quantidade) > 0).map((l) => ({ produto_id: Number(l.produto_id), quantidade: Number(l.quantidade) })),
      }));
      setErro('');
    } catch (err: any) { setErro(err.message); }
  }

  async function gerarCompra() {
    try {
      const { ids } = await api('/compras/da-lista', { itens: r.material.map((m: any) => ({ insumo_id: m.insumo_id, embalagens: m.embalagens })) });
      setMsg(`${ids.length} compra(s) criada(s) como rascunho, uma para cada fornecedor e uma para a equipe. Revise e aprove em Compras.`);
    } catch (err: any) { setErro(err.message); }
  }

  const faltam = r?.material.filter((m: any) => m.falta > 0) ?? [];
  const ativos = (produtos ?? []).filter((p) => p.ativo);

  return (
    <section className="pilha">
      <p className="explica">Digite o que foi pedido. O sistema devolve a lista de material, o custo direto e o que falta comprar,
        já arredondado para a embalagem de compra. O que já está em compra aberta não entra de novo. O desconto do estoque congelado entra com o módulo de lotes.</p>
      <form onSubmit={calcular} className="cartao pilha">
        {linhas.map((l, i) => (
          <div className="linha-item" key={i}>
            <select value={l.produto_id} onChange={(e) => mudar(i, { produto_id: e.target.value })} aria-label="Produto" required>
              <option value="">Escolha o salgado…</option>
              {ativos.map((p) => <option key={p.id} value={p.id}>{p.nome} {p.tamanho}{p.ficha ? '' : ' (sem ficha)'}</option>)}
            </select>
            <input className="curto" type="number" min="1" inputMode="numeric" placeholder="Qtd." aria-label="Quantidade" required
              value={l.quantidade} onChange={(e) => mudar(i, { quantidade: e.target.value })} />
            {linhas.length > 1 && <button type="button" className="fantasma" aria-label="Remover" onClick={() => { setLinhas(linhas.filter((_, j) => j !== i)); setR(null); }}>✕</button>}
          </div>
        ))}
        <div className="barra">
          <button type="button" className="fantasma" onClick={() => setLinhas([...linhas, { produto_id: '', quantidade: '' }])}>+ Outro salgado</button>
          <button type="submit" className="primario">Calcular</button>
        </div>
      </form>
      <Erro msg={erro} />

      {r && (
        <>
          {r.sem_ficha.length > 0 && <p className="aviso erro">Sem ficha técnica, fora do cálculo: {r.sem_ficha.join(', ')}.</p>}
          <div className="numeros">
            <div><small>Unidades do pedido</small><strong>{num(r.unidades)}</strong></div>
            <div><small>A produzir (com a perda prevista)</small><strong>{num(r.a_produzir)}</strong></div>
            <div><small>Custo direto do pedido</small><strong>{brl(r.custo_direto_total)}</strong></div>
            <div><small>Custo por unidade</small><strong>{brl(r.custo_direto_unitario)}</strong></div>
            <div><small>Compra do que falta</small><strong>{brl(r.custo_compras)}</strong></div>
          </div>
          <div className="rolagem"><table>
            <thead><tr><th>Insumo</th><th className="dir">Necessário</th><th className="dir">Estoque livre</th><th className="dir">Já em compra</th><th className="dir">Falta</th><th>Vai para a lista de compras</th><th>Quem recebe o pedido</th></tr></thead>
            <tbody>{r.material.map((m: any) => (
              <tr key={m.insumo_id}>
                <td>{m.nome}</td>
                <td className="dir">{qtd(m.necessario, m.unidade)}</td>
                <td className="dir">{qtd(m.livre, m.unidade)}</td>
                <td className="dir">{m.a_caminho > 0 ? qtd(m.a_caminho, m.unidade) : '—'}</td>
                <td className="dir">{m.falta > 0 ? <strong className="ruim">{qtd(m.falta, m.unidade)}</strong> : '0'}</td>
                <td>{m.embalagens > 0 ? <>{m.embalagens} × {m.embalagem_nome || m.nome} <small>({brl(m.custo_estimado)})</small></> : <Selo cor="verde">tem</Selo>}</td>
                <td>{m.embalagens > 0 ? (m.fornecedor ?? <Selo cor="cinza">equipe · supermercado</Selo>) : ''}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {msg ? <p className="aviso ok">{msg} <button className="fantasma" onClick={() => irPara('compras')}>Abrir Compras</button></p>
            : faltam.length > 0 && <div className="barra"><button className="primario" onClick={gerarCompra}>Gerar compra do que falta</button></div>}
        </>
      )}
    </section>
  );
}
