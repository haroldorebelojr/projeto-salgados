import { useRef, useState } from 'react';
import { Fornecedores } from './Fornecedores';
import { MaterialForm } from './MaterialForm';
import { Abas, api, brl, Busca, Cadastro, Campo, type CampoDef, Erro, limpar, Modal, Objeto, contem, qtd, qtdEm, Quantidade, Selo, useDados, Vazio } from '../ui';


export function Cadastros({ gestor }: { gestor: boolean }) {
  const [aba, setAba] = useState('produtos');
  const abas: [string, string][] = [['produtos', 'Produtos e fichas'], ['receitas', 'Receitas base']];
  if (gestor) abas.push(['insumos', 'Insumos'], ['fornecedores', 'Fornecedores']);
  return (
    <section className="pilha">
      <Abas abas={abas} atual={aba} onMudar={setAba} />
      {aba === 'produtos' && <Produtos gestor={gestor} />}
      {aba === 'receitas' && <Receitas gestor={gestor} />}
      {aba === 'insumos' && <Insumos />}
      {aba === 'fornecedores' && <Fornecedores />}
    </section>
  );
}

function Insumos() {
  // Para alterar, o formulário precisa do saldo atual; ele vem da lista do estoque.
  const { dados: saldos } = useDados<any[]>('/estoque/insumos');
  return (
    <Cadastro rota="insumos" nomeItem="Material" podeEditar campos={[]}
      busca={{ dica: 'Pesquisar insumo ou ler código de barras', texto: (l) => `${l.nome} ${l.codigos ?? ''} ${l.embalagem_nome} ${l.fornecedor_nome ?? ''} ${l.tipo}` }}
      formulario={(r, fechar, salvo) => (
        <MaterialForm material={r.id ? { ...r, fisico: saldos?.find((x) => x.id === r.id)?.fisico } : undefined} onFechar={fechar} onSalvar={salvo} />
      )}
      cartao={(l) => ({
        titulo: l.nome,
        foto: l.foto_v ? `/api/insumos/${l.id}/foto?v=${l.foto_v}` : null,
        sub: `${l.embalagem_nome || 'sem embalagem'} · ${qtd(l.embalagem_qtd, l.unidade)}`,
        extra: <>
          <span className="obj-numero">{l.ultimo_preco > 0 ? brl(l.ultimo_preco) : <Selo cor="vermelho">sem preço</Selo>} {l.preco_estimado && <Selo cor="amarelo">estimado</Selo>}</span>
          <small>{l.fornecedor_nome ?? 'sem fornecedor'}{l.codigos ? ' · com código de barras' : ''}</small>
        </>,
      })} />
  );
}

// ---------------------------------------------------------------- Receitas base

function Receitas({ gestor }: { gestor: boolean }) {
  const { dados, erro, recarregar } = useDados<any[]>('/receitas');
  const [edit, setEdit] = useState<any>(null);
  const [filtro, setFiltro] = useState('');
  return (
    <>
      <div className="barra">
        {gestor && <button className="primario" onClick={() => setEdit({ tipo: 'recheio', itens: [{ insumo_id: '', quantidade: '', exib: null }] })}>+ Receita base</button>}
        <Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar receita ou ingrediente" />
      </div>
      <p className="explica">Massa e recheios, em peso. O rendimento é o peso medido da receita pronta, não a soma dos ingredientes.</p>
      <Erro msg={erro} />
      {dados && !dados.length && <Vazio>Nenhuma receita base cadastrada.</Vazio>}
      <div className="grade-cartoes">
        {dados?.filter((r) => r.ativo && (!filtro.trim() || contem(`${r.nome} ${r.tipo} ${r.itens.map((i: any) => i.nome).join(' ')}`, filtro))).map((r) => (
          <article className={'cartao' + (gestor ? ' clicavel' : '')} key={r.id}
            onClick={() => gestor && setEdit({ ...r, itens: r.itens.map((i: any) => ({ insumo_id: String(i.insumo_id), quantidade: i.quantidade, exib: i.unidade_exibicao })) })}>
            <header className="entre"><h3>{r.nome}</h3><Selo cor="cinza">{r.tipo}</Selo></header>
            <ul className="itens-compra">{r.itens.map((i: any) => <li key={i.insumo_id}><span>{i.nome}</span><span>{qtdEm(i.quantidade, i.unidade, i.unidade_exibicao)}</span></li>)}</ul>
            <p>Rende <strong>{qtdEm(r.rendimento_g, 'g', r.rendimento_exibicao)}</strong>{gestor && <> · custo {brl(r.custo_total)} ({brl(r.custo_por_kg)}/kg)</>}</p>
            {r.modo_preparo && <p><small>{r.modo_preparo}</small></p>}
          </article>
        ))}
      </div>
      {edit && <EditarReceita receita={edit} onFechar={() => setEdit(null)} onSalvar={() => { setEdit(null); recarregar(); }} />}
    </>
  );
}

