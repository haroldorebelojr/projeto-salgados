import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

export type Perfil = 'gestor' | 'producao' | 'expedicao';
export interface Usuario { id: number; nome: string; perfil: Perfil }

/** Versão de demonstração (telas navegáveis sem servidor). Ligada só no build `npm run demo`. */
export const DEMO = import.meta.env.VITE_DEMO === '1';

export async function api<T = any>(caminho: string, corpo?: unknown, metodo?: string): Promise<T> {
  if (DEMO) return (await import('./demo')).apiDemo(caminho, corpo, metodo) as Promise<T>;
  const r = await fetch('/api' + caminho, {
    method: metodo ?? (corpo !== undefined ? 'POST' : 'GET'),
    headers: corpo !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    credentials: 'same-origin',
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && !caminho.startsWith('/auth/')) window.dispatchEvent(new Event('sessao-expirada'));
    throw new Error(d.erro ?? 'Falha na comunicação com o servidor.');
  }
  return d as T;
}

/** Busca dados de uma rota e permite recarregar depois de salvar. */
export function useDados<T = any>(caminho: string | null) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState('');
  const recarregar = useCallback(() => {
    if (!caminho) return;
    api<T>(caminho).then((d) => { setDados(d); setErro(''); }).catch((e) => setErro(e.message));
  }, [caminho]);
  useEffect(recarregar, [recarregar]);
  return { dados, erro, recarregar };
}

const nf = (casas: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: casas });
export const brl = (v: number | null | undefined) =>
  v == null ? '—' : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);
export const num = (v: number, casas = 0) => nf(casas).format(v);

/** 2500 g → "2,5 kg"; 425 ml → "425 ml"; 5 un → "5 un". */
export function qtd(v: number, unidade: string) {
  if (unidade === 'g') return Math.abs(v) >= 1000 ? `${nf(2).format(v / 1000)} kg` : `${nf(1).format(v)} g`;
  if (unidade === 'ml') return Math.abs(v) >= 1000 ? `${nf(2).format(v / 1000)} L` : `${nf(1).format(v)} ml`;
  return `${nf(2).format(v)} un`;
}

const GRANDE: Record<string, string> = { g: 'kg', ml: 'L' };
const fator = (u: string) => (u === 'kg' || u === 'L' ? 1000 : 1);

/** Mostra a quantidade na unidade em que foi digitada (exib); sem ela, escolhe sozinho. */
export function qtdEm(v: number, unidade: string, exib?: string | null) {
  if (!exib || unidade === 'un') return qtd(v, unidade);
  return `${nf(4).format(v / fator(exib))} ${exib}`;
}

/**
 * Campo de quantidade com a unidade ao lado: a pessoa digita em g ou kg (ml ou L) e o sistema
 * devolve sempre o valor na unidade de controle do insumo. Peso e volume não se convertem entre si.
 */
export function Quantidade(p: {
  base: number | string | null | undefined; unidade: string; exib?: string | null;
  onMudar: (base: number | '', exib: string) => void; rotulo?: string; required?: boolean; id?: string;
}) {
  const opcoes = GRANDE[p.unidade] ? [p.unidade, GRANDE[p.unidade]] : [p.unidade];
  const inicial = Number(p.base);
  const [u, setU] = useState(() => (p.exib && opcoes.includes(p.exib) ? p.exib
    : GRANDE[p.unidade] && inicial >= 1000 ? GRANDE[p.unidade] : p.unidade));
  const [texto, setTexto] = useState(() => (p.base === '' || p.base == null || Number.isNaN(inicial) ? '' : String(+(inicial / fator(u)).toFixed(6))));
  const avisar = (t: string, un: string) => p.onMudar(t === '' ? '' : +(Number(t) * fator(un)).toFixed(6), un);
  return (
    <span className="qtd-campo">
      <input id={p.id} type="number" min="0" step="any" inputMode="decimal" required={p.required} aria-label={p.rotulo}
        value={texto} onChange={(e) => { setTexto(e.target.value); avisar(e.target.value, u); }} />
      {opcoes.length > 1
        ? <select value={u} aria-label="Unidade" onChange={(e) => { setU(e.target.value); avisar(texto, e.target.value); }}>
          {opcoes.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        : <span className="un">{p.unidade}</span>}
    </span>
  );
}

export function Modal({ titulo, onFechar, children, largo }: { titulo: string; onFechar: () => void; children: ReactNode; largo?: boolean }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onFechar();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onFechar]);
  return (
    <div className="fundo-modal" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}>
      <div className={'modal' + (largo ? ' largo' : '')} role="dialog" aria-modal="true" aria-label={titulo}>
        <header><h2>{titulo}</h2><button className="fechar" onClick={onFechar}>Fechar ✕</button></header>
        {children}
      </div>
    </div>
  );
}

