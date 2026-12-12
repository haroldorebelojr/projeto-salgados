import { Cadastro, type CampoDef } from '../ui';

const CAMPOS: CampoDef[] = [
  { chave: 'nome', rotulo: 'Nome completo', obrigatorio: true },
  { chave: 'whatsapp', rotulo: 'WhatsApp (com DDD)', ajuda: 'Ex.: 91 99999-9999' },
  { chave: 'endereco', rotulo: 'Endereço de entrega', ajuda: 'Rua, número, bairro' },
  { chave: 'email', rotulo: 'E-mail (opcional)' },
  { chave: 'cpf_cnpj', rotulo: 'CPF / CNPJ (opcional, para nota fiscal)' },
  { chave: 'origem', rotulo: 'De onde veio', ajuda: 'Ex.: indicação, Instagram, iFood' },
];

export function Clientes() {
  return (
    <Cadastro
      rota="clientes"
      nomeItem="Cliente"
      podeEditar
      campos={CAMPOS}
      busca={{ dica: 'Pesquisar cliente', texto: (l) => `${l.nome} ${l.whatsapp} ${l.endereco} ${l.origem}` }}
      colunas={[
        { rotulo: 'Nome', valor: (l) => l.nome },
        { rotulo: 'WhatsApp', valor: (l) => l.whatsapp || '—' },
        { rotulo: 'Endereço', valor: (l) => l.endereco || '—' },
        { rotulo: 'Origem', valor: (l) => l.origem || '—' },
      ]}
    />
  );
}
