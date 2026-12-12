import { useState } from 'react';
import { api, Busca, Campo, type CampoDef, contem, Erro, limpar, Modal, Objeto, Selo, useDados, Vazio } from '../ui';

const CAMPOS: CampoDef[] = [
  { chave: 'nome', rotulo: 'Nome', obrigatorio: true },
  { chave: 'whatsapp', rotulo: 'WhatsApp para receber pedidos', tipo: 'telefone', ajuda: 'É para este celular que o pedido de compra é enviado.' },
  { chave: 'contato', rotulo: 'Outros contatos (nome do vendedor, telefone fixo)' },
  { chave: 'prazo_entrega_dias', rotulo: 'Prazo de entrega (dias)', tipo: 'numero' },
];

/** Fornecedores como objetos: tocar abre o cadastro e a lista de insumos que ele fornece. */
export function Fornecedores() {
  const { dados, erro, recarregar } = useDados<any[]>('/fornecedores');
  const [aberto, setAberto] = useState<any>(null);
  const [filtro, setFiltro] = useState('');
  const [inativos, setInativos] = useState(false);
  const lista = (dados ?? []).filter((f) => (inativos || f.ativo) && (!filtro.trim() || contem(`${f.nome} ${f.contato} ${f.whatsapp}`, filtro)));

  return (
    <>
      <div className="barra">
        <button className="primario" onClick={() => setAberto({ prazo_entrega_dias: 0, insumo_ids: [], ativo: true })}>+ Fornecedor</button>
        <Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar fornecedor" />
        <label className="caixa"><input type="checkbox" checked={inativos} onChange={(e) => setInativos(e.target.checked)} /> Mostrar inativos</label>
      </div>
      <p className="explica">O insumo ligado a um fornecedor passa a ter fornecedor fixo: quando faltar, entra no pedido dele.
        Insumo sem fornecedor vai para a lista da equipe no supermercado.</p>
      <Erro msg={erro} />
      {dados && !lista.length && <Vazio>{filtro.trim() ? `Nada encontrado para "${filtro.trim()}".` : 'Nenhum fornecedor cadastrado.'}</Vazio>}
      <div className="grade-obj largo">{lista.map((f) => (
        <Objeto key={f.id} titulo={f.nome} sub={f.whatsapp ? `WhatsApp ${f.whatsapp}` : 'sem WhatsApp'} inativo={!f.ativo} onClick={() => setAberto(f)}>
          <span className="obj-numero">{f.insumo_ids.length} <small>insumo(s) vinculado(s)</small></span>
          <small>{f.contato || 'sem outros contatos'} · entrega em {f.prazo_entrega_dias} dia(s)</small>
        </Objeto>
      ))}</div>
      {aberto && <Fornecedor fornecedor={aberto} fornecedores={dados ?? []} onFechar={() => setAberto(null)} onSalvar={() => { setAberto(null); recarregar(); }} />}
    </>
  );
}

function Fornecedor({ fornecedor, fornecedores, onFechar, onSalvar }: { fornecedor: any; fornecedores: any[]; onFechar: () => void; onSalvar: () => void }) {
  const { dados: insumos } = useDados<any[]>('/insumos');
  const [f, setF] = useState(fornecedor);
  const [marcados, setMarcados] = useState<Set<number>>(new Set(fornecedor.insumo_ids));
  const [filtro, setFiltro] = useState('');
  const [soMarcados, setSoMarcados] = useState(false);
  const [erro, setErro] = useState('');

  const alternar = (id: number) => setMarcados((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const nomeDe = (id: number | null) => fornecedores.find((x) => x.id === id)?.nome;

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    try {
      const corpo = limpar(f, CAMPOS);
      if (f.id) corpo.ativo = f.ativo;
      const salvo = await api(f.id ? `/fornecedores/${f.id}` : '/fornecedores', corpo, f.id ? 'PUT' : 'POST');
      await api(`/fornecedores/${salvo.id}/insumos`, { insumo_ids: [...marcados] }, 'PUT');
      onSalvar();
    } catch (err: any) { setErro(err.message); }
  }

  const visiveis = (insumos ?? []).filter((i) => i.ativo && (!soMarcados || marcados.has(i.id)) && (!filtro.trim() || contem(`${i.nome} ${i.embalagem_nome} ${i.codigos ?? ''}`, filtro)));
  // Insumos que hoje são de outro fornecedor e vão trocar para este ao salvar.
  const trocando = (insumos ?? []).filter((i) => marcados.has(i.id) && i.fornecedor_id && i.fornecedor_id !== f.id);

  return (
    <Modal titulo={f.id ? fornecedor.nome : 'Novo fornecedor'} onFechar={onFechar} largo>
      <form onSubmit={salvar} className="pilha">
        <div className="grade duas">
          {CAMPOS.map((c) => <Campo key={c.chave} def={c} valor={f[c.chave]} onMudar={(v) => setF((x: any) => ({ ...x, [c.chave]: v }))} />)}
        </div>

        <h3>Insumos deste fornecedor <Selo cor="verde">{marcados.size} marcado(s)</Selo></h3>
        <p className="explica">Toque nos insumos que este fornecedor entrega. Tocar de novo desmarca.</p>
        <div className="barra">
          <Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar insumo ou ler código de barras" />
          <button type="button" className={soMarcados ? 'marcado' : ''} aria-pressed={soMarcados} onClick={() => setSoMarcados(!soMarcados)}>Só os marcados</button>
        </div>
        {insumos && !visiveis.length && <Vazio>Nenhum insumo encontrado.</Vazio>}
        <div className="grade-escolha" role="group" aria-label="Insumos deste fornecedor">{visiveis.map((i) => {
          const sim = marcados.has(i.id);
          const outro = i.fornecedor_id && i.fornecedor_id !== f.id ? nomeDe(i.fornecedor_id) : null;
          return (
            <button type="button" key={i.id} className={'escolha' + (sim ? ' sim' : '')} aria-pressed={sim} onClick={() => alternar(i.id)}>
              <span className="caixa-marca" aria-hidden="true">{sim ? '✓' : ''}</span>
              <span><strong>{i.nome}</strong><small>{i.embalagem_nome || 'sem embalagem'}{outro ? ` · hoje de ${outro}` : ''}</small></span>
            </button>
          );
        })}</div>
        {trocando.length > 0 && <p className="aviso demo">Ao salvar, {trocando.map((i) => i.nome).join(', ')} {trocando.length > 1 ? 'deixam' : 'deixa'} o fornecedor atual e {trocando.length > 1 ? 'passam' : 'passa'} para este.</p>}
        <Erro msg={erro} />
        <footer>
          {f.id && <button type="button" className="fantasma" onClick={() => setF((x: any) => ({ ...x, ativo: !x.ativo }))}>{f.ativo ? 'Desativar' : 'Reativar'}</button>}
          <button type="submit" className="primario grande">Salvar</button>
        </footer>
      </form>
    </Modal>
  );
}
