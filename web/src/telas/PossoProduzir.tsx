import { useEffect, useState } from 'react';
import { api, Busca, contem, Erro, num, Objeto, Passo, qtd, Selo, Vazio } from '../ui';

export function PossoProduzir() {
  const [r, setR] = useState<any>(null);
  const [plano, setPlano] = useState<Record<number, number>>({});
  const [erro, setErro] = useState('');
  const [filtro, setFiltro] = useState('');

  const calcular = (p: Record<number, number>) => {
    const itens = Object.entries(p).map(([id, q]) => ({ produto_id: Number(id), quantidade: q })).filter((i) => i.quantidade > 0);
    api('/calculos/posso-produzir', { plano: itens }).then((d) => { setR(d); setErro(''); }).catch((e) => setErro(e.message));
  };
  useEffect(() => calcular({}), []);
  const mudar = (id: number, q: number) => { const novo = { ...plano, [id]: q }; setPlano(novo); calcular(novo); };

  if (!r) return <Erro msg={erro} />;
  const simulando = Object.values(plano).some((v) => v > 0);
  const total = Object.values(plano).reduce((s, v) => s + v, 0);

  return (
    <section className="pilha">
      <p className="explica">Cada cartão mostra quanto dá para fazer com o estoque de agora e qual insumo trava. Use − e + para planejar
        bateladas: o que você reserva para um salgado sai na hora da conta dos outros.</p>
      <div className="barra"><Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar salgado ou insumo que limita" /></div>
      <Erro msg={erro} />
      {simulando && (
        <div className="barra">
          <strong>Plano: {num(total)} salgados</strong>
          <button className="fantasma" onClick={() => { setPlano({}); calcular({}); }}>Limpar plano</button>
        </div>
      )}
      {r.falta_no_plano.length > 0 && (
        <p className="aviso erro">O plano não cabe no estoque. Falta: {r.falta_no_plano.map((f: any) => `${f.nome} (${qtd(f.falta, f.unidade)})`).join(', ')}.</p>
      )}
      {filtro.trim() && !r.produtos.some((p: any) => contem(`${p.nome} ${p.tamanho} ${p.limitante ?? ''}`, filtro)) && <Vazio>Nada encontrado para "{filtro.trim()}".</Vazio>}
      <div className="grade-obj largo">{r.produtos.filter((p: any) => !filtro.trim() || contem(`${p.nome} ${p.tamanho} ${p.limitante ?? ''}`, filtro)).map((p: any) => (
        <Objeto key={p.id} titulo={`${p.nome} ${p.tamanho}`} cor={p.sem_ficha ? 'amarelo' : p.maximo === 0 ? 'vermelho' : 'verde'}
          sub={p.categoria === 'nobre' ? 'Nobre' : 'Padrão'}>
          {p.sem_ficha ? <Selo cor="amarelo">sem ficha técnica</Selo> : (
            <>
              <span className="obj-numero">{num(p.maximo)} <small>dá para fazer · {p.bateladas} batelada(s)</small></span>
              <small>{p.limitante ? `Limite: ${p.limitante.toLowerCase()}` : 'Sem limite'}{p.pronto_freezer > 0 ? ` · ${num(p.pronto_freezer)} no freezer` : ''}</small>
              {p.destravar && <small>Comprando {p.destravar.comprar} de {p.destravar.insumo.toLowerCase()}, sobe para <strong>{num(p.destravar.novo_maximo)}</strong>.</small>}
              <span className="linha-passo"><small>Pretendo fazer</small>
                <Passo valor={plano[p.id] ?? 0} passo={p.por_batelada} rotulo={`${p.nome} ${p.tamanho}`} onMudar={(v) => mudar(p.id, v)} /></span>
            </>
          )}
        </Objeto>
      ))}</div>
    </section>
  );
}