export const Erro = ({ msg }: { msg: string }) => (msg ? <p className="aviso erro" role="alert">{msg}</p> : null);
export const Vazio = ({ children }: { children: ReactNode }) => <p className="vazio">{children}</p>;
export const Selo = ({ cor, children }: { cor: 'verde' | 'amarelo' | 'vermelho' | 'cinza'; children: ReactNode }) =>
  <span className={`selo ${cor}`}>{children}</span>;

export function Abas({ abas, atual, onMudar }: { abas: [string, string][]; atual: string; onMudar: (a: string) => void }) {
  return (
    <div className="abas" role="tablist">
      {abas.map(([id, rotulo]) => (
        <button key={id} role="tab" aria-selected={atual === id} className={atual === id ? 'ativa' : ''} onClick={() => onMudar(id)}>{rotulo}</button>
      ))}
    </div>
  );
}

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Busca tolerante: ignora acentos e maiúsculas, e exige que todas as palavras digitadas apareçam. */
export function contem(texto: string, termo: string) {
  const alvo = semAcento(texto);
  return semAcento(termo).split(/\s+/).filter(Boolean).every((p) => alvo.includes(p));
}

/**
 * Caixa de pesquisa com microfone. A voz usa o reconhecimento de fala do navegador (Chrome no tablet Android,
 * Edge, Safari recente); onde ele não existe, o botão do microfone não aparece. Leitor de código de barras também digita aqui.
 */
/** Reconhecimento de fala do navegador (pt-BR). Onde não existe, `suportado` é falso e nada aparece. */
export function useFala(aoOuvir: (texto: string, final: boolean) => void) {
  const [ouvindo, setOuvindo] = useState(false);
  const [aviso, setAviso] = useState('');
  const rec = useRef<any>(null);
  const cb = useRef(aoOuvir); cb.current = aoOuvir;
  const Fala = typeof window !== 'undefined' ? ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition) : null;
  useEffect(() => () => rec.current?.abort?.(), []);

  function alternar() {
    if (ouvindo) { rec.current?.stop(); return; }
    try {
      const r = new Fala();
      r.lang = 'pt-BR'; r.interimResults = true; r.maxAlternatives = 1;
      r.onresult = (e: any) => {
        const texto = [...e.results].map((x: any) => x[0].transcript).join(' ').replace(/[.?!]+$/, '').trim();
        cb.current(texto, e.results[e.results.length - 1].isFinal);
      };
      r.onerror = (e: any) => setAviso(e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'O microfone não está liberado para este site. Libere nas permissões do navegador.'
        : e.error === 'no-speech' ? 'Não ouvi nada. Toque no microfone e fale de novo.' : 'Não consegui usar a voz agora.');
      r.onend = () => setOuvindo(false);
      rec.current = r; setAviso(''); setOuvindo(true); r.start();
    } catch { setOuvindo(false); setAviso('Não consegui usar a voz agora.'); }
  }
  return { suportado: !!Fala, ouvindo, aviso, alternar };
}

export const IconeMic = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 0 0-7 0v6A3.5 3.5 0 0 0 12 15Zm6-3.5a1 1 0 1 0-2 0 4 4 0 0 1-8 0 1 1 0 1 0-2 0 6 6 0 0 0 5 5.9V20H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-2v-2.6a6 6 0 0 0 5-5.9Z"/></svg>
);

/**
 * Caixa de pesquisa com microfone. Também recebe a pesquisa ditada no botão "Falar" da tela (evento pesquisa-voz)
 * e o que o leitor de código de barras digita.
 */
