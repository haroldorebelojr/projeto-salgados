import { useEffect, useState } from 'react';
import { api, contem, DEMO, Erro, IconeMic, type Perfil, type Usuario, useFala } from './ui';
import icone from './icone.svg';
import { Hoje } from './telas/Hoje';
import { PossoProduzir } from './telas/PossoProduzir';
import { CalcularPedido } from './telas/CalcularPedido';
import { Estoque } from './telas/Estoque';
import { Compras } from './telas/Compras';
import { Cadastros } from './telas/Cadastros';
import { Clientes } from './telas/Clientes';
import { Mapa } from './telas/Mapa';
import { Pedidos } from './telas/Pedidos';
import { Config } from './telas/Config';
import { Producao } from './telas/Producao';
import { FilaEntrega } from './telas/FilaEntrega';
import { Freezer } from './telas/Freezer';
import { CerebroIA } from './telas/CerebroIA';

type Tela = 'hoje' | 'posso' | 'pedido' | 'estoque' | 'compras' | 'cadastros' | 'clientes' | 'pedidos' | 'mapa' | 'config' | 'producao' | 'freezer' | 'cerebro' | 'fila';

// Catálogo de todas as telas.
const MENU: { id: Tela; rotulo: string; icone: string; perfis: Perfil[] }[] = [
  { id: 'hoje',      rotulo: 'Hoje',            icone: '☀',  perfis: ['gestor', 'producao', 'expedicao'] },
  { id: 'fila',      rotulo: 'Fila de entrega', icone: '🚀', perfis: ['gestor', 'expedicao'] },
  { id: 'pedidos',   rotulo: 'Pedidos',          icone: '📋', perfis: ['gestor', 'expedicao', 'producao'] },
  { id: 'mapa',      rotulo: 'Mapa de rota',     icone: '🗺', perfis: ['gestor', 'expedicao'] },
  { id: 'producao',  rotulo: 'Produção',          icone: '🍳', perfis: ['gestor', 'producao'] },
  { id: 'freezer',   rotulo: 'Freezer',           icone: '❄',  perfis: ['gestor', 'producao', 'expedicao'] },
  { id: 'posso',     rotulo: 'Posso produzir',   icone: '✓',  perfis: ['gestor', 'producao'] },
  { id: 'estoque',   rotulo: 'Estoque',           icone: '▦',  perfis: ['gestor', 'producao', 'expedicao'] },
  { id: 'compras',   rotulo: 'Compras',           icone: '🛒', perfis: ['gestor', 'producao'] },
  { id: 'clientes',  rotulo: 'Clientes',          icone: '👥', perfis: ['gestor'] },
  { id: 'pedido',    rotulo: 'Calcular pedido',   icone: '∑',  perfis: ['gestor'] },
  { id: 'cerebro',   rotulo: 'Gerente IA',        icone: '🧠', perfis: ['gestor'] },
  { id: 'cadastros', rotulo: 'Receitas e fichas', icone: '☰',  perfis: ['gestor', 'producao'] },
  { id: 'config',    rotulo: 'Configurações',     icone: '⚙',  perfis: ['gestor'] },
];

