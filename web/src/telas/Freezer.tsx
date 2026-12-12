import { useState } from 'react';
import { api, Erro, Modal, Passo, Selo, useDados, Vazio } from '../ui';
import type { Perfil } from '../ui';

interface Zona {
  id: number; nome: string; descricao: string; ordem: number;
  ultima_temperatura: { temperatura: number; registrado_em: string; registrado_por_nome: string } | null;
  slots: Slot[];
}

interface Slot {
  id: number; zona_id: number; codigo: string; capacidade: number; descricao: string;
  ocup_id: number | null; produto_id: number | null; produto_nome: string | null; produto_tamanho: string | null;
  quantidade_inicial: number | null; quantidade_atual: number | null;
  produzido_em: string | null; validade_dias: number | null; ocup_situacao: string | null;
  vence_em: string | null; temperatura_min: number | null; temperatura_max: number | null;
  batelada_id: number | null;
}

function diasAteVencer(vence_em: string | null): number | null {
  if (!vence_em) return null;
  return Math.ceil((new Date(vence_em).getTime() - Date.now()) / 86400000);
}

function corSlot(slot: Slot, tempZona: number | null): 'livre' | 'ok' | 'aviso' | 'vencido' | 'temp' {
  if (!slot.ocup_id) return 'livre';
  const dias = diasAteVencer(slot.vence_em);
  if (dias !== null && dias <= 0) return 'vencido';
  if (tempZona !== null && slot.temperatura_min !== null && slot.temperatura_max !== null) {
    if (tempZona < slot.temperatura_min || tempZona > slot.temperatura_max) return 'temp';
  }
  if (dias !== null && dias <= 3) return 'aviso';
  return 'ok';
}

function PctBarra({ pct, cor }: { pct: number; cor: string }) {
  return (
    <div className="barra-ocup-bg">
      <div className="barra-ocup-fill" style={{ width: `${Math.min(100, pct)}%`, background: `var(--${cor})` }} />
    </div>
  );
}

