import { useState } from 'react';
import { api, Erro, Selo } from '../ui';

interface Sugestao {
  produto_id: number; produto_nome: string; quantidade: number;
  prioridade: 'urgente' | 'normal' | 'desnecessario'; motivo: string; slot_sugerido: string | null;
}
interface AnalisePerda {
  produto_nome: string; eficiencia_pct: number; perda_prevista_pct: number;
  classificacao: 'perda_normal' | 'desperdicio' | 'sem_dados'; recomendacao: string;
}
interface InsumoCritico {
  insumo_nome: string; saldo_atual: number; unidade: string; alerta: string;
}
interface CondutaDiaria {
  perfil: 'producao' | 'expedicao' | 'gestor'; tarefas: string[];
}
interface Resultado {
  sugestoes: Sugestao[]; analise_perdas: AnalisePerda[]; insumos_criticos: InsumoCritico[];
  alertas: string[]; conduta_diaria: CondutaDiaria[]; resumo: string;
}

const COR_PRIORIDADE = { urgente: 'vermelho', normal: 'amarelo', desnecessario: 'verde' } as const;
const ROTULO_PRIORIDADE = { urgente: 'URGENTE', normal: 'Normal', desnecessario: 'Ok' } as const;
const ICON_PERFIL = { gestor: '👁', producao: '🍳', expedicao: '🚚' };
const ROTULO_PERFIL = { gestor: 'Gestor', producao: 'Produção', expedicao: 'Expedição' };