export function Busca({ valor, onMudar, dica }: { valor: string; onMudar: (v: string) => void; dica: string }) {
  const fala = useFala((t) => onMudar(t));
  const mudar = useRef(onMudar); mudar.current = onMudar;
  useEffect(() => {
    const ouvir = (e: Event) => mudar.current((e as CustomEvent).detail ?? '');
    window.addEventListener('pesquisa-voz', ouvir);
    return () => window.removeEventListener('pesquisa-voz', ouvir);
  }, []);
  return (
    <span className="busca-caixa">
      <span className="busca-linha">
        <input type="search" enterKeyHint="search" placeholder={fala.ouvindo ? 'Ouvindo… fale o que procura' : dica} aria-label={dica}
          value={valor} onChange={(e) => onMudar(e.target.value)} />
        {valor && <button type="button" className="fantasma" aria-label="Limpar pesquisa" onClick={() => onMudar('')}>✕</button>}
        {fala.suportado && <button type="button" className={'mic' + (fala.ouvindo ? ' ouvindo' : '')} aria-label={fala.ouvindo ? 'Parar de ouvir' : 'Pesquisar por voz'}
          aria-pressed={fala.ouvindo} onClick={fala.alternar}><IconeMic /></button>}
      </span>
      {fala.aviso && <small role="status">{fala.aviso}</small>}
    </span>
  );
}

/**
 * Objeto tocável: cada coisa do sistema (insumo, produto, item do estoque) é um cartão grande,
 * com foto ou inicial, que a pessoa toca na tela do tablet para abrir ou agir.
 */
export function Objeto(p: {
  titulo: string; sub?: ReactNode; foto?: string | null; cor?: 'verde' | 'amarelo' | 'vermelho'; inativo?: boolean;
  onClick?: () => void; children?: ReactNode;
}) {
  const dentro = (
    <>
      {p.foto ? <img className="obj-foto" src={p.foto} alt="" loading="lazy" /> : <span className="obj-foto vazia" aria-hidden="true">{p.titulo.trim()[0]}</span>}
      <span className="obj-corpo"><strong>{p.titulo}</strong>{p.sub && <small>{p.sub}</small>}{p.children}</span>
    </>
  );
  const classe = `obj ${p.cor ?? ''}${p.inativo ? ' inativo' : ''}`;
  return p.onClick ? <button type="button" className={classe} onClick={p.onClick}>{dentro}</button> : <div className={classe}>{dentro}</div>;
}

/** Número com botões grandes de − e +, para ajustar com o dedo sem abrir o teclado. */
export function Passo({ valor, onMudar, passo = 1, rotulo }: { valor: number | string; onMudar: (v: number) => void; passo?: number; rotulo?: string }) {
  const n = Number(valor) || 0;
  return (
    <span className="passo">
      <button type="button" aria-label={`Diminuir ${rotulo ?? ''}`} onClick={() => onMudar(Math.max(0, +(n - passo).toFixed(3)))}>−</button>
      <input type="number" min="0" step="any" inputMode="decimal" aria-label={rotulo} value={valor}
        onChange={(e) => onMudar(e.target.value === '' ? 0 : Number(e.target.value))} />
      <button type="button" aria-label={`Aumentar ${rotulo ?? ''}`} onClick={() => onMudar(+(n + passo).toFixed(3))}>+</button>
    </span>
  );
}

export interface CampoDef {
  chave: string; rotulo: string;
  tipo?: 'texto' | 'numero' | 'quantidade' | 'select' | 'sim-nao' | 'senha' | 'foto' | 'telefone';
  opcoes?: [string | number, string][];
  obrigatorio?: boolean; ajuda?: string;
  /** Campo que só aparece ao criar (ex.: quantidade inicial). */
  soNovo?: boolean;
}