export function Freezer({ perfil }: { perfil: Perfil }) {
  const { dados, erro, recarregar } = useDados<Zona[]>('/freezer');
  const [slotAberto, setSlotAberto] = useState<Slot | null>(null);
  const [zonaTemp, setZonaTemp] = useState<Zona | null>(null);
  const [novaZona, setNovaZona] = useState(false);
  const gestor = perfil === 'gestor';
  const podeRetirar = perfil === 'expedicao' || gestor;

  if (erro) return <p className="aviso erro">{erro}</p>;
  if (!dados) return <p className="vazio">Carregando freezer…</p>;
  if (dados.length === 0) return (
    <>
      <Vazio>Nenhuma zona de armazenamento cadastrada ainda.</Vazio>
      {gestor && <div className="barra"><button className="primario" onClick={() => setNovaZona(true)}>+ Adicionar zona</button></div>}
      {novaZona && <FormZona onFechar={() => setNovaZona(false)} onSalvar={() => { setNovaZona(false); recarregar(); }} />}
    </>
  );

  return (
    <>
      {gestor && (
        <div className="barra">
          <button className="primario" onClick={() => setNovaZona(true)}>+ Nova zona</button>
        </div>
      )}
      <Erro msg={erro} />

      {dados.map((zona) => {
        const tempAtual = zona.ultima_temperatura?.temperatura ?? null;
        const corTemp = tempAtual === null ? 'cinza'
          : zona.slots.some((s) => s.temperatura_min !== null && (tempAtual < s.temperatura_min! || tempAtual > s.temperatura_max!)) ? 'vermelho'
          : 'verde';

        return (
          <section key={zona.id} className="freezer-zona">
            <div className="zona-header">
              <div>
                <h2>{zona.nome}</h2>
                {zona.descricao && <small>{zona.descricao}</small>}
              </div>
              <div className="zona-temp" onClick={() => setZonaTemp(zona)} title="Registrar temperatura">
                {tempAtual !== null
                  ? <Selo cor={corTemp}>{tempAtual}°C</Selo>
                  : <Selo cor="cinza">sem leitura</Selo>}
                {zona.ultima_temperatura && (
                  <small>{new Date(zona.ultima_temperatura.registrado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</small>
                )}
                <button className="fantasma" style={{ minHeight: '32px', padding: '0 .5rem', fontSize: '.8rem' }}>
                  Registrar temperatura
                </button>
              </div>
            </div>

            <div className="slots-grid">
              {zona.slots.length === 0 && (
                <p style={{ color: 'var(--suave)', fontSize: '.85rem', padding: '.5rem' }}>Nenhum slot cadastrado.</p>
              )}
              {zona.slots.map((slot) => {
                const cor = corSlot(slot, tempAtual);
                const pctOcup = slot.ocup_id && slot.quantidade_inicial
                  ? (slot.quantidade_atual! / slot.quantidade_inicial) * 100 : 0;
                const dias = diasAteVencer(slot.vence_em);

                return (
                  <button
                    key={slot.id}
                    className={`freezer-slot slot-${cor}`}
                    onClick={() => setSlotAberto(slot)}
                    aria-label={`Slot ${slot.codigo}: ${slot.ocup_id ? `${slot.produto_nome} ${slot.produto_tamanho}` : 'livre'}`}
                  >
                    <div className="slot-codigo">{slot.codigo}</div>
                    {slot.ocup_id ? (
                      <>
                        <div className="slot-produto">{slot.produto_nome}<br /><small>{slot.produto_tamanho}</small></div>
                        <PctBarra pct={pctOcup} cor={cor === 'vencido' ? 'vermelho' : cor === 'aviso' ? 'amarelo' : 'verde'} />
                        <div className="slot-qtd">{slot.quantidade_atual}<small>/{slot.quantidade_inicial}</small></div>
                        {cor === 'vencido' && <div className="slot-status" style={{ color: 'var(--vermelho)' }}>VENCIDO</div>}
                        {cor === 'aviso' && <div className="slot-status" style={{ color: 'var(--amarelo)' }}>{dias}d restantes</div>}
                        {cor === 'temp' && <div className="slot-status" style={{ color: 'var(--vermelho)' }}>TEMP ⚠</div>}
                        {cor === 'ok' && <div className="slot-status">{dias}d</div>}
                      </>
                    ) : (
                      <div className="slot-livre">LIVRE<small>{slot.capacidade} un</small></div>
                    )}
                  </button>
                );
              })}
              {gestor && (
                <button className="freezer-slot slot-adicionar" onClick={() => {}}>
                  + slot
                </button>
              )}
            </div>
          </section>
        );
      })}

      {slotAberto && (
        <DetalheSlot
          slot={slotAberto}
          gestor={gestor}
          podeRetirar={podeRetirar}
          onFechar={() => setSlotAberto(null)}
          onAtualizar={() => { setSlotAberto(null); recarregar(); }}
        />
      )}
      {zonaTemp && (
        <RegistrarTemperatura
          zona={zonaTemp}
          onFechar={() => setZonaTemp(null)}
          onSalvar={() => { setZonaTemp(null); recarregar(); }}
        />
      )}
      {novaZona && <FormZona onFechar={() => setNovaZona(false)} onSalvar={() => { setNovaZona(false); recarregar(); }} />}
    </>
  );
}

// ─── Detalhe do slot ─────────────────────────────────────────────────────────

function DetalheSlot({ slot, gestor, podeRetirar, onFechar, onAtualizar }:
  { slot: Slot; gestor: boolean; podeRetirar: boolean; onFechar: () => void; onAtualizar: () => void }) {
  const [qtdRetirar, setQtdRetirar] = useState(0);
  const [motivoDescarte, setMotivoDescarte] = useState('');
  const [confirmDescarte, setConfirmDescarte] = useState(false);
  const [erro, setErro] = useState('');
  const dias = diasAteVencer(slot.vence_em);

  async function retirar() {
    if (!qtdRetirar || qtdRetirar < 1) return setErro('Informe a quantidade a retirar.');
    if (!slot.ocup_id) return;
    try {
      await api(`/slot_ocupacao/${slot.ocup_id}/retirar`, { quantidade: qtdRetirar }, 'PUT');
      onAtualizar();
    } catch (e: any) { setErro(e.message); }
  }

  async function descartar() {
    if (!slot.ocup_id) return;
    try {
      await api(`/slot_ocupacao/${slot.ocup_id}/descartar`, { motivo: motivoDescarte }, 'PUT');
      onAtualizar();
    } catch (e: any) { setErro(e.message); }
  }

  return (
    <Modal titulo={`Slot ${slot.codigo}`} onFechar={onFechar}>
      <div className="pilha">
        {!slot.ocup_id ? (
          <div className="slot-detalhe-livre">
            <p>Slot livre — capacidade: <strong>{slot.capacidade} unidades</strong></p>
            {slot.descricao && <p><small>{slot.descricao}</small></p>}
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <strong style={{ fontSize: '1.1rem' }}>{slot.produto_nome} {slot.produto_tamanho}</strong>
              {dias !== null && dias <= 0 && <Selo cor="vermelho">VENCIDO</Selo>}
              {dias !== null && dias > 0 && dias <= 3 && <Selo cor="amarelo">Vence em {dias} dia{dias > 1 ? 's' : ''}</Selo>}
              {dias !== null && dias > 3 && <Selo cor="verde">{dias} dias restantes</Selo>}
            </div>

            <div className="grade duas" style={{ gap: '.5rem' }}>
              <div className="stat-caixa"><span>{slot.quantidade_atual}</span><small>disponíveis</small></div>
              <div className="stat-caixa"><span>{slot.quantidade_inicial}</span><small>inicial</small></div>
            </div>

            <PctBarra
              pct={(slot.quantidade_atual! / slot.quantidade_inicial!) * 100}
              cor={dias !== null && dias <= 0 ? 'vermelho' : dias !== null && dias <= 3 ? 'amarelo' : 'verde'}
            />

            <div style={{ fontSize: '.85rem', color: 'var(--suave)', display: 'grid', gap: '.2rem' }}>
              <span>Produzido: {new Date(slot.produzido_em!).toLocaleDateString('pt-BR')}</span>
              <span>Validade: {new Date(slot.vence_em!).toLocaleDateString('pt-BR')} ({slot.validade_dias} dias)</span>
              <span>Temperatura ideal: {slot.temperatura_min}°C a {slot.temperatura_max}°C</span>
            </div>

            <Erro msg={erro} />

            {podeRetirar && slot.quantidade_atual! > 0 && (
              <div className="pilha">
                <label className="campo"><span>Registrar retirada</span>
                  <Passo valor={qtdRetirar} onMudar={setQtdRetirar} passo={10} rotulo="Quantidade a retirar" />
                  <small>Disponíveis: {slot.quantidade_atual}</small>
                </label>
                <button className="primario" onClick={retirar} disabled={!qtdRetirar}>
                  Confirmar retirada
                </button>
              </div>
            )}

            {gestor && !confirmDescarte && (
              <button className="fantasma" style={{ color: 'var(--vermelho)' }} onClick={() => setConfirmDescarte(true)}>
                Descartar este slot
              </button>
            )}
            {gestor && confirmDescarte && (
              <div className="pilha" style={{ background: 'var(--vermelho-f)', padding: '1rem', borderRadius: '8px' }}>
                <label className="campo"><span>Motivo do descarte</span>
                  <input value={motivoDescarte} onChange={(e) => setMotivoDescarte(e.target.value)}
                    placeholder="Ex: produto vencido, contaminação, temperatura…" />
                </label>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="primario" style={{ background: 'var(--vermelho)', borderColor: 'var(--vermelho)', flex: 1 }}
                    onClick={descartar}>Confirmar descarte</button>
                  <button className="fantasma" onClick={() => setConfirmDescarte(false)}>Cancelar</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

// ─── Registrar temperatura ────────────────────────────────────────────────────

function RegistrarTemperatura({ zona, onFechar, onSalvar }:
  { zona: Zona; onFechar: () => void; onSalvar: () => void }) {
  const [temp, setTemp] = useState(zona.ultima_temperatura?.temperatura ?? -18);
  const [erro, setErro] = useState('');

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/freezer/temperatura', { zona_id: zona.id, temperatura: temp }, 'POST');
      onSalvar();
    } catch (err: any) { setErro(err.message); }
  }

  return (
    <Modal titulo={`Temperatura — ${zona.nome}`} onFechar={onFechar}>
      <form onSubmit={salvar} className="grade">
        <label className="campo">
          <span>Temperatura atual (°C)</span>
          <input type="number" step="0.1" value={temp}
            onChange={(e) => setTemp(Number(e.target.value))} required autoFocus />
          {zona.ultima_temperatura && (
            <small>Última leitura: {zona.ultima_temperatura.temperatura}°C
              às {new Date(zona.ultima_temperatura.registrado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
              por {zona.ultima_temperatura.registrado_por_nome}</small>
          )}
        </label>
        <Erro msg={erro} />
        <footer>
          <button type="submit" className="primario">Registrar</button>
        </footer>
      </form>
    </Modal>
  );
}

// ─── Nova zona (gestor) ───────────────────────────────────────────────────────

function FormZona({ onFechar, onSalvar }: { onFechar: () => void; onSalvar: () => void }) {
  const [nome, setNome] = useState('');
  const [desc, setDesc] = useState('');
  const [ordem, setOrdem] = useState(0);
  const [erro, setErro] = useState('');

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/freezer/zonas', { nome, descricao: desc, ordem }, 'POST');
      onSalvar();
    } catch (err: any) { setErro(err.message); }
  }

  return (
    <Modal titulo="Nova zona do freezer" onFechar={onFechar}>
      <form onSubmit={salvar} className="grade">
        <label className="campo"><span>Nome *</span>
          <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex: Prateleira A, Gaveta Fundo" required autoFocus />
        </label>
        <label className="campo"><span>Descrição (opcional)</span>
          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Ex: Freezer vertical, porta esquerda" />
        </label>
        <label className="campo"><span>Ordem de exibição</span>
          <input type="number" value={ordem} onChange={(e) => setOrdem(Number(e.target.value))} min={0} />
        </label>
        <Erro msg={erro} />
        <footer>
          <button type="submit" className="primario">Criar zona</button>
        </footer>
      </form>
    </Modal>
  );
}
