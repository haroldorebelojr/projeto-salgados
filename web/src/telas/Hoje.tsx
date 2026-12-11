import { Erro, qtd, useDados, type Usuario } from '../ui';

export function Hoje({ usuario, irPara }: { usuario: Usuario; irPara: (tela: string) => void }) {
  const { dados: h, erro } = useDados<any>('/hoje');
  if (!h) return <Erro msg={erro} />;
  const tudoCerto = !h.insumos_baixos.length && !h.compras_a_receber.length && !h.compras_a_aprovar && !h.produtos_sem_ficha.length;

  return (
    <section className="pilha">
      <div className="cartao destaque">
        <small>{h.data}</small>
        <h2>{h.dia.foco}</h2>
        <p>{h.dia.texto}</p>
      </div>

      {tudoCerto && <div className="cartao"><h3>Nenhum alerta</h3><p>Estoque acima do mínimo e nada pendente para você.</p></div>}

      {h.compras_a_aprovar > 0 && (
        <button className="cartao alerta amarelo" onClick={() => irPara('compras')}>
          <h3>{h.compras_a_aprovar} compra(s) esperando sua aprovação</h3><p>Toque para revisar e aprovar.</p>
        </button>
      )}

      {h.compras_a_receber.length > 0 && (
        <button className="cartao alerta" onClick={() => irPara('compras')}>
          <h3>Compras a receber</h3>
          <ul>{h.compras_a_receber.map((c: any) => <li key={c.id}>#{c.id} · {c.fornecedor ?? 'Sem fornecedor'} · {c.itens} item(ns)</li>)}</ul>
        </button>
      )}

      {h.insumos_baixos.length > 0 && (
        <button className="cartao alerta vermelho" onClick={() => irPara('estoque')}>
          <h3>Insumos abaixo do mínimo</h3>
          <ul>{h.insumos_baixos.map((i: any) => (
            <li key={i.nome}>{i.nome}: <strong>{qtd(i.fisico, i.unidade)}</strong> (mínimo {qtd(i.estoque_minimo, i.unidade)})</li>
          ))}</ul>
        </button>
      )}

      {usuario.perfil === 'gestor' && h.produtos_sem_ficha.length > 0 && (
        <button className="cartao alerta amarelo" onClick={() => irPara('cadastros')}>
          <h3>Produtos ativos sem ficha técnica</h3>
          <p>{h.produtos_sem_ficha.map((p: any) => `${p.nome} ${p.tamanho}`).join(' · ')}</p>
          <p><small>Sem ficha o sistema não calcula custo, material nem "Posso produzir".</small></p>
        </button>
      )}
    </section>
  );
}
