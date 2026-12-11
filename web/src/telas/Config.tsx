import { useState } from 'react';
import { Abas, api, brl, Cadastro, Erro, num, Selo, useDados } from '../ui';

const PERFIS: [string, string][] = [['gestor', 'Gestor'], ['producao', 'Produção'], ['expedicao', 'Expedição']];

export function Config() {
  const [aba, setAba] = useState('usuarios');
  return (
    <section className="pilha">
      <Abas abas={[['usuarios', 'Usuários'], ['custos', 'Custos do mês'], ['parametros', 'Parâmetros']]} atual={aba} onMudar={setAba} />
      {aba === 'usuarios' && (
        <>
          <p className="explica">Funcionários entram por PIN no tablet da cozinha. O gestor entra por e-mail e senha.</p>
          <Cadastro rota="usuarios" nomeItem="Usuário" podeEditar padrao={{ perfil: 'producao' }}
            busca={{ dica: 'Pesquisar pessoa', texto: (l) => `${l.nome} ${l.perfil} ${l.email ?? ''}` }}
            campos={[
              { chave: 'nome', rotulo: 'Nome', obrigatorio: true },
              { chave: 'perfil', rotulo: 'Perfil', tipo: 'select', obrigatorio: true, opcoes: PERFIS },
              { chave: 'pin', rotulo: 'PIN (4 a 6 números)', tipo: 'senha', ajuda: 'Só para Produção e Expedição. Deixe em branco para manter o atual' },
              { chave: 'email', rotulo: 'E-mail (só para quem entra com senha)' },
              { chave: 'senha', rotulo: 'Senha (mínimo de 8 caracteres)', tipo: 'senha', ajuda: 'Deixe em branco para manter a atual' },
            ]}
            colunas={[
              { rotulo: 'Nome', valor: (l) => l.nome },
              { rotulo: 'Perfil', valor: (l) => PERFIS.find((p) => p[0] === l.perfil)?.[1] },
              { rotulo: 'Entra por', valor: (l) => <>{l.tem_pin && <Selo cor="cinza">PIN</Selo>} {l.tem_senha && <Selo cor="cinza">e-mail e senha</Selo>}</> },
            ]} />
        </>
      )}
      {aba === 'custos' && <CustosDoMes />}
      {aba === 'parametros' && <Parametros />}
    </section>
  );
}

const TIPOS_CUSTO: [string, string][] = [['fixo', 'Custo fixo'], ['mao_de_obra', 'Mão de obra']];

/** Energia, internet, aluguel, salários: tudo o que se paga por mês e não está na ficha técnica. */
function CustosDoMes() {
  const { dados } = useDados<any[]>('/custos-mensais');
  const { dados: par } = useDados<any[]>('/parametros');
  const total = (dados ?? []).filter((c) => c.ativo).reduce((s, c) => s + Number(c.valor), 0);
  const kg = Number(par?.find((p) => p.chave === 'producao_prevista_kg_mes')?.valor) || 0;
  return (
    <>
      <p className="explica">Lance aqui o que a fábrica paga por mês, mesmo sem produzir. A soma é dividida pelo peso produzido no mês e entra no preço mínimo de cada salgado. Toque em um custo para mudar o valor.</p>
      <div className="numeros">
        <div><small>Total do mês</small><strong>{brl(total)}</strong></div>
        <div><small>Produção prevista</small><strong>{kg > 0 ? `${num(kg)} kg` : 'não informada'}</strong></div>
        <div><small>Custo por kg de salgado</small><strong>{kg > 0 ? brl(total / kg) : '—'}</strong></div>
      </div>
      {!(kg > 0) && <p className="aviso demo">Informe a produção prevista do mês, em kg, na aba Parâmetros. Sem ela, estes custos não entram no preço mínimo.</p>}
      <Cadastro rota="custos-mensais" nomeItem="Custo" podeEditar padrao={{ tipo: 'fixo', valor: 0 }}
        busca={{ dica: 'Pesquisar custo', texto: (l) => l.nome }}
        campos={[
          { chave: 'nome', rotulo: 'Nome do custo', obrigatorio: true },
          { chave: 'tipo', rotulo: 'Tipo', tipo: 'select', obrigatorio: true, opcoes: TIPOS_CUSTO },
          { chave: 'valor', rotulo: 'Valor por mês (R$)', tipo: 'numero', obrigatorio: true },
        ]}
        cartao={(l) => ({ titulo: l.nome, sub: TIPOS_CUSTO.find((t) => t[0] === l.tipo)?.[1],
          extra: <span className="obj-numero">{brl(Number(l.valor))} <small>por mês</small></span> })} />
    </>
  );
}

function Parametros() {
  const { dados, erro, recarregar } = useDados<any[]>('/parametros');
  const [valores, setValores] = useState<Record<string, string>>({});
  const [falha, setFalha] = useState('');
  const [ok, setOk] = useState('');

  async function salvar(chave: string) {
    try {
      await api(`/parametros/${chave}`, { valor: valores[chave] }, 'PUT');
      setOk(chave); setFalha(''); recarregar();
    } catch (e: any) { setFalha(e.message); }
  }

  return (
    <>
      <p className="explica">Taxas e margem entram no preço mínimo de cada produto. Percentuais sem o símbolo: 12 = 12%.</p>
      <Erro msg={erro || falha} />
      <div className="rolagem"><table>
        <thead><tr><th>Parâmetro</th><th className="dir">Valor</th><th /></tr></thead>
        <tbody>{dados?.map((p) => {
          const v = valores[p.chave] ?? p.valor;
          return (
            <tr key={p.chave}>
              <td>{p.descricao}<br /><small>{p.chave}</small></td>
              <td className="dir"><input className="curto" value={v} aria-label={p.descricao} inputMode="decimal"
                onChange={(e) => { setValores({ ...valores, [p.chave]: e.target.value }); setOk(''); }} /></td>
              <td>{v !== p.valor ? <button className="primario" onClick={() => salvar(p.chave)}>Salvar</button> : ok === p.chave && <Selo cor="verde">salvo</Selo>}</td>
            </tr>
          );
        })}</tbody>
      </table></div>
    </>
  );
}