// Grupos por perfil — organiza o menu lateral com seções.
const GRUPOS: Record<Perfil, { rotulo: string; itens: Tela[] }[]> = {
  gestor: [
    { rotulo: 'Dia a dia', itens: ['hoje', 'fila', 'pedidos', 'mapa'] },
    { rotulo: 'Cozinha',   itens: ['producao', 'freezer', 'posso', 'estoque', 'compras'] },
    { rotulo: 'Vendas',    itens: ['clientes', 'pedido'] },
    { rotulo: 'Gestão',    itens: ['cerebro', 'cadastros', 'config'] },
  ],
  producao: [
    { rotulo: 'Operação',  itens: ['hoje', 'producao', 'freezer'] },
    { rotulo: 'Suporte',   itens: ['posso', 'estoque', 'compras', 'cadastros', 'pedidos'] },
  ],
  expedicao: [
    { rotulo: 'Operação',  itens: ['hoje', 'fila', 'pedidos', 'mapa'] },
    { rotulo: 'Suporte',   itens: ['freezer', 'estoque'] },
  ],
};
// Palavras que levam a cada tela no comando de voz ("estoque", "ir para compras"...).
const VOZ: [RegExp, Tela][] = [
  [/\b(hoje|in[ií]cio)\b/, 'hoje'], [/\b(posso produzir|produzir|produ[cç][aã]o)\b/, 'posso'], [/\bcalcular pedido/, 'pedido'],
  [/\b(estoque|contagem)\b/, 'estoque'], [/\bcompra/, 'compras'], [/\b(receita|ficha|insumo|produto|salgado)/, 'cadastros'],
  [/\bcliente/, 'clientes'], [/\bpedido/, 'pedidos'], [/\b(mapa|rota|entrega)/, 'mapa'],
  [/\b(fila|entrega|preparo|separar|fritar)/, 'fila'],
  [/\b(produ[cç][aã]o|lote|batelada)/, 'producao'], [/\bfreezer/, 'freezer'], [/\b(ia|gerente|cerebro)/, 'cerebro'],
  [/\bconfigura/, 'config'],
];

const guardado = (chave: string) => { try { return localStorage.getItem(chave); } catch { return null; } };
const guardar = (chave: string, v: string) => { try { localStorage.setItem(chave, v); } catch { /* sem armazenamento: vale só nesta sessão */ } };

const NOME_PERFIL: Record<Perfil, string> = { gestor: 'Gestor', producao: 'Produção', expedicao: 'Expedição' };

