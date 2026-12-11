import { useState } from 'react';
import { api, brl, Campo, Erro, Modal, qtd, Quantidade, useDados } from '../ui';

const TIPOS: [string, string, string][] = [
  ['ingrediente', 'Ingrediente', 'Vai na receita do salgado'],
  ['embalagem', 'Embalagem', 'Caixa, saco, etiqueta'],
  ['higiene', 'Higiene e limpeza', 'Detergente, álcool, papel'],
  ['apoio', 'Outro material', 'Luva, touca, gás'],
];
const MEDIDAS: [string, string, string][] = [
  ['g', 'Por peso', 'quilo ou grama'],
  ['ml', 'Por volume', 'litro ou mililitro'],
  ['un', 'Por unidade', 'conta um a um'],
];
const EMBALAGENS: Record<string, string[]> = {
  g: ['saco', 'pacote', 'pote', 'balde', 'a granel'],
  ml: ['garrafa', 'galão', 'caixa', 'frasco'],
  un: ['caixa', 'pacote', 'cartela', 'avulso'],
};
const POR: Record<string, string> = { g: 'o quilo', ml: 'o litro', un: 'a unidade' };

/** Botões grandes de escolha única, no lugar de lista suspensa. */
function Opcoes({ rotulo, valor, opcoes, onMudar, travado }: {
  rotulo: string; valor: string; opcoes: [string, string, string][]; onMudar: (v: string) => void; travado?: boolean;
}) {
  return (
    <div className="opcoes" role="radiogroup" aria-label={rotulo}>
      {opcoes.map(([v, nome, dica]) => (
        <button type="button" key={v} role="radio" aria-checked={valor === v} disabled={travado && valor !== v}
          className={'opcao' + (valor === v ? ' sim' : '')} onClick={() => onMudar(v)}>
          <strong>{nome}</strong><small>{dica}</small>
        </button>
      ))}
    </div>
  );
}

/**
 * Cadastro de material em quatro passos, de cima para baixo: o que é, como é comprado, quanto há e detalhes opcionais.
 * Serve para criar (no Estoque ou em Insumos) e para alterar um material existente.
 */
