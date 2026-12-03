// Mira las partidas diarias de chess.com (API pública, sin login) y decide qué avisar.
// La lógica (calcularAvisos) es pura para poder probarla sin Electron.

const API = 'https://api.chess.com/pub/player';

function nombreDesdeUrl(url) {
  return String(url || '').split('/').pop();
}

// Convierte la respuesta de /games en la lista de partidas con lo que nos interesa.
function resumirPartidas(datos, usuario) {
  const yo = usuario.toLowerCase();
  return (datos.games || []).map((g) => {
    const blancas = nombreDesdeUrl(g.white);
    const negras = nombreDesdeUrl(g.black);
    const color = blancas.toLowerCase() === yo ? 'white' : 'black';
    return {
      url: g.url,
      rival: color === 'white' ? negras : blancas,
      color,
      miTurno: g.turn === color,
      moveBy: g.move_by || 0,
      ultimaActividad: g.last_activity || 0,
      ofertaTablas: Boolean(g.draw_offer),
    };
  });
}

/**
 * Compara las partidas actuales con el estado anterior.
 * estado: { iniciado, turno: {url: ultimaActividad}, urgentes: {url: moveBy}, activas: {url: rival} }
 * Devuelve { avisos: [{tipo, partida|partidas}], estado }
 */
function calcularAvisos(partidas, estado, ahora, umbralSeg) {
  const prev = {
    iniciado: false, turno: {}, urgentes: {}, activas: {}, ...estado,
  };
  const nuevo = { iniciado: true, turno: {}, urgentes: {}, activas: {} };
  const avisos = [];
  const enTurno = partidas.filter((p) => p.miTurno);

  for (const p of partidas) nuevo.activas[p.url] = p.rival;

  for (const p of enTurno) {
    nuevo.turno[p.url] = p.ultimaActividad;
    const yaEstaba = p.url in prev.turno && prev.turno[p.url] === p.ultimaActividad;
    if (prev.iniciado && !yaEstaba) avisos.push({ tipo: 'turno', partida: p });

    const quedan = p.moveBy - ahora;
    if (p.moveBy && quedan > 0 && quedan <= umbralSeg) {
      nuevo.urgentes[p.url] = p.moveBy;
      if (prev.urgentes[p.url] !== p.moveBy) avisos.push({ tipo: 'urgente', partida: p, quedanSeg: quedan });
    }
  }

  // Al arrancar, un solo resumen en vez de un aviso por partida.
  if (!prev.iniciado && enTurno.length) avisos.unshift({ tipo: 'resumen', partidas: enTurno });

  if (prev.iniciado) {
    for (const [url, rival] of Object.entries(prev.activas)) {
      if (!(url in nuevo.activas)) avisos.push({ tipo: 'terminada', partida: { url, rival } });
    }
  }

  return { avisos, estado: nuevo, enTurno };
}

function formatoTiempo(seg) {
  const h = Math.floor(seg / 3600);
  const m = Math.floor((seg % 3600) / 60);
  if (h >= 24) return `${Math.floor(h / 24)} d ${h % 24} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}

async function pedirPartidas(usuario, fetchFn) {
  const url = `${API}/${encodeURIComponent(usuario.toLowerCase())}/games`;
  const r = await fetchFn(url, { headers: { 'User-Agent': 'ChessEscritorio/1.0 (app personal)' } });
  if (r.status === 404) throw new Error(`El usuario «${usuario}» no existe en chess.com`);
  if (!r.ok) throw new Error(`chess.com respondió ${r.status}`);
  return resumirPartidas(await r.json(), usuario);
}

module.exports = { resumirPartidas, calcularAvisos, formatoTiempo, pedirPartidas, nombreDesdeUrl };