export function App() {
  const [usuario, setUsuario] = useState<Usuario | null | undefined>(undefined);
  const [tela, setTela] = useState<Tela>('hoje');
  // Modo cozinha: tudo maior e mais espaçado, para tocar com a mão suja, de luva ou com o nó do dedo. A tela não apaga.
  const [cozinha, setCozinha] = useState<boolean | null>(() => { const g = guardado('modo-cozinha'); return g == null ? null : g === '1'; });
  const [ouvido, setOuvido] = useState('');
  const perfilAtual = usuario?.perfil;
  const cozinhaLigada = cozinha ?? (perfilAtual === 'producao' || perfilAtual === 'expedicao');

  useEffect(() => {
    document.documentElement.classList.toggle('cozinha', cozinhaLigada);
    if (!cozinhaLigada || !('wakeLock' in navigator)) return;
    let trava: any = null;
    const pedir = () => (navigator as any).wakeLock.request('screen').then((t: any) => { trava = t; }).catch(() => {});
    const voltar = () => document.visibilityState === 'visible' && pedir();
    pedir(); document.addEventListener('visibilitychange', voltar);
    return () => { document.removeEventListener('visibilitychange', voltar); trava?.release?.().catch(() => {}); };
  }, [cozinhaLigada]);

  // Comando de voz: nome da tela leva até ela; "pesquisar farinha" ou "contar farinha" já preenche a pesquisa.
  const fala = useFala((texto, final) => {
    setOuvido(texto);
    if (!final) return;
    const t = texto.toLowerCase();
    const pesquisa = t.match(/^(pesquisar?|procurar?|buscar?|achar|contar|conta)\s+(.+)$/);
    const destino = VOZ.find(([re, id]) => re.test(pesquisa ? '' : t) && MENU.some((m) => m.id === id && perfilAtual && m.perfis.includes(perfilAtual)))?.[1];
    if (pesquisa?.[1].startsWith('conta')) setTela('estoque');
    if (destino) setTela(destino);
    const termo = pesquisa ? pesquisa[2] : destino ? '' : texto;
    setTimeout(() => window.dispatchEvent(new CustomEvent('pesquisa-voz', { detail: termo })), 350);
    setTimeout(() => setOuvido(''), 4000);
  });

  useEffect(() => {
    api<Usuario>('/auth/eu').then(setUsuario).catch(() => setUsuario(null));
    const expirou = () => setUsuario(null);
    window.addEventListener('sessao-expirada', expirou);
    return () => window.removeEventListener('sessao-expirada', expirou);
  }, []);


  if (usuario === undefined) return null;
  if (!usuario) return <Login onEntrar={(u) => { setUsuario(u); setTela('hoje'); }} />;

  const menu = MENU.filter((m) => m.perfis.includes(usuario.perfil));
  const atual = menu.find((m) => m.id === tela) ?? menu[0];
  const sair = () => api('/auth/sair', {}).finally(() => setUsuario(null));
  const grupos = GRUPOS[usuario.perfil];
  const [grupoAberto, setGrupoAberto] = useState<number>(() => {
    const idx = grupos.findIndex((g) => g.itens.includes(tela));
    return idx >= 0 ? idx : 0;
  });
  useEffect(() => {
    const idx = grupos.findIndex((g) => g.itens.includes(tela));
    if (idx >= 0) setGrupoAberto(idx);
  }, [tela]);
  const itensGrupoAtivo = (grupos[grupoAberto]?.itens ?? [])
    .map((id) => menu.find((m) => m.id === id)).filter(Boolean) as typeof menu;

  return (
    <div className="app">
      <nav className="menu" aria-label="Menu principal">
        <div className="menu-topo">
          <div className="marca"><img src={icone} alt="" width="24" height="24" /><span>Grão Pará</span></div>
          <div className="menu-grupos">
            {grupos.map((grupo, i) => (
              <button key={grupo.rotulo}
                className={'menu-grupo-btn' + (i === grupoAberto ? ' ativo' : '')}
                onClick={() => setGrupoAberto(i)}>
                {grupo.rotulo}
              </button>
            ))}
          </div>
          <div className="quem">
            <strong>{usuario.nome.split(' ')[0]}</strong>
            <button className="fantasma" onClick={() => { setCozinha(!cozinhaLigada); guardar('modo-cozinha', cozinhaLigada ? '0' : '1'); }} aria-pressed={cozinhaLigada}>
              {cozinhaLigada ? '🍳 On' : '🍳'}</button>
            <button className="fantasma" onClick={sair}>Sair</button>
          </div>
        </div>
        <div className="menu-itens-linha">
          {itensGrupoAtivo.map((m) => (
            <button key={m.id} className={atual.id === m.id ? 'ativo' : ''} onClick={() => setTela(m.id)}>
              <span className="icone" aria-hidden="true">{m.icone}</span><span>{m.rotulo}</span>
            </button>
          ))}
        </div>
      </nav>
      <main>
        {DEMO && <p className="aviso demo">Demonstração para análise das telas. Os dados são de exemplo e nada do que você alterar é gravado.</p>}
        <header className="topo">
          <h1>{atual.rotulo}</h1>
          <span className="so-celular">
            <button className="fantasma" onClick={() => { setCozinha(!cozinhaLigada); guardar('modo-cozinha', cozinhaLigada ? '0' : '1'); }} aria-pressed={cozinhaLigada}>
              Modo cozinha {cozinhaLigada ? '✓' : ''}</button>
            <button className="fantasma" onClick={sair}>{usuario.nome.split(' ')[0]} · Sair</button>
          </span>
        </header>
        {atual.id === 'hoje' && <Hoje usuario={usuario} irPara={(t) => setTela(t as Tela)} />}
        {atual.id === 'posso' && <PossoProduzir />}
        {atual.id === 'pedido' && <CalcularPedido irPara={(t) => setTela(t as Tela)} />}
        {atual.id === 'estoque' && <Estoque gestor={usuario.perfil === 'gestor'} />}
        {atual.id === 'compras' && <Compras gestor={usuario.perfil === 'gestor'} />}
        {atual.id === 'cadastros' && <Cadastros gestor={usuario.perfil === 'gestor'} />}
        {atual.id === 'clientes' && <Clientes />}
        {atual.id === 'pedidos' && <Pedidos gestor={usuario.perfil === 'gestor'} />}
        {atual.id === 'mapa' && <Mapa />}
        {atual.id === 'fila' && <FilaEntrega gestor={usuario.perfil === 'gestor'} />}
        {atual.id === 'producao' && <Producao gestor={usuario.perfil === 'gestor'} />}
        {atual.id === 'freezer' && <Freezer perfil={usuario.perfil} />}
        {atual.id === 'cerebro' && <CerebroIA />}
        {atual.id === 'config' && <Config />}
      </main>
      {fala.suportado && (
        <div className="voz">
          {(fala.ouvindo || ouvido || fala.aviso) && <p role="status">{fala.aviso || (ouvido ? `"${ouvido}"` : 'Ouvindo… diga a tela ou "pesquisar farinha"')}</p>}
          <button className={'voz-botao' + (fala.ouvindo ? ' ouvindo' : '')} onClick={fala.alternar} aria-pressed={fala.ouvindo}
            aria-label={fala.ouvindo ? 'Parar de ouvir' : 'Falar um comando'}><IconeMic /><span>{fala.ouvindo ? 'Ouvindo' : 'Falar'}</span></button>
        </div>
      )}
    </div>
  );
}

