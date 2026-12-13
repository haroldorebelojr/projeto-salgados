import { useState } from 'react';
import { api, Busca, contem, Erro, mascaraTelefone, Modal, Objeto, useDados, Vazio } from '../ui';

export function Clientes() {
  const { dados, erro, recarregar } = useDados<any[]>('/clientes');
  const [edit, setEdit] = useState<any>(null);
  const [filtro, setFiltro] = useState('');
  const [inativos, setInativos] = useState(false);
  const linhas = (dados ?? []).filter((c) =>
    (inativos || c.ativo !== false) &&
    (!filtro.trim() || contem(`${c.nome} ${c.whatsapp} ${c.endereco} ${c.origem}`, filtro)));

  return (
    <>
      <div className="barra">
        <button className="primario" onClick={() => setEdit({})}>+ Cliente</button>
        <Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar cliente" />
        <label className="caixa"><input type="checkbox" checked={inativos} onChange={(e) => setInativos(e.target.checked)} /> Mostrar inativos</label>
      </div>
      <Erro msg={erro} />
      {dados && !linhas.length && <Vazio>{filtro.trim() ? `Nada encontrado para "${filtro.trim()}".` : 'Nenhum cliente cadastrado ainda.'}</Vazio>}
      <div className="grade-obj">
        {linhas.map((c) => (
          <Objeto key={c.id} titulo={c.nome} inativo={c.ativo === false} cor={c.restricao ? 'vermelho' : undefined} onClick={() => setEdit({ ...c })}>
            {c.restricao && <small style={{ color: 'var(--vermelho)' }}>⚠ {c.restricao}</small>}
            <small>{c.whatsapp || 'sem WhatsApp'}</small>
            <small>{c.endereco || 'sem endereço'}</small>
            {c.origem && <small>Origem: {c.origem}</small>}
          </Objeto>
        ))}
      </div>
      {edit && <FormCliente cliente={edit} onFechar={() => setEdit(null)} onSalvar={() => { setEdit(null); recarregar(); }} />}
    </>
  );
}