export function MaterialForm({ material, onFechar, onSalvar }: { material?: any; onFechar: () => void; onSalvar: (nome: string) => void }) {
  const novo = !material?.id;
  const { dados: fornecedores } = useDados<any[]>('/fornecedores');
  const [m, setM] = useState<Record<string, any>>(() => ({
    nome: '', tipo: 'ingrediente', unidade: 'g', embalagem_qtd: '', embalagem_nome: '', ultimo_preco: '', preco_estimado: false,
    estoque_inicial: '', estoque_minimo: '', fornecedor_id: '', alergenico: '', codigos: '', ativo: true, ...(material ?? {}),
    ...(material?.ultimo_preco === 0 ? { ultimo_preco: '' } : {}),
  }));
  // Enquanto a pessoa não escrever o nome da embalagem à mão, ele é montado sozinho ("galão de 5 L").
  const [nomeManual, setNomeManual] = useState(!novo && !!material?.embalagem_nome);
  const [forma, setForma] = useState('');
  const [erro, setErro] = useState('');
  const mudar = (parte: Record<string, any>) => setM((x) => ({ ...x, ...parte }));

  const nomeEmbalagem = (f: string, q: any, un: string) => {
    if (!f) return '';
    if (f === 'a granel' || f === 'avulso') return f;
    if (!(Number(q) > 0)) return f;
    return un === 'un' ? `${f} com ${Number(q)}` : `${f} de ${qtd(Number(q), un)}`;
  };
  const mudarEmbalagem = (parte: { forma?: string; qtd?: any; unidade?: string }) => {
    const f = parte.forma ?? forma, q = parte.qtd ?? m.embalagem_qtd, un = parte.unidade ?? m.unidade;
    if (parte.forma !== undefined) setForma(f);
    mudar({
      ...(parte.qtd !== undefined ? { embalagem_qtd: parte.qtd } : {}),
      ...(parte.unidade !== undefined ? { unidade: un, embalagem_qtd: '', estoque_inicial: '', estoque_minimo: '' } : {}),
      ...(nomeManual ? {} : { embalagem_nome: nomeEmbalagem(f, parte.unidade !== undefined ? '' : q, un) }),
    });
  };

  const preco = Number(m.ultimo_preco) || 0;
  const porEmb = Number(m.embalagem_qtd) || 0;
  const precoBase = porEmb > 0 ? preco / porEmb : 0; // por g, ml ou un
  const tenho = Number(novo ? m.estoque_inicial : material?.fisico) || 0;

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!String(m.nome).trim()) return setErro('Dê um nome ao material.');
    if (!(porEmb > 0)) return setErro('Informe quanto vem em cada embalagem.');
    const corpo: Record<string, any> = {
      nome: String(m.nome).trim(), tipo: m.tipo, unidade: m.unidade, embalagem_nome: m.embalagem_nome ?? '', embalagem_qtd: porEmb,
      ultimo_preco: preco, preco_estimado: preco > 0 && !!m.preco_estimado, estoque_minimo: Number(m.estoque_minimo) || 0,
      fornecedor_id: m.fornecedor_id ? Number(m.fornecedor_id) : null, alergenico: m.alergenico ?? '', codigos: m.codigos ?? '',
      ...(m.foto !== undefined ? { foto: m.foto } : {}),
      ...(novo ? { estoque_inicial: Number(m.estoque_inicial) || 0 } : { ativo: m.ativo }),
    };
    try { await api(novo ? '/insumos' : `/insumos/${material.id}`, corpo, novo ? 'POST' : 'PUT'); onSalvar(corpo.nome); }
    catch (err: any) { setErro(err.message); }
  }

  return (
    <Modal titulo={novo ? 'Novo material' : material.nome} onFechar={onFechar} largo>
      <form onSubmit={salvar} className="passos">
        <section>
          <h3><span className="n">1</span> O que é</h3>
          <label className="campo"><span>Nome</span>
            <input value={m.nome} placeholder="Ex.: Farinha de trigo, Detergente" autoFocus={novo} onChange={(e) => mudar({ nome: e.target.value })} /></label>
          <Opcoes rotulo="Tipo de material" valor={m.tipo} opcoes={TIPOS} onMudar={(v) => mudar({ tipo: v })} />
        </section>

        <section>
          <h3><span className="n">2</span> Como você compra</h3>
          <Opcoes rotulo="Como é medido" valor={m.unidade} opcoes={MEDIDAS} travado={!novo} onMudar={(v) => mudarEmbalagem({ unidade: v })} />
          {!novo && <small>A forma de medir não muda depois do cadastro, para não bagunçar o estoque já lançado.</small>}
          <div className="linha-campos">
            <label className="campo"><span>Quanto vem em cada embalagem</span>
              <Quantidade key={m.unidade} base={m.embalagem_qtd} unidade={m.unidade} rotulo="Quanto vem em cada embalagem" onMudar={(b) => mudarEmbalagem({ qtd: b })} /></label>
            <label className="campo"><span>Preço de uma embalagem</span>
              <span className="dinheiro"><span aria-hidden="true">R$</span>
                <input type="number" min="0" step="0.01" inputMode="decimal" placeholder="0,00" value={m.ultimo_preco} onChange={(e) => mudar({ ultimo_preco: e.target.value })} /></span></label>
          </div>
          <div>
            <span className="rotulo">Vem em</span>
            <div className="fichas">
              {EMBALAGENS[m.unidade].map((f) => (
                <button type="button" key={f} className={forma === f && !nomeManual ? 'marcado' : ''} onClick={() => { setNomeManual(false); setForma(f); mudar({ embalagem_nome: nomeEmbalagem(f, m.embalagem_qtd, m.unidade) }); }}>{f}</button>
              ))}
            </div>
          </div>
          <label className="campo"><span>Nome da embalagem</span>
            <input value={m.embalagem_nome ?? ''} placeholder="Toque em uma opção acima ou escreva: saco de 5 kg" onChange={(e) => { setNomeManual(true); mudar({ embalagem_nome: e.target.value }); }} /></label>
          {preco > 0 && (
            <div className="opcoes dois" role="radiogroup" aria-label="Origem do preço">
              <button type="button" role="radio" aria-checked={!m.preco_estimado} className={'opcao' + (!m.preco_estimado ? ' sim' : '')} onClick={() => mudar({ preco_estimado: false })}><strong>Preço conferido</strong><small>Vi na loja ou na nota</small></button>
              <button type="button" role="radio" aria-checked={!!m.preco_estimado} className={'opcao' + (m.preco_estimado ? ' sim' : '')} onClick={() => mudar({ preco_estimado: true })}><strong>Preço estimado</strong><small>Ainda vou confirmar</small></button>
            </div>
          )}
          {precoBase > 0 && <p className="resumo">Sai por <strong>{brl(precoBase * (m.unidade === 'un' ? 1 : 1000))}</strong> {POR[m.unidade]}.</p>}
        </section>

        <section>
          <h3><span className="n">3</span> Quanto você tem</h3>
          <div className="linha-campos">
            {novo
              ? <label className="campo"><span>Tenho agora</span>
                <Quantidade key={'i' + m.unidade} base={m.estoque_inicial} unidade={m.unidade} rotulo="Tenho agora" onMudar={(b) => mudar({ estoque_inicial: b })} />
                <small>Deixe em branco se ainda não comprou.</small></label>
              : <div className="campo"><span>Em estoque</span><strong className="obj-numero">{material.fisico != null ? qtd(material.fisico, m.unidade) : '—'}</strong>
                <small>Muda por compra recebida ou por contagem, na tela Estoque.</small></div>}
            <label className="campo"><span>Avisar quando baixar de</span>
              <Quantidade key={'m' + m.unidade} base={m.estoque_minimo} unidade={m.unidade} rotulo="Avisar quando baixar de" onMudar={(b) => mudar({ estoque_minimo: b })} />
              <small>É o estoque mínimo.</small></label>
          </div>
          {precoBase > 0 && tenho > 0 && <p className="resumo">Esse estoque vale <strong>{brl(precoBase * tenho)}</strong>.</p>}
        </section>

        <details>
          <summary><span className="n">4</span> Mais detalhes <small>fornecedor, foto, código de barras — opcional</small></summary>
          <div className="pilha">
            <label className="campo"><span>Fornecedor fixo</span>
              <select value={m.fornecedor_id ?? ''} onChange={(e) => mudar({ fornecedor_id: e.target.value })}>
                <option value="">Nenhum: a equipe compra no supermercado</option>
                {(fornecedores ?? []).filter((f) => f.ativo).map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
              </select></label>
            <Campo def={{ chave: 'foto', rotulo: 'Foto', tipo: 'foto' }} valor={m.foto}
              fotoAtual={material?.id && material.foto_v ? `/api/insumos/${material.id}/foto?v=${material.foto_v}` : null} onMudar={(v) => mudar({ foto: v })} />
            <label className="campo"><span>Código de barras</span>
              <input value={m.codigos ?? ''} inputMode="numeric" placeholder="Passe o leitor aqui ou digite os números" onChange={(e) => mudar({ codigos: e.target.value })} />
              <small>Mais de uma marca? Separe os códigos por vírgula.</small></label>
            {m.tipo === 'ingrediente' && <label className="campo"><span>Alergênico</span>
              <input value={m.alergenico ?? ''} placeholder="Ex.: glúten, leite, crustáceos" onChange={(e) => mudar({ alergenico: e.target.value })} /></label>}
          </div>
        </details>

        <Erro msg={erro} />
        <footer>
          {!novo && <button type="button" className="fantasma" onClick={() => mudar({ ativo: !m.ativo })}>{m.ativo ? 'Desativar' : 'Reativar'}</button>}
          <button type="submit" className="primario grande">{novo ? 'Cadastrar' : 'Salvar'}</button>
        </footer>
      </form>
    </Modal>
  );
}
