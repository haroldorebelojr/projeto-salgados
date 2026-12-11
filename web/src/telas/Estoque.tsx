import { useState } from 'react';
import { Abas, api, brl, Busca, contem, Erro, Modal, Objeto, qtd, Quantidade, Selo, useDados, Vazio } from '../ui';
import { MaterialForm } from './MaterialForm';

const COR = { ok: 'verde', baixo: 'amarelo', zerado: 'vermelho' } as const;
const TEXTO = { ok: 'ok', baixo: 'abaixo do mínimo', zerado: 'zerado' } as const;
const TIPO: Record<string, string> = { compra: 'Compra', producao: 'Produção', expedicao: 'Expedição', perda: 'Perda', ajuste: 'Ajuste de contagem', uso: 'Uso' };
const MOTIVOS = ['Venceu', 'Estragou', 'Caiu ou derramou', 'Embalagem danificada'];

const GRUPO: Record<string, string> = { producao: 'Produção', apoio: 'Apoio' };
const NOME_TIPO: Record<string, string> = { ingrediente: 'Ingrediente', embalagem: 'Embalagem', higiene: 'Higiene e limpeza', apoio: 'Outros materiais' };
const POR: Record<string, string> = { g: 'kg', ml: 'L', un: 'un' };
/** Preço por kg, por litro ou por unidade, para comparar itens. */
const precoPor = (i: any) => `${brl(i.preco_unidade * (i.unidade === 'un' ? 1 : 1000))}/${POR[i.unidade]}`;

export function Estoque({ gestor }: { gestor: boolean }) {
  const [aba, setAba] = useState('saldos');
  const [novo, setNovo] = useState(false);
  const [versao, setVersao] = useState(0); // muda a cada cadastro, para as abas recarregarem
  const [msg, setMsg] = useState('');
  const abas: [string, string][] = [['saldos', 'O que tenho'], ...(gestor ? [['valor', 'Quanto vale'] as [string, string]] : []), ['movimentos', 'Movimentos']];
  return (
    <section className="pilha">
      {gestor && <div className="barra"><button className="primario" onClick={() => { setNovo(true); setMsg(''); }}>+ Novo material</button></div>}
      {msg && <p className="aviso ok">{msg}</p>}
      <Abas abas={abas} atual={aba} onMudar={setAba} />
      {aba === 'saldos' && <Saldos key={versao} />}
      {aba === 'valor' && <Valor key={versao} />}
      {aba === 'movimentos' && <Movimentos key={versao} />}
      {novo && <MaterialForm onFechar={() => setNovo(false)} onSalvar={(nome) => { setNovo(false); setVersao((v) => v + 1); setMsg(`${nome} cadastrado.`); }} />}
    </section>
  );
}

/** Quanto custa o estoque: quantidade de cada item × último preço, somado por grupo (produção e apoio). Só o gestor vê. */
function Valor() {
  const { dados, erro } = useDados<any[]>('/estoque/insumos');
  const [filtro, setFiltro] = useState('');
  const [comSaldo, setComSaldo] = useState(true);
  if (!dados) return <Erro msg={erro} />;

  const soma = (l: any[]) => l.reduce((s, i) => s + i.valor, 0);
  const total = soma(dados);
  const estimados = dados.filter((i) => i.fisico > 0 && i.preco_estimado);
  const semPreco = dados.filter((i) => i.fisico > 0 && !(i.ultimo_preco > 0));
  const visiveis = dados.filter((i) => (!comSaldo || i.fisico > 0) && (!filtro.trim() || contem(`${i.nome} ${NOME_TIPO[i.tipo]} ${GRUPO[i.grupo]}`, filtro)));

  return (
    <>
      <div className="numeros">
        <div><small>Estoque inteiro</small><strong>{brl(total)}</strong></div>
        {['producao', 'apoio'].map((g) => {
          const v = soma(dados.filter((i) => i.grupo === g));
          return <div key={g}><small>{GRUPO[g]}</small><strong>{brl(v)}</strong><small>{total > 0 ? `${Math.round((v / total) * 100)}% do total` : ''}</small></div>;
        })}
      </div>
      <p className="explica">Valor = quantidade em estoque × último preço de compra. Não inclui os salgados prontos no freezer, que entram com o módulo de lotes.</p>
      {estimados.length > 0 && <p className="aviso demo">{brl(soma(estimados))} deste total vêm de {estimados.length} item(ns) com preço estimado: {estimados.map((i) => i.nome).join(', ')}.</p>}
      {semPreco.length > 0 && <p className="aviso erro">Fora da conta por estarem sem preço: {semPreco.map((i) => i.nome).join(', ')}.</p>}
      <div className="barra">
        <Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar item, tipo ou grupo" />
        <button className={comSaldo ? 'marcado' : ''} aria-pressed={comSaldo} onClick={() => setComSaldo(!comSaldo)}>Só o que tem em estoque</button>
      </div>
      {['producao', 'apoio'].map((g) => {
        const itens = visiveis.filter((i) => i.grupo === g).sort((a, b) => b.valor - a.valor);
        if (!itens.length) return null;
        return (
          <div className="pilha" key={g}>
            <h2>{GRUPO[g]} <small>{brl(soma(itens))}</small></h2>
            <div className="rolagem"><table>
              <thead><tr><th>Item</th><th>Tipo</th><th className="dir">Em estoque</th><th className="dir">Último preço</th><th className="dir">Valor</th></tr></thead>
              <tbody>
                {itens.map((i) => (
                  <tr key={i.id}>
                    <td><strong>{i.nome}</strong></td>
                    <td>{NOME_TIPO[i.tipo]}</td>
                    <td className="dir">{qtd(i.fisico, i.unidade)}</td>
                    <td className="dir">{i.ultimo_preco > 0 ? precoPor(i) : <Selo cor="vermelho">sem preço</Selo>} {i.preco_estimado && <Selo cor="amarelo">estimado</Selo>}</td>
                    <td className="dir"><strong>{brl(i.valor)}</strong></td>
                  </tr>
                ))}
                <tr className="total"><td colSpan={4}>Total de {GRUPO[g].toLowerCase()}</td><td className="dir">{brl(soma(itens))}</td></tr>
              </tbody>
            </table></div>
          </div>
        );
      })}
      {!visiveis.length && <Vazio>{filtro.trim() ? `Nada encontrado para "${filtro.trim()}".` : 'Nenhum item com saldo em estoque.'}</Vazio>}
    </>
  );
}

