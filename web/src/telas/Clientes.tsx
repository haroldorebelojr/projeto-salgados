import { useState } from 'react';
import { api, Busca, contem, Erro, mascaraTelefone, Modal, Objeto, useDados, Vazio } from '../ui';

export function Clientes() {
  const { dados, erro, recarregar } = useDados<any[]>('/clientes');
  const [edit, setEdit] = useState<any>(null);
  const [filtro, setFiltro] = useState('');
  const linhas = (dados ?? []).filter((c) =>
    !filtro.trim() || contem(`${c.nome} ${c.whatsapp} ${c.endereco} ${c.origem}`, filtro));

  return (
    <>
      <div className="barra">
        <button className="primario" onClick={() => setEdit({})}>+ Cliente</button>
        <Busca valor={filtro} onMudar={setFiltro} dica="Pesquisar cliente" />
      </div>
      <Erro msg={erro} />
      {dados && !linhas.length && <Vazio>{filtro.trim() ? `Nada encontrado para "${filtro.trim()}".` : 'Nenhum cliente cadastrado ainda.'}</Vazio>}
      <div className="grade-obj">
        {linhas.map((c) => (
          <Objeto key={c.id} titulo={c.nome} onClick={() => setEdit({ ...c })}>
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

function FormCliente({ cliente, onFechar, onSalvar }: { cliente: any; onFechar: () => void; onSalvar: () => void }) {
  const novo = !cliente.id;
  const [c, setC] = useState({ nome: '', whatsapp: '', cep: '', endereco: '', email: '', cpf_cnpj: '', origem: '', ...cliente });
  const [erro, setErro] = useState('');
  const [buscandoCep, setBuscandoCep] = useState(false);
  const mudar = (campo: string, valor: string) => setC((x: any) => ({ ...x, [campo]: valor }));

  async function buscarCep(cep: string) {
    const digits = cep.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setBuscandoCep(true);
    try {
      const r = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const d = await r.json();
      if (d.erro) { setErro('CEP não encontrado.'); return; }
      const endereco = [d.logradouro, d.bairro, d.localidade + (d.uf ? `/${d.uf}` : '')].filter(Boolean).join(', ');
      setC((x: any) => ({ ...x, cep: digits.replace(/(\d{5})(\d{3})/, '$1-$2'), endereco }));
      setErro('');
    } catch { setErro('Não consegui buscar o CEP agora. Digite o endereço manualmente.'); }
    finally { setBuscandoCep(false); }
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!c.nome.trim()) return setErro('Informe o nome do cliente.');
    try {
      const corpo = { nome: c.nome.trim(), whatsapp: c.whatsapp, endereco: c.endereco, email: c.email, cpf_cnpj: c.cpf_cnpj, origem: c.origem };
      await api(novo ? '/clientes' : `/clientes/${cliente.id}`, corpo, novo ? 'POST' : 'PUT');
      onSalvar();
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
          <small>Digite o CEP para preencher o endereço automaticamente</small>
        </label>

        <label className="campo"><span>Endereço de entrega</span>
          <input value={c.endereco} placeholder="Rua, número, bairro, cidade"
            onChange={(e) => mudar('endereco', e.target.value)} /></label>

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

        <Erro msg={erro} />
        <footer><button type="submit" className="primario">Salvar</button></footer>
      </form>
    </Modal>
  );
}