export function FormCliente({ cliente, onFechar, onSalvar }: { cliente: any; onFechar: () => void; onSalvar: (criado?: any) => void }) {
  const novo = !cliente.id;
  // Se o cliente tem endereco antigo mas ainda não tem logradouro separado, usa o endereco como logradouro.
  const clienteBase = { nome: '', whatsapp: '', cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade_uf: '', email: '', cpf_cnpj: '', origem: '', ativo: true, restricao: '' };
  const clienteInicial = { ...clienteBase, ...cliente };
  if (!clienteInicial.logradouro && clienteInicial.endereco) clienteInicial.logradouro = clienteInicial.endereco;
  const [c, setC] = useState(clienteInicial);
  const [erro, setErro] = useState('');
  const [buscandoCep, setBuscandoCep] = useState(false);
  const mudar = (campo: string, valor: string) => setC((x: any) => ({ ...x, [campo]: valor }));

  // Monta o endereço completo a partir dos campos separados
  function montarEndereco(campos: typeof c) {
    return [campos.logradouro, campos.numero, campos.complemento, campos.bairro, campos.cidade_uf]
      .map((s) => String(s ?? '').trim()).filter(Boolean).join(', ');
  }

  async function buscarCep(cep: string) {
    const digits = cep.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setBuscandoCep(true);
    try {
      const r = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const d = await r.json();
      if (d.erro) { setErro('CEP não encontrado.'); return; }
      setC((x: any) => ({
        ...x,
        cep: digits.replace(/(\d{5})(\d{3})/, '$1-$2'),
        logradouro: d.logradouro ?? x.logradouro,
        bairro: d.bairro ?? x.bairro,
        cidade_uf: d.localidade ? `${d.localidade}${d.uf ? `/${d.uf}` : ''}` : x.cidade_uf,
      }));
      setErro('');
    } catch { setErro('Não consegui buscar o CEP agora. Digite o endereço manualmente.'); }
    finally { setBuscandoCep(false); }
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!c.nome.trim()) return setErro('Informe o nome do cliente.');
    try {
      const endereco = montarEndereco(c) || (c.endereco ?? '');
      const corpo: any = { nome: c.nome.trim(), whatsapp: c.whatsapp, endereco, email: c.email, cpf_cnpj: c.cpf_cnpj, origem: c.origem };
      if (!novo) { corpo.ativo = c.ativo; corpo.restricao = c.restricao; }
      const resultado = await api<any>(novo ? '/clientes' : `/clientes/${cliente.id}`, corpo, novo ? 'POST' : 'PUT');
      onSalvar(resultado);
    } catch (err: any) { setErro(err.message); }
  }

  return (
    <Modal titulo={novo ? 'Novo cliente' : 'Alterar cliente'} onFechar={onFechar}>
      <form onSubmit={salvar} className="grade">
        <label className="campo"><span>Nome completo *</span>
          <input value={c.nome} onChange={(e) => mudar('nome', e.target.value)} required autoFocus /></label>

        <label className="campo"><span>WhatsApp</span>
          <input type="tel" inputMode="numeric" placeholder="(99) 99999-9999" value={c.whatsapp}
            onChange={(e) => mudar('whatsapp', mascaraTelefone(e.target.value))} /></label>

        <label className="campo"><span>CEP</span>
          <div style={{ display: 'flex', gap: '.5rem' }}>
            <input value={c.cep} placeholder="00000-000" inputMode="numeric"
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, '').slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2');
                mudar('cep', v);
                if (v.replace(/\D/g, '').length === 8) buscarCep(v);
              }} style={{ flex: 1 }} />
            {buscandoCep && <span style={{ alignSelf: 'center', color: 'var(--suave)' }}>Buscando…</span>}
          </div>
          <small>Digite o CEP para preencher automaticamente</small>
        </label>

        <label className="campo"><span>Rua / Logradouro</span>
          <input value={c.logradouro} placeholder="Ex: Rua das Flores"
            onChange={(e) => mudar('logradouro', e.target.value)} /></label>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '.75rem' }}>
          <label className="campo"><span>Número</span>
            <input value={c.numero} placeholder="Ex: 123"
              onChange={(e) => mudar('numero', e.target.value)} /></label>
          <label className="campo"><span>Complemento (opcional)</span>
            <input value={c.complemento} placeholder="Ex: Ap. 2, Bloco B"
              onChange={(e) => mudar('complemento', e.target.value)} /></label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '.75rem' }}>
          <label className="campo"><span>Bairro</span>
            <input value={c.bairro} placeholder="Ex: Marco"
              onChange={(e) => mudar('bairro', e.target.value)} /></label>
          <label className="campo"><span>Cidade / Estado</span>
            <input value={c.cidade_uf} placeholder="Ex: Belém/PA"
              onChange={(e) => mudar('cidade_uf', e.target.value)} /></label>
        </div>

        <label className="campo"><span>E-mail (opcional)</span>
          <input type="email" value={c.email} onChange={(e) => mudar('email', e.target.value)} /></label>

        <label className="campo"><span>CPF / CNPJ (opcional, para nota fiscal)</span>
          <input value={c.cpf_cnpj} onChange={(e) => mudar('cpf_cnpj', e.target.value)} /></label>

        <div className="campo"><span>De onde veio (opcional)</span>
          <div className="opcoes" role="group" aria-label="Origem do cliente">
            {['Indicação', 'Instagram', 'Facebook', 'iFood', 'WhatsApp', 'Feira / evento', 'Outros'].map((op) => (
              <button key={op} type="button" className={'opcao' + (c.origem === op ? ' sim' : '')}
                onClick={() => mudar('origem', c.origem === op ? '' : op)}>
                {op}
              </button>
            ))}
          </div>
        </div>

        {!novo && (
          <label className="campo"><span>Restrição / observação de alerta <span style={{ color: 'var(--vermelho)' }}>⚠</span></span>
            <textarea rows={2} placeholder="Ex: mau pagador, alérgico não declarado…"
              value={c.restricao} onChange={(e) => mudar('restricao', e.target.value)} />
            <small>Se preenchida, o cartão do cliente ficará vermelho como aviso.</small>
          </label>
        )}

        <Erro msg={erro} />
        <footer>
          {!novo && (
            <button type="button" className="fantasma" onClick={() => setC((x: any) => ({ ...x, ativo: !x.ativo }))}
              style={{ color: c.ativo ? 'var(--vermelho)' : undefined }}>
              {c.ativo ? 'Desativar cliente' : 'Reativar cliente'}
            </button>
          )}
          <button type="submit" className="primario">Salvar</button>
        </footer>
      </form>
    </Modal>
  );
}