function Saldos() {
  const { dados, erro, recarregar } = useDados<any[]>('/estoque/insumos');
  const [soAtencao, setSoAtencao] = useState(false);
  const [grupo, setGrupo] = useState<'todos' | 'producao' | 'apoio'>('todos');
  const [alvo, setAlvo] = useState<any>(null);
  const [contado, setContado] = useState<number | ''>('');
  const [acao, setAcao] = useState<'contar' | 'uso' | 'perda'>('contar');
  const [motivo, setMotivo] = useState('');
  const [msg, setMsg] = useState('');
  const [falha, setFalha] = useState('');
  const [filtro, setFiltro] = useState('');

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (acao === 'contar') {
        const { ajustes } = await api('/estoque/contagem', { itens: [{ insumo_id: alvo.id, contado }] });
        setMsg(ajustes.length ? `${alvo.nome}: contagem salva, estoque ajustado para ${qtd(Number(contado), alvo.unidade)}.` : `${alvo.nome}: conferiu com o sistema.`);
      } else {
        const { saldo } = await api('/estoque/baixa', { insumo_id: alvo.id, tipo: acao, quantidade: contado, motivo });
        setMsg(`${alvo.nome}: ${acao === 'perda' ? 'perda registrada' : 'uso registrado'} (${qtd(Number(contado), alvo.unidade)}). Ficaram ${qtd(saldo, alvo.unidade)}.`);
      }
      setAlvo(null); setFalha(''); recarregar();
    } catch (err: any) { setFalha(err.message); }
  }

  const atencao = (dados ?? []).filter((i) => i.situacao !== 'ok');
  const lista = (soAtencao ? atencao : dados ?? []).filter((i) => (grupo === 'todos' || i.grupo === grupo) && (!filtro.trim() || contem(`${i.nome} ${i.embalagem_nome} ${i.tipo} ${TEXTO[i.situacao as keyof typeof TEXTO]} ${NOME_TIPO[i.tipo]}`, filtro)));
  return (
    <>
      <div className="barra">
        {(['todos', 'producao', 'apoio'] as const).map((g) => (
          <button key={g} className={grupo === g ? 'marcado' : ''} aria-pressed={grupo === g} onClick={() => setGrupo(g)}>
            {g === 'todos' ? 'Tudo' : GRUPO[g]} ({(dados ?? []).filter((i) => g === 'todos' || i.grupo === g).length})</button>
        ))}
      </div>
      <div className="barra">
        <button className={soAtencao ? '' : 'marcado'} onClick={() => setSoAtencao(false)}>Todas as situações</button>
        <button className={soAtencao ? 'marcado' : ''} onClick={() => setSoAtencao(true)}>Precisam de atenção ({atencao.length})</button>
        <Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar item do estoque" />
      </div>
      <p className="explica">Toque em um item para contar, dar baixa do que usou ou registrar perda.</p>
      {msg && <p className="aviso ok">{msg}</p>}
      <Erro msg={erro} />
      {dados && !lista.length && <Vazio>{filtro.trim() ? `Nada encontrado para "${filtro.trim()}".` : soAtencao ? 'Nada abaixo do mínimo.' : 'Nenhum insumo cadastrado. Comece em Receitas e fichas → Insumos.'}</Vazio>}
      <div className="grade-obj">{lista.map((i) => (
        <Objeto key={i.id} titulo={i.nome} cor={COR[i.situacao as keyof typeof COR]}
          foto={i.foto_v ? `/api/insumos/${i.id}/foto?v=${i.foto_v}` : null}
          sub={`${NOME_TIPO[i.tipo]} · ${i.embalagem_nome || 'sem embalagem'}`}
          onClick={() => { setAlvo(i); setContado(''); setFalha(''); setMsg(''); setAcao('contar'); setMotivo(''); }}>
          <span className="obj-numero">{qtd(i.fisico, i.unidade)}</span>
          <span className="selos"><Selo cor={COR[i.situacao as keyof typeof COR]}>{TEXTO[i.situacao as keyof typeof TEXTO]}</Selo></span>
          <small>mínimo {qtd(i.estoque_minimo, i.unidade)}{i.reservado > 0 ? ` · reservado ${qtd(i.reservado, i.unidade)}` : ''}</small>
        </Objeto>
      ))}</div>
      {alvo && (
        <Modal titulo={alvo.nome} onFechar={() => setAlvo(null)}>
          <form onSubmit={salvar} className="pilha">
            <div className="numeros">
              <div><small>No sistema</small><strong>{qtd(alvo.fisico, alvo.unidade)}</strong></div>
              <div><small>Mínimo</small><strong>{qtd(alvo.estoque_minimo, alvo.unidade)}</strong></div>
            </div>
            <div className="opcoes tres" role="group" aria-label="O que você quer fazer">
              {([['contar', 'Contar', 'conferir o que tem'], ['uso', 'Usei', 'saiu para uso'], ['perda', 'Perdi', 'venceu, estragou, caiu']] as const).map(([k, t, d]) => (
                <button type="button" key={k} className={'opcao' + (acao === k ? ' sim' : '')} aria-pressed={acao === k}
                  onClick={() => { setAcao(k); setContado(''); setFalha(''); }}><strong>{t}</strong><small>{d}</small></button>
              ))}
            </div>
            <label className="campo grande"><span>{acao === 'contar' ? 'Quanto você contou?' : acao === 'uso' ? 'Quanto você usou?' : 'Quanto se perdeu?'}</span>
              <Quantidade key={alvo.id + acao} base={contado} unidade={alvo.unidade} required rotulo={`Quantidade de ${alvo.nome}`} onMudar={(b) => setContado(b)} /></label>
            {acao === 'perda' && (
              <div className="campo"><span>Por quê?</span>
                <div className="fichas">{MOTIVOS.map((m) => (
                  <button type="button" key={m} className={motivo === m ? 'marcado' : ''} aria-pressed={motivo === m} onClick={() => setMotivo(m)}>{m}</button>
                ))}</div>
                <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="ou escreva o motivo" aria-label="Motivo da perda" />
              </div>
            )}
            {acao === 'uso' && <p className="explica">Use para material de apoio e para o que sair fora de uma produção lançada no sistema.</p>}
            <Erro msg={falha} />
            <footer><button type="submit" className="primario grande">{acao === 'contar' ? 'Salvar contagem' : acao === 'uso' ? 'Dar baixa' : 'Registrar perda'}</button></footer>
          </form>
        </Modal>
      )}
    </>
  );
}

function Movimentos() {
  const { dados, erro } = useDados<any[]>('/estoque/movimentos');
  return (
    <>
      <Erro msg={erro} />
      {dados && !dados.length && <Vazio>Ainda não houve movimento de estoque.</Vazio>}
      {dados && dados.length > 0 && (
        <div className="rolagem"><table>
          <thead><tr><th>Quando</th><th>Item</th><th>Tipo</th><th className="dir">Quantidade</th><th>Origem</th><th>Quem</th></tr></thead>
          <tbody>{dados.map((m) => (
            <tr key={m.id}>
              <td>{new Date(m.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
              <td>{m.insumo}</td><td>{TIPO[m.tipo] ?? m.tipo}</td>
              <td className={'dir ' + (m.quantidade < 0 ? 'ruim' : 'bom')}>{m.quantidade > 0 ? '+' : '−'}{qtd(Math.abs(m.quantidade), m.unidade)}</td>
              <td>{m.origem}</td><td>{m.usuario ?? '—'}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