function EditarReceita({ receita, onFechar, onSalvar }: { receita: any; onFechar: () => void; onSalvar: () => void }) {
  const { dados: insumos } = useDados<any[]>('/insumos');
  const [r, setR] = useState(receita);
  const [erro, setErro] = useState('');
  const mudarItem = (i: number, parte: object) => setR((x: any) => ({ ...x, itens: x.itens.map((l: any, j: number) => (j === i ? { ...l, ...parte } : l)) }));

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api(r.id ? `/receitas/${r.id}` : '/receitas', {
        nome: r.nome, tipo: r.tipo, rendimento_g: Number(r.rendimento_g), rendimento_exibicao: r.rendimento_exibicao ?? null, modo_preparo: r.modo_preparo ?? '',
        itens: r.itens.filter((i: any) => i.insumo_id).map((i: any) => ({ insumo_id: Number(i.insumo_id), quantidade: Number(i.quantidade), unidade_exibicao: i.exib })),
      }, r.id ? 'PUT' : 'POST');
      onSalvar();
    } catch (err: any) { setErro(err.message); }
  }

  return (
    <Modal titulo={r.id ? 'Alterar receita base' : 'Nova receita base'} onFechar={onFechar} largo>
      <form onSubmit={salvar} className="pilha">
        <div className="grade duas">
          <Campo def={{ chave: 'nome', rotulo: 'Nome', obrigatorio: true }} valor={r.nome} onMudar={(v) => setR({ ...r, nome: v })} />
          <Campo def={{ chave: 'tipo', rotulo: 'Tipo', tipo: 'select', obrigatorio: true, opcoes: [['massa', 'Massa'], ['recheio', 'Recheio'], ['outro', 'Outro']] }} valor={r.tipo} onMudar={(v) => setR({ ...r, tipo: v })} />
          <label className="campo"><span>Rendimento medido</span>
            <Quantidade base={r.rendimento_g} unidade="g" exib={r.rendimento_exibicao} required rotulo="Rendimento medido"
              onMudar={(b, e) => setR((x: any) => ({ ...x, rendimento_g: b, rendimento_exibicao: e }))} />
            <small>Peso da receita pronta</small></label>
        </div>
        <h3>Ingredientes</h3>
        {r.itens.map((l: any, i: number) => {
          const ins = insumos?.find((x) => String(x.id) === l.insumo_id);
          return (
            <div className="linha-item" key={i}>
              <select value={l.insumo_id} required aria-label="Insumo" onChange={(e) => mudarItem(i, { insumo_id: e.target.value })}>
                <option value="">Insumo…</option>
                {(insumos ?? []).filter((x) => x.ativo && x.tipo === 'ingrediente').map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
              </select>
              <Quantidade key={l.insumo_id} base={l.quantidade} unidade={ins?.unidade ?? 'g'} exib={l.exib} required rotulo="Quantidade"
                onMudar={(b, e) => mudarItem(i, { quantidade: b, exib: e })} />
              {r.itens.length > 1 && <button type="button" className="fantasma" aria-label="Remover" onClick={() => setR({ ...r, itens: r.itens.filter((_: any, j: number) => j !== i) })}>✕</button>}
            </div>
          );
        })}
        <label className="campo"><span>Modo de preparo (opcional)</span>
          <textarea rows={3} value={r.modo_preparo ?? ''} onChange={(e) => setR({ ...r, modo_preparo: e.target.value })} /></label>
        <Erro msg={erro} />
        <footer>
          <button type="button" className="fantasma" onClick={() => setR({ ...r, itens: [...r.itens, { insumo_id: '', quantidade: '', exib: null }] })}>+ Ingrediente</button>
          <button type="submit" className="primario">Salvar</button>
        </footer>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- Produtos e fichas

const CAMPOS_PRODUTO: CampoDef[] = [
  { chave: 'nome', rotulo: 'Sabor', obrigatorio: true },
  { chave: 'tipo', rotulo: 'Tipo de produto', tipo: 'select', obrigatorio: true, opcoes: [['salgado', 'Salgado'], ['bebida', 'Bebida'], ['doce', 'Doce'], ['outro', 'Outro']] },
  { chave: 'categoria', rotulo: 'Categoria', tipo: 'select', obrigatorio: true, opcoes: [['padrao', 'Padrão'], ['nobre', 'Nobre']] },
  { chave: 'tamanho', rotulo: 'Tamanho', tipo: 'select', obrigatorio: true, opcoes: [['P', 'P (12 g)'], ['M', 'M (20 g)'], ['G', 'G (100 g)']] },
  { chave: 'peso_g', rotulo: 'Peso modelado (g)', tipo: 'numero', obrigatorio: true },
  { chave: 'formato', rotulo: 'Formato', tipo: 'select', obrigatorio: true, opcoes: ['Gota', 'Circular', 'Circular alongado', 'Travesseiro', 'Forminha'].map((f) => [f, f]) },
  { chave: 'bico', rotulo: 'Bico da POP 4.0', tipo: 'numero' },
  { chave: 'codigo', rotulo: 'Código do lote', obrigatorio: true, ajuda: 'Prefixo curto, ex.: CXM' },
  { chave: 'validade_dias', rotulo: 'Validade fora do freezer (dias)', tipo: 'numero' },
  { chave: 'validade_congelado_dias', rotulo: 'Validade congelado (dias)', tipo: 'numero', ajuda: 'Quantos dias pode ficar no freezer. Padrão: 30 dias.' },
  { chave: 'temperatura_min', rotulo: 'Temperatura mínima (°C)', tipo: 'numero', ajuda: 'Ex: -18 para freezer comum.' },
  { chave: 'temperatura_max', rotulo: 'Temperatura máxima (°C)', tipo: 'numero', ajuda: 'Ex: -15 para freezer comum.' },
  { chave: 'ordem_recheio', rotulo: 'Ordem na fila (1 = recheio mais suave)', tipo: 'numero' },
  { chave: 'alergenico', rotulo: 'Bloco de alergênicos (crustáceos, peixes)', tipo: 'sim-nao' },
  { chave: 'preco_venda_cento', rotulo: 'Preço de venda do cento (R$)', tipo: 'numero', ajuda: 'Preço que você cobra normalmente pelo cento. Deixe em branco para usar o preço mínimo calculado pela ficha.' },
  { chave: 'descricao', rotulo: 'Descrição para o cliente', ajuda: 'Texto curto que aparece no cartão enviado ao cliente. Ex.: "Recheio cremoso de frango desfiado."' },
  { chave: 'foto', rotulo: 'Foto do produto', tipo: 'foto' },
  { chave: 'ativo', rotulo: 'À venda', tipo: 'sim-nao' },
];

function Produtos({ gestor }: { gestor: boolean }) {
  const { dados, erro, recarregar } = useDados<any[]>('/produtos');
  const [aberto, setAberto] = useState<any>(null);
  const [inativos, setInativos] = useState(false);
  const [filtro, setFiltro] = useState('');
  const [selecionados, setSelecionados] = useState<number[]>([]);
  const [modoCozinha, setModoCozinha] = useState(false);
  const areaImpressao = useRef<HTMLDivElement>(null);

  const linhas = (dados ?? []).filter((p) => (filtro.trim()
    ? contem(`${p.nome} ${p.tamanho} ${p.formato} ${p.categoria === 'nobre' ? 'nobre' : 'padrão'} ${p.codigo}`, filtro)
    : inativos || p.ativo));

  function alternarSelecao(id: number) {
    setSelecionados((s) => s.includes(id) ? s.filter((x) => x !== id) : [...s, id]);
  }

  function imprimir(cozinha: boolean) {
    setModoCozinha(cozinha);
    setTimeout(() => window.print(), 100);
  }

  const paraPrint = dados?.filter((p) => selecionados.includes(p.id)) ?? [];

  return (
    <>
      <div className="barra">
        {gestor && <button className="primario" onClick={() => setAberto({ categoria: 'padrao', tamanho: 'M', peso_g: 20, bico: 2, validade_dias: 90, ordem_recheio: 5, alergenico: false, descricao: '', ativo: true })}>+ Produto</button>}
        <Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar salgado" />
        <label className="caixa"><input type="checkbox" checked={inativos} onChange={(e) => setInativos(e.target.checked)} /> Mostrar os que não estão à venda</label>
      </div>
      {selecionados.length > 0 && (
        <div className="barra">
          <span className="suave">{selecionados.length} selecionado{selecionados.length > 1 ? 's' : ''}</span>
          <button className="fantasma" onClick={() => imprimir(true)}>🖨 Imprimir — Cozinha</button>
          <button className="fantasma" onClick={() => imprimir(false)}>🖨 Imprimir — Cliente</button>
          <button className="fantasma" onClick={() => setSelecionados([])}>Limpar seleção</button>
        </div>
      )}
      {gestor && <p className="explica">Custo do cento = matéria-prima (ficha × último preço) + perda prevista + custos fixos e mão de obra rateados pelo peso. Preço mínimo = custo ÷ (1 − taxas − margem), com os números de Configurações. Toque em um produto para editar; marque a caixa para imprimir em lote.</p>}
      {gestor && dados?.some((p) => p.sem_indiretos) && <p className="aviso demo">O preço mínimo ainda cobre só a matéria-prima. Lance energia, internet, aluguel e salários em Configurações → Custos do mês e a produção prevista em Parâmetros para ele cobrir tudo.</p>}
      <Erro msg={erro} />
      {dados && !linhas.length && <Vazio>Nenhum salgado encontrado{filtro.trim() ? ` para "${filtro.trim()}"` : ''}.</Vazio>}
      <div className="grade-obj">{linhas.map((p) => (
        <div key={p.id} style={{ position: 'relative' }}>
          <label className="caixa" style={{ position: 'absolute', top: 8, left: 8, zIndex: 1 }}>
            <input type="checkbox" checked={selecionados.includes(p.id)} onChange={() => alternarSelecao(p.id)} />
          </label>
          <Objeto titulo={`${p.nome} ${p.tamanho}`} sub={`${p.formato} · ${qtd(p.peso_g, 'g')}`}
            foto={p.foto_v ? `/api/produtos/${p.id}/foto?v=${p.foto_v}` : null}
            inativo={!p.ativo} onClick={() => setAberto(p)}>
            <span className="selos">
              {p.categoria === 'nobre' && <Selo cor="cinza">Nobre</Selo>} {p.alergenico && <Selo cor="amarelo">alergênico</Selo>}
              {p.ficha ? <Selo cor="verde">ficha v{p.ficha.versao} · {p.ficha.unidades_por_batelada} por batelada</Selo> : <Selo cor="amarelo">sem ficha</Selo>}
            </span>
            {gestor && p.ficha && (p.sem_preco?.length
              ? <Selo cor="amarelo">custo incompleto</Selo>
              : <>
                {p.preco_venda_cento
                  ? <span className="obj-numero">{brl(p.preco_venda_cento)} <small>o cento</small> <Selo cor="verde">tabela</Selo></span>
                  : <span className="obj-numero" style={{ color: 'var(--suave)' }}>{brl(p.preco_minimo_cento_direto)} <small>o cento (mínimo)</small></span>}
                <small>custo {brl(p.custo_total_cento)} · mín. {brl(p.preco_minimo_cento_direto)} direto · {brl(p.preco_minimo_cento_ifood)} iFood {p.preco_estimado?.length > 0 && <Selo cor="amarelo">estimado</Selo>}</small>
              </>)}
          </Objeto>
        </div>
      ))}</div>
      {aberto && <ProdutoFicha produto={aberto} gestor={gestor} onFechar={() => setAberto(null)} onSalvar={() => { setAberto(null); recarregar(); }} />}

      {/* Área oculta que aparece só na impressão */}
      <div ref={areaImpressao} className="so-impressao">
        {paraPrint.map((p) => <CartaoPrint key={p.id} produto={p} cozinha={modoCozinha} />)}
      </div>
    </>
  );
}

/** Cartão de impressão de um produto — modo cozinha (ficha completa) ou cliente (foto + descrição). */
function CartaoPrint({ produto: p, cozinha }: { produto: any; cozinha: boolean }) {
  return (
    <div className="cartao-print">
      {p.foto_v && <img src={`/api/produtos/${p.id}/foto?v=${p.foto_v}`} alt={p.nome} className="print-foto" />}
      <div className="print-corpo">
        <h2>{p.nome} {p.tamanho}</h2>
        {!cozinha && p.descricao && <p>{p.descricao}</p>}
        {!cozinha && <p><small>{p.categoria === 'nobre' ? 'Linha Nobre' : 'Linha Padrão'}{p.alergenico ? ' · Contém alergênicos (crustáceos)' : ''} · Validade: {p.validade_dias} dias congelado</small></p>}
        {cozinha && p.ficha && (
          <>
            <p><strong>Ficha técnica v{p.ficha.versao}</strong> · {p.ficha.unidades_por_batelada} unidades por batelada · perda {p.ficha.perda_prevista_pct}%</p>
            <ul>
              {(p.ficha.itens as any[]).map((i: any, k: number) => (
                <li key={k}>{i.nome ?? `Receita: ${i.nome}`} — {qtdEm(i.quantidade_por_unidade, i.unidade ?? 'g', i.unidade_exibicao)} por unidade</li>
              ))}
            </ul>
            {p.ficha.observacao && <p><em>{p.ficha.observacao}</em></p>}
          </>
        )}
      </div>
    </div>
  );
}

function ProdutoFicha({ produto, gestor, onFechar, onSalvar }: { produto: any; gestor: boolean; onFechar: () => void; onSalvar: () => void }) {
  const { dados: receitas } = useDados<any[]>('/receitas');
  const { dados: insumos } = useDados<any[]>('/insumos');
  const { dados: versoes } = useDados<any[]>(gestor && produto.id ? `/produtos/${produto.id}/fichas` : null);
  const [p, setP] = useState(produto);
  const f0 = produto.ficha;
  const [ficha, setFicha] = useState({
    unidades_por_batelada: String(f0?.unidades_por_batelada ?? ''),
    perda_prevista_pct: String(f0?.perda_prevista_pct ?? 3),
    itens: (f0?.itens ?? []).map((i: any) => ({
      papel: '', ref: i.receita_id ? `r:${i.receita_id}` : `i:${i.insumo_id}`, quantidade: i.quantidade_por_unidade, exib: i.unidade_exibicao ?? null,
    })) as { papel: string; ref: string; quantidade: number | string; exib: string | null }[],
  });
  const [mexeuFicha, setMexeuFicha] = useState(false);
  const [erro, setErro] = useState('');

  const mudarFicha = (parte: object) => { setFicha((f) => ({ ...f, ...parte })); setMexeuFicha(true); };
  const mudarItem = (i: number, parte: object) => { setFicha((f) => ({ ...f, itens: f.itens.map((l, j) => (j === i ? { ...l, ...parte } : l)) })); setMexeuFicha(true); };
  const unidadeDe = (ref: string) => (ref.startsWith('r:') ? 'g' : insumos?.find((x) => `i:${x.id}` === ref)?.unidade ?? '');
  const papelDe = (ref: string) => {
    if (ref.startsWith('r:')) return receitas?.find((x) => `r:${x.id}` === ref)?.tipo === 'massa' ? 'massa' : 'recheio';
    return insumos?.find((x) => `i:${x.id}` === ref)?.tipo === 'embalagem' ? 'embalagem' : 'empanamento';
  };

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    try {
      let id = p.id;
      const corpo = limpar(p, CAMPOS_PRODUTO);
      id = (await api(id ? `/produtos/${id}` : '/produtos', corpo, id ? 'PUT' : 'POST')).id;
      const itens = ficha.itens.filter((i) => i.ref && Number(i.quantidade) > 0);
      if (mexeuFicha && itens.length) {
        await api(`/produtos/${id}/ficha`, {
          unidades_por_batelada: Number(ficha.unidades_por_batelada), perda_prevista_pct: Number(ficha.perda_prevista_pct),
          itens: itens.map((i) => ({
            papel: i.papel || papelDe(i.ref), quantidade_por_unidade: Number(i.quantidade), unidade_exibicao: i.exib,
            ...(i.ref.startsWith('r:') ? { receita_id: Number(i.ref.slice(2)) } : { insumo_id: Number(i.ref.slice(2)) }),
          })),
        });
      }
      onSalvar();
    } catch (err: any) { setErro(err.message); }
  }

  if (!gestor) {
    return (
      <Modal titulo={`${produto.nome} ${produto.tamanho}`} onFechar={onFechar}>
        <p>{produto.formato} · {qtd(produto.peso_g, 'g')} modelado{produto.bico ? ` · bico ${produto.bico}` : ''}</p>
        {!f0 ? <Vazio>Este produto ainda não tem ficha técnica.</Vazio> : (
          <>
            <ul className="itens-compra">{f0.itens.map((i: any, k: number) => <li key={k}><span>{i.nome}</span><span>{qtdEm(i.quantidade_por_unidade, i.unidade, i.unidade_exibicao)} por unidade</span></li>)}</ul>
            <p>Rendimento: <strong>{f0.unidades_por_batelada} unidades por batelada</strong> · perda prevista {f0.perda_prevista_pct}%</p>
          </>
        )}
      </Modal>
    );
  }

  return (
    <Modal titulo={p.id ? `${produto.nome} ${produto.tamanho}` : 'Novo produto'} onFechar={onFechar} largo>
      <form onSubmit={salvar} className="pilha">
        <div className="grade duas">
          {CAMPOS_PRODUTO.map((c) => <Campo key={c.chave} def={c} valor={p[c.chave]} onMudar={(v) => setP({ ...p, [c.chave]: v })} />)}
        </div>

        <h3>Ficha técnica {f0 && <Selo cor="verde">versão {f0.versao} vigente</Selo>}</h3>
        <p className="explica">Gramas de cada receita base e de cada insumo direto por unidade. Para embalagem, 1 caixa a cada 100 unidades = 0,01.
          Salvar uma alteração cria uma nova versão; a anterior fica guardada.</p>
        {ficha.itens.map((l, i) => (
          <div className="linha-item" key={i}>
            <select value={l.ref} aria-label="Receita base ou insumo" onChange={(e) => mudarItem(i, { ref: e.target.value })}>
              <option value="">Receita base ou insumo…</option>
              <optgroup label="Receitas base">{(receitas ?? []).filter((x) => x.ativo).map((x) => <option key={x.id} value={`r:${x.id}`}>{x.nome}</option>)}</optgroup>
              <optgroup label="Insumos diretos">{(insumos ?? []).filter((x) => x.ativo && (x.tipo === 'ingrediente' || x.tipo === 'embalagem')).map((x) => <option key={x.id} value={`i:${x.id}`}>{x.nome}</option>)}</optgroup>
            </select>
            <Quantidade key={l.ref} base={l.quantidade} unidade={unidadeDe(l.ref) || 'g'} exib={l.exib} rotulo="Quantidade por salgado"
              onMudar={(b, e) => mudarItem(i, { quantidade: b, exib: e })} />
            <small>por salgado</small>
            <button type="button" className="fantasma" aria-label="Remover" onClick={() => mudarFicha({ itens: ficha.itens.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        <div className="barra"><button type="button" className="fantasma" onClick={() => mudarFicha({ itens: [...ficha.itens, { papel: '', ref: '', quantidade: '', exib: null }] })}>+ Item da ficha</button></div>
        <div className="grade duas">
          <Campo def={{ chave: 'upb', rotulo: 'Unidades por batelada', tipo: 'numero', ajuda: 'Medido: conte o total de uma batelada de teste' }}
            valor={ficha.unidades_por_batelada} onMudar={(v) => mudarFicha({ unidades_por_batelada: v })} />
          <Campo def={{ chave: 'perda', rotulo: 'Perda prevista (%)', tipo: 'numero' }} valor={ficha.perda_prevista_pct} onMudar={(v) => mudarFicha({ perda_prevista_pct: v })} />
        </div>
        {f0 && (produto.sem_preco?.length
          ? <p className="aviso erro">Custo incompleto. Sem preço de compra: {produto.sem_preco.join(', ')}.</p>
          : <p>Custo do cento hoje: <strong>{brl(produto.custo_total_cento)}</strong>
            <br /><small>matéria-prima {brl(produto.custo_cento)} + perda prevista {brl(produto.custo_perda_cento)} + fixos e mão de obra {produto.sem_indiretos ? 'não informados' : brl(produto.custo_indireto_cento)}</small>
            <br /><small>preço mínimo {brl(produto.preco_minimo_cento_direto)} direto · {brl(produto.preco_minimo_cento_ifood)} iFood{produto.preco_minimo_cento_frito != null && ` · ${brl(produto.preco_minimo_cento_frito)} entregue frito`}</small>
            {produto.preco_estimado?.length > 0 && <><br /><small>Inclui preço estimado de: {produto.preco_estimado.join(', ')}.</small></>}</p>)}
        {f0?.observacao && <p><small>{f0.observacao}</small></p>}
        {versoes && versoes.length > 1 && (
          <p><small>Versões guardadas: {versoes.map((v) => `v${v.versao} (${new Date(v.criado_em).toLocaleDateString('pt-BR')}${v.vigente ? ', vigente' : ''})`).join(' · ')}</small></p>
        )}
        <Erro msg={erro} />
        <footer>
          <button type="button" className="fantasma" onClick={() => window.print()}>🖨 Imprimir ficha</button>
          <button type="submit" className="primario">Salvar</button>
        </footer>
      </form>
      {/* Área de impressão individual: só mostra ao imprimir */}
      <div className="so-impressao">
        <CartaoPrint produto={{ ...p, ficha: produto.ficha, foto_v: produto.foto_v }} cozinha />
        <CartaoPrint produto={{ ...p, ficha: produto.ficha, foto_v: produto.foto_v }} cozinha={false} />
      </div>
    </Modal>
  );
}