function Login({ onEntrar }: { onEntrar: (u: Usuario) => void }) {
  const [modo, setModo] = useState<'pin' | 'gestor'>('pin');
  const [equipe, setEquipe] = useState<Usuario[]>([]);
  const [quem, setQuem] = useState<Usuario | null>(null);
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    api<Usuario[]>('/auth/equipe').then((e) => { setEquipe(e); if (!e.length) setModo('gestor'); }).catch(() => setModo('gestor'));
  }, []);

  async function entrarPin(p: string) {
    try { onEntrar(await api<Usuario>('/auth/pin', { usuario_id: quem!.id, pin: p })); }
    catch (e: any) { setErro(e.message); setPin(''); }
  }
  function tecla(t: string) {
    setErro('');
    if (t === '←') return setPin(pin.slice(0, -1));
    const novo = (pin + t).slice(0, 6);
    setPin(novo);
  }
  async function entrarGestor(e: React.FormEvent) {
    e.preventDefault();
    try { onEntrar(await api<Usuario>('/auth/login', { email, senha })); }
    catch (err: any) { setErro(err.message); }
  }

  return (
    <div className="login">
      <div className="cartao">
        <img src={icone} alt="" width="56" height="56" />
        <h1>Fábrica de Salgados</h1>
        {DEMO && <p className="aviso demo">Demonstração: escolha um perfil e digite qualquer PIN de 4 números. No acesso do gestor, qualquer e-mail e senha entram.</p>}
        {modo === 'pin' && !quem && (
          <>
            <p>Quem está entrando?</p>
            <div className="equipe">
              {equipe.map((u) => (
                <button key={u.id} onClick={() => { setQuem(u); setPin(''); setErro(''); }}>
                  <strong>{u.nome}</strong><small>{NOME_PERFIL[u.perfil]}</small>
                </button>
              ))}
            </div>
            <button className="fantasma" onClick={() => { setModo('gestor'); setErro(''); }}>Entrar com e-mail e senha</button>
          </>
        )}
        {modo === 'pin' && quem && (
          <>
            <p>{quem.nome}, digite seu PIN</p>
            <div className="pin" aria-label={`${pin.length} dígitos digitados`}>{'●'.repeat(pin.length) || ' '}</div>
            <div className="teclado">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '←', '0'].map((t) => <button key={t} onClick={() => tecla(t)}>{t}</button>)}
              <button className="primario" disabled={pin.length < 4} onClick={() => entrarPin(pin)}>OK</button>
            </div>
            <Erro msg={erro} />
            <button className="fantasma" onClick={() => { setQuem(null); setErro(''); }}>Trocar pessoa</button>
          </>
        )}
        {modo === 'gestor' && (
          <form onSubmit={entrarGestor} className="grade">
            <label className="campo"><span>E-mail</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required /></label>
            <label className="campo"><span>Senha</span>
              <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" required /></label>
            <Erro msg={erro} />
            <button className="primario" type="submit">Entrar</button>
            {equipe.length > 0 && <button type="button" className="fantasma" onClick={() => { setModo('pin'); setErro(''); }}>Entrar com PIN</button>}
          </form>
        )}
      </div>
    </div>
  );
}