/** Aplica máscara de telefone brasileiro: (XX) XXXXX-XXXX ou (XX) XXXX-XXXX. */
export function mascaraTelefone(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** Reduz a foto no próprio aparelho (lado maior de 640 px, JPEG) antes de enviar: cerca de 50 a 100 KB. */
async function reduzirFoto(arquivo: File, lado = 640): Promise<string> {
  const img = await createImageBitmap(arquivo);
  const k = Math.min(1, lado / Math.max(img.width, img.height));
  const tela = document.createElement('canvas');
  tela.width = Math.round(img.width * k); tela.height = Math.round(img.height * k);
  tela.getContext('2d')!.drawImage(img, 0, 0, tela.width, tela.height);
  return tela.toDataURL('image/jpeg', 0.8);
}

/** Foto: no celular abre a câmera; no computador, o seletor de arquivos. valor: undefined = sem mudança, '' = remover. */
function CampoFoto({ id, valor, atual, onMudar }: { id: string; valor: any; atual?: string | null; onMudar: (v: any) => void }) {
  const [falha, setFalha] = useState('');
  const mostra = valor === '' ? null : valor || atual;
  return (
    <span className="foto-campo">
      {mostra ? <img src={mostra} alt="Foto atual" /> : <span className="foto-vazia" aria-hidden="true">sem foto</span>}
      <span className="pilha">
        <input id={id} type="file" accept="image/*" capture="environment" onChange={async (e) => {
          const arq = e.target.files?.[0];
          if (!arq) return;
          try { onMudar(await reduzirFoto(arq)); setFalha(''); } catch { setFalha('Não consegui ler esta imagem. Tente outra.'); }
        }} />
        {mostra && <button type="button" className="fantasma" onClick={() => onMudar('')}>Remover foto</button>}
        <Erro msg={falha} />
      </span>
    </span>
  );
}

export function Campo({ def, valor, onMudar, unidadeBase, fotoAtual }: { def: CampoDef; valor: any; onMudar: (v: any) => void; unidadeBase?: string; fotoAtual?: string | null }) {
  const id = 'c-' + def.chave;
  let entrada: ReactNode;
  if (def.tipo === 'select') {
    entrada = (
      <select id={id} value={valor ?? ''} required={def.obrigatorio} onChange={(e) => onMudar(e.target.value)}>
        <option value="">—</option>
        {def.opcoes!.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
      </select>
    );
  } else if (def.tipo === 'foto') {
    entrada = <CampoFoto id={id} valor={valor} atual={fotoAtual} onMudar={onMudar} />;
  } else if (def.tipo === 'quantidade') {
    // key: ao trocar a unidade de controle do insumo, o campo recomeça nessa unidade.
    entrada = <Quantidade key={unidadeBase} id={id} base={valor} unidade={unidadeBase || 'g'} required={def.obrigatorio} onMudar={(b) => onMudar(b)} />;
  } else if (def.tipo === 'sim-nao') {
    entrada = (
      <select id={id} value={valor ? '1' : '0'} onChange={(e) => onMudar(e.target.value === '1')}>
        <option value="1">Sim</option><option value="0">Não</option>
      </select>
    );
  } else if (def.tipo === 'telefone') {
    entrada = (
      <input id={id} value={valor ?? ''} required={def.obrigatorio}
        type="tel" inputMode="numeric" autoComplete="tel"
        placeholder="(99) 99999-9999"
        onChange={(e) => onMudar(mascaraTelefone(e.target.value))} />
    );
  } else {
    entrada = (
      <input id={id} value={valor ?? ''} required={def.obrigatorio}
        type={def.tipo === 'numero' ? 'number' : def.tipo === 'senha' ? 'password' : 'text'}
        step="any" min={def.tipo === 'numero' ? 0 : undefined} autoComplete={def.tipo === 'senha' ? 'new-password' : 'off'}
        onChange={(e) => onMudar(e.target.value)} />
    );
  }
  return <label className="campo" htmlFor={id}><span>{def.rotulo}</span>{entrada}{def.ajuda && <small>{def.ajuda}</small>}</label>;
}

/** Converte os textos do formulário em números onde o campo é numérico; vazio vira null. */
export function limpar(valores: Record<string, any>, campos: CampoDef[]) {
  const saida: Record<string, any> = {};
  for (const c of campos) {
    let v = valores[c.chave];
    if (c.tipo === 'senha' && !v) continue;
    const numerico = c.tipo === 'numero' || c.tipo === 'quantidade';
    if (c.tipo === 'sim-nao') { saida[c.chave] = !!v; continue; }
    if (c.tipo === 'foto') { if (v !== undefined) saida[c.chave] = v; continue; }
    if (v === '' || v === undefined) v = numerico || c.chave.endsWith('_id') ? null : '';
    else if (numerico || (c.tipo === 'select' && c.chave.endsWith('_id'))) v = Number(v);
    if (v === null && numerico && !c.chave.endsWith('_id') && !c.obrigatorio) continue;
    saida[c.chave] = v;
  }
  return saida;
}

/** Tela de cadastro simples: lista + formulário em janela. */
export function Cadastro(p: {
  rota: string; nomeItem: string; campos: CampoDef[]; padrao?: Record<string, any>; podeEditar: boolean;
  /** Liga a caixa de busca: devolve o texto pesquisável de cada linha. Leitor de código de barras digita aqui. */
  busca?: { dica: string; texto: (l: any) => string };
  colunas?: { rotulo: string; valor: (l: any) => ReactNode; direita?: boolean }[];
  /** Mostra cada registro como um objeto tocável em vez de linha de tabela. */
  cartao?: (l: any) => { titulo: string; sub?: ReactNode; foto?: string | null; extra?: ReactNode };
  /** Formulário próprio no lugar do genérico (registro vazio = novo). */
  formulario?: (registro: any, fechar: () => void, salvo: () => void) => ReactNode;
}) {
  const { dados, erro, recarregar } = useDados<any[]>('/' + p.rota);
  const [edit, setEdit] = useState<Record<string, any> | null>(null);
  const [falha, setFalha] = useState('');
  const [inativos, setInativos] = useState(false);
  const [filtro, setFiltro] = useState('');

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    try {
      const corpo = limpar(edit!, p.campos);
      if (edit!.id && edit!.ativo !== undefined) corpo.ativo = edit!.ativo;
      await api(edit!.id ? `/${p.rota}/${edit!.id}` : `/${p.rota}`, corpo, edit!.id ? 'PUT' : 'POST');
      setEdit(null); setFalha(''); recarregar();
    } catch (err: any) { setFalha(err.message); }
  }

  const termo = filtro.trim();
  const linhas = (dados ?? []).filter((l) => (inativos || l.ativo !== false) && (!termo || contem(p.busca!.texto(l), termo)));
  return (
    <section>
      <div className="barra">
        {p.podeEditar && <button className="primario" onClick={() => { setFalha(''); setEdit(p.formulario ? {} : { ...(p.padrao ?? {}) }); }}>+ {p.nomeItem}</button>}
        {p.busca && <Busca valor={filtro} onMudar={setFiltro} dica={p.busca.dica} />}
        <label className="caixa"><input type="checkbox" checked={inativos} onChange={(e) => setInativos(e.target.checked)} /> Mostrar inativos</label>
      </div>
      <Erro msg={erro} />
      {dados && !linhas.length && <Vazio>{termo ? `Nada encontrado para "${termo}".` : 'Nada cadastrado ainda.'}</Vazio>}
      {linhas.length > 0 && p.cartao && (
        <div className="grade-obj">{linhas.map((l) => {
          const c = p.cartao!(l);
          return <Objeto key={l.id} titulo={c.titulo} sub={c.sub} foto={c.foto} inativo={l.ativo === false}
            onClick={p.podeEditar ? () => { setFalha(''); setEdit({ ...l }); } : undefined}>{c.extra}</Objeto>;
        })}</div>
      )}
      {linhas.length > 0 && !p.cartao && p.colunas && (
        <div className="rolagem"><table>
          <thead><tr>{p.colunas.map((c) => <th key={c.rotulo} className={c.direita ? 'dir' : ''}>{c.rotulo}</th>)}</tr></thead>
          <tbody>{linhas.map((l) => (
            <tr key={l.id} className={(p.podeEditar ? 'clicavel' : '') + (l.ativo === false ? ' inativo' : '')}
              onClick={() => p.podeEditar && (setFalha(''), setEdit({ ...l }))}>
              {p.colunas!.map((c) => <td key={c.rotulo} className={c.direita ? 'dir' : ''}>{c.valor(l)}</td>)}
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {edit && p.formulario && p.formulario(edit, () => setEdit(null), () => { setEdit(null); recarregar(); })}
      {edit && !p.formulario && (
        <Modal titulo={(edit.id ? 'Alterar ' : 'Novo: ') + p.nomeItem.toLowerCase()} onFechar={() => setEdit(null)}>
          <form onSubmit={salvar} className="grade">
            {p.campos.filter((c) => !c.soNovo || !edit.id).map((c) => <Campo key={c.chave} def={c} valor={edit[c.chave]} unidadeBase={edit.unidade}
              fotoAtual={edit.id && edit.foto_v ? `/api/${p.rota}/${edit.id}/foto?v=${edit.foto_v}` : null} onMudar={(v) => setEdit((e) => ({ ...e!, [c.chave]: v }))} />)}
            <Erro msg={falha} />
            <footer>
              {edit.id && edit.ativo !== undefined && (
                <button type="button" className="fantasma" onClick={() => setEdit({ ...edit, ativo: !edit.ativo })}>
                  {edit.ativo ? 'Desativar' : 'Reativar'}
                </button>
              )}
              <button type="submit" className="primario">Salvar</button>
            </footer>
          </form>
        </Modal>
      )}
    </section>
  );
}
