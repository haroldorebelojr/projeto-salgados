import { useEffect, useRef, useState } from 'react';
import { api, Erro, useDados, Vazio } from '../ui';

// Coordenadas da fábrica em Belém (ponto de partida da rota). Ajustar quando tiver endereço real.
const FABRICA: [number, number] = [-1.4558, -48.5039];

/** Algoritmo do vizinho mais próximo para ordenar as entregas. */
function otimizarRota(pedidos: any[]): any[] {
  if (pedidos.length <= 1) return pedidos;
  const com = pedidos.filter((p) => p.lat && p.lng);
  const sem = pedidos.filter((p) => !p.lat || !p.lng);
  if (!com.length) return pedidos;

  const dist = (a: [number, number], b: [number, number]) =>
    Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2);

  const rota: any[] = [];
  const restam = [...com];
  let atual: [number, number] = FABRICA;

  while (restam.length) {
    let imin = 0;
    let dmin = Infinity;
    for (let i = 0; i < restam.length; i++) {
      const d = dist(atual, [Number(restam[i].lat), Number(restam[i].lng)]);
      if (d < dmin) { dmin = d; imin = i; }
    }
    rota.push(restam[imin]);
    atual = [Number(restam[imin].lat), Number(restam[imin].lng)];
    restam.splice(imin, 1);
  }

  return [...rota, ...sem];
}

export function Mapa() {
  const [data, setData] = useState(() => new Date().toISOString().slice(0, 10));
  const { dados, erro, recarregar } = useDados<any[]>(`/pedidos/mapa?data=${data}`);
  const [geocodificando, setGeocodificando] = useState<number | null>(null);
  const [geocErro, setGeocErro] = useState('');
  const mapaRef = useRef<HTMLDivElement>(null);
  const mapaInstancia = useRef<any>(null);
  const marcadores = useRef<any[]>([]);

  const rota = dados ? otimizarRota(dados) : [];

  // Inicializa o mapa Leaflet uma vez
  useEffect(() => {
    if (!mapaRef.current || mapaInstancia.current) return;
    import('leaflet').then((L) => {
      import('leaflet/dist/leaflet.css');
      const mapa = L.map(mapaRef.current!, { center: FABRICA, zoom: 12 });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap',
        maxZoom: 19,
      }).addTo(mapa);
      mapaInstancia.current = mapa;
    });
    return () => {
      mapaInstancia.current?.remove();
      mapaInstancia.current = null;
    };
  }, []);

  // Atualiza marcadores quando a rota muda
  useEffect(() => {
    if (!mapaInstancia.current) return;
    import('leaflet').then((L) => {
      // Remove marcadores antigos
      marcadores.current.forEach((m) => m.remove());
      marcadores.current = [];

      const pontos: [number, number][] = [];
      rota.filter((p) => p.lat && p.lng).forEach((p, idx) => {
        const lat = Number(p.lat);
        const lng = Number(p.lng);
        pontos.push([lat, lng]);

        const icone = L.divIcon({
          className: '',
          html: `<div style="background:var(--marca);color:#fff;border-radius:50%;width:32px;height:32px;display:flex;align-items:center;justify-content:center;font-weight:700;border:2px solid #fff;box-shadow:0 2px 4px rgba(0,0,0,.3)">${idx + 1}</div>`,
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });

        const popup = `<strong>${p.cliente_nome}</strong><br>${p.cliente_endereco}<br>${(p.itens as any[]).map((i: any) => `${i.quantidade}× ${i.nome} ${i.tamanho}`).join('<br>')}`;
        const m = L.marker([lat, lng], { icon: icone }).addTo(mapaInstancia.current).bindPopup(popup);
        marcadores.current.push(m);
      });

      // Linha da rota
      if (pontos.length > 1) {
        const linha = L.polyline([[...FABRICA], ...pontos], { color: '#9a3412', weight: 3, dashArray: '6 4' });
        linha.addTo(mapaInstancia.current);
        marcadores.current.push(linha);
        mapaInstancia.current.fitBounds(linha.getBounds(), { padding: [30, 30] });
      } else if (pontos.length === 1) {
        mapaInstancia.current.setView(pontos[0], 14);
      }
    });
  }, [rota]);

  async function geocodificar(pedidoId: number) {
    setGeocodificando(pedidoId);
    setGeocErro('');
    try {
      await api(`/pedidos/${pedidoId}/geocodificar`, {});
      recarregar();
    } catch (e: any) { setGeocErro(e.message); } finally { setGeocodificando(null); }
  }

  return (
    <div className="pilha">
      <div className="barra">
        <input type="date" value={data} onChange={(e) => setData(e.target.value)}
          style={{ width: 'auto', minHeight: 52 }} aria-label="Data de entrega" />
        <button className="fantasma" onClick={recarregar}>Atualizar</button>
      </div>
      <Erro msg={erro || geocErro} />
      {dados && !dados.length && <Vazio>Nenhuma entrega confirmada para este dia.</Vazio>}

      {/* Mapa */}
      {dados && dados.some((p) => p.lat && p.lng) && (
        <div ref={mapaRef} style={{ height: 380, borderRadius: 14, border: '1px solid var(--linha)' }} />
      )}

      {/* Lista de entregas na ordem otimizada */}
      {rota.length > 0 && (
        <ol className="lista-rota">
          {rota.map((p, idx) => (
            <li key={p.id} className={'item-rota' + (p.situacao === 'expedido' ? ' expedido' : '')}>
              <span className="rota-num">{idx + 1}</span>
              <div className="rota-info">
                <strong>{p.cliente_nome ?? 'Sem cliente'}</strong>
                <small>{p.cliente_endereco || 'Sem endereço'}</small>
                <small>{(p.itens as any[]).map((i: any) => `${i.quantidade}× ${i.nome} ${i.tamanho}`).join(' · ')}</small>
                {p.observacao && <small><em>{p.observacao}</em></small>}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '.3rem', alignItems: 'flex-end' }}>
                <span className={'selo ' + (p.situacao === 'expedido' ? 'cinza' : 'verde')}>{p.situacao === 'expedido' ? 'Expedido' : p.situacao === 'em_preparo' ? 'Em preparo' : 'Confirmado'}</span>
                {!p.lat && p.cliente_endereco && (
                  <button className="fantasma" style={{ minHeight: 'auto', padding: '.2rem .6rem', fontSize: '.82rem' }}
                    onClick={() => geocodificar(p.id)} disabled={geocodificando === p.id}>
                    {geocodificando === p.id ? 'Localizando…' : '📍 Localizar'}
                  </button>
                )}
                {p.lat && p.lng && (
                  <a href={`https://www.waze.com/ul?ll=${p.lat},${p.lng}&navigate=yes`} target="_blank" rel="noreferrer"
                    className="botao fantasma" style={{ minHeight: 'auto', padding: '.2rem .6rem', fontSize: '.82rem' }}>
                    Waze
                  </a>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