export function CerebroIA() {
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [geradoEm, setGeradoEm] = useState<string | null>(null);

  async function analisar() {
    setCarregando(true); setErro('');
    try {
      const r = await api<Resultado>('/producao/cerebro', {}, 'POST');
      setResultado(r);
      setGeradoEm(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    } catch (e: any) { setErro(e.message); }
    finally { setCarregando(false); }
  }

  return (
    <div className="pilha">
      <div style={{ background: 'linear-gradient(135deg, #1e1b4b 0%, #7c2d12 100%)', borderRadius: '12px', padding: '1.5rem', color: '#fff' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h2 style={{ color: '#fff', marginBottom: '.25rem' }}>Gerente de Produção IA</h2>
            <p style={{ opacity: .8, fontSize: '.9rem', margin: 0 }}>
              Análise automática do freezer, demanda, insumos e conduta da equipe
            </p>
            {geradoEm && <small style={{ opacity: .6 }}>Última análise: {geradoEm}</small>}
          </div>
          <button
            className="primario"
            style={{ background: '#fff', color: '#1e1b4b', borderColor: '#fff', minWidth: '160px' }}
            onClick={analisar}
            disabled={carregando}
          >
            {carregando ? 'Analisando…' : resultado ? 'Reanalisar agora' : 'Analisar agora'}
          </button>
        </div>
      </div>

      <Erro msg={erro} />

      {carregando && (
        <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--suave)' }}>
          <p>O gerente IA está analisando o freezer, o estoque e os pedidos…</p>
          <p style={{ fontSize: '.85rem' }}>Isso leva alguns segundos.</p>
        </div>
      )}

      {resultado && !carregando && (
        <>
          {/* Resumo */}
          <div style={{ background: 'var(--marca-clara)', borderLeft: '4px solid var(--marca)', padding: '1rem 1.25rem', borderRadius: '0 8px 8px 0' }}>
            <strong style={{ display: 'block', marginBottom: '.4rem' }}>Situação atual</strong>
            <p style={{ margin: 0 }}>{resultado.resumo}</p>
          </div>

          {/* Alertas */}
          {resultado.alertas?.length > 0 && (
            <div className="pilha" style={{ gap: '.4rem' }}>
              <strong>Alertas</strong>
              {resultado.alertas.map((a, i) => (
                <div key={i} style={{ background: 'var(--vermelho-f)', borderLeft: '3px solid var(--vermelho)', padding: '.6rem .9rem', borderRadius: '0 6px 6px 0', fontSize: '.9rem' }}>
                  {a}
                </div>
              ))}
            </div>
          )}

          {/* Conduta diária por perfil */}
          {resultado.conduta_diaria?.length > 0 && (
            <div className="pilha">
              <strong>O que fazer hoje</strong>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
                {resultado.conduta_diaria.map((cd) => (
                  <div key={cd.perfil} style={{ background: 'var(--cartao)', border: '1px solid var(--linha)', borderRadius: '10px', padding: '1rem' }}>
                    <div style={{ marginBottom: '.6rem', fontWeight: 600 }}>
                      {ICON_PERFIL[cd.perfil]} {ROTULO_PERFIL[cd.perfil]}
                    </div>
                    <ul style={{ paddingLeft: '1.2rem', margin: 0, fontSize: '.9rem' }}>
                      {cd.tarefas.map((t, i) => <li key={i} style={{ marginBottom: '.3rem' }}>{t}</li>)}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sugestões de produção */}
          {resultado.sugestoes?.length > 0 && (
            <div className="pilha">
              <strong>Sugestões de produção</strong>
              <div style={{ display: 'grid', gap: '.6rem' }}>
                {resultado.sugestoes
                  .filter((s) => s.prioridade !== 'desnecessario')
                  .sort((a, b) => (a.prioridade === 'urgente' ? -1 : 1))
                  .map((s) => (
                    <div key={s.produto_id} style={{
                      background: 'var(--cartao)', border: '1px solid var(--linha)',
                      borderLeft: `4px solid var(--${COR_PRIORIDADE[s.prioridade]})`,
                      borderRadius: '0 10px 10px 0', padding: '1rem',
                      display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '.5rem'
                    }}>
                      <div>
                        <div style={{ fontWeight: 600 }}>{s.produto_nome}</div>
                        <div style={{ fontSize: '.85rem', color: 'var(--suave)' }}>{s.motivo}</div>
                        {s.slot_sugerido && <div style={{ fontSize: '.85rem' }}>Slot sugerido: <strong>{s.slot_sugerido}</strong></div>}
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '1.4rem', fontWeight: 700 }}>{s.quantidade}</div>
                        <div style={{ fontSize: '.8rem' }}>unidades</div>
                        <Selo cor={COR_PRIORIDADE[s.prioridade]}>{ROTULO_PRIORIDADE[s.prioridade]}</Selo>
                      </div>
                    </div>
                  ))}
                {resultado.sugestoes.every((s) => s.prioridade === 'desnecessario') && (
                  <p style={{ color: 'var(--verde)', fontWeight: 600 }}>Todos os produtos com estoque suficiente. Nenhuma produção necessária hoje.</p>
                )}
              </div>
            </div>
          )}

          {/* Análise de perdas */}
          {resultado.analise_perdas?.length > 0 && (
            <div className="pilha">
              <strong>Análise de perdas (últimas 2 semanas)</strong>
              <div style={{ display: 'grid', gap: '.5rem' }}>
                {resultado.analise_perdas.map((ap, i) => (
                  <div key={i} style={{
                    background: 'var(--cartao)', border: '1px solid var(--linha)', borderRadius: '10px', padding: '.875rem',
                    display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '.5rem'
                  }}>
                    <div>
                      <div style={{ fontWeight: 600 }}>{ap.produto_nome}</div>
                      <div style={{ fontSize: '.85rem', color: 'var(--suave)' }}>
                        Eficiência: <strong>{ap.eficiencia_pct}%</strong> · Perda prevista: {ap.perda_prevista_pct}%
                      </div>
                      {ap.classificacao === 'desperdicio' && (
                        <div style={{ fontSize: '.85rem', color: 'var(--vermelho)', marginTop: '.25rem' }}>{ap.recomendacao}</div>
                      )}
                    </div>
                    <Selo cor={ap.classificacao === 'desperdicio' ? 'vermelho' : ap.classificacao === 'sem_dados' ? 'cinza' : 'verde'}>
                      {ap.classificacao === 'desperdicio' ? 'Desperdício' : ap.classificacao === 'sem_dados' ? 'Sem dados' : 'Normal'}
                    </Selo>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Insumos críticos */}
          {resultado.insumos_criticos?.length > 0 && (
            <div className="pilha">
              <strong>Insumos em atenção</strong>
              {resultado.insumos_criticos.map((ic, i) => (
                <div key={i} style={{ background: 'var(--amarelo-f)', borderLeft: '3px solid var(--amarelo)', padding: '.6rem .9rem', borderRadius: '0 6px 6px 0', fontSize: '.9rem' }}>
                  <strong>{ic.insumo_nome}</strong>: {ic.saldo_atual} {ic.unidade} — {ic.alerta}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {!resultado && !carregando && (
        <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--suave)' }}>
          <p style={{ fontSize: '1.1rem', marginBottom: '1rem' }}>
            O gerente IA analisa o freezer, a demanda histórica, os pedidos confirmados, os insumos disponíveis e as perdas recentes.
          </p>
          <p>Toque em <strong>Analisar agora</strong> para receber as recomendações do dia.</p>
        </div>
      )}
    </div>
  );
}
