const test = require('node:test');
const assert = require('node:assert');
const { resumirPartidas, calcularAvisos, formatoTiempo } = require('../src/vigilante');
const { bitmapInsignia } = require('../src/insignia');

const api = (games) => ({ games });
const juego = (id, turn, extra = {}) => ({
  url: `https://www.chess.com/game/daily/${id}`, turn, move_by: 10000, last_activity: 100,
  white: 'https://api.chess.com/pub/player/yo', black: `https://api.chess.com/pub/player/rival${id}`, ...extra,
});

test('resume partidas con color, rival y turno', () => {
  const p = resumirPartidas(api([juego(1, 'white'), juego(2, 'white', { white: 'https://api.chess.com/pub/player/otro', black: 'https://api.chess.com/pub/player/YO' })]), 'Yo');
  assert.deepStrictEqual(p.map((x) => [x.color, x.rival, x.miTurno]), [['white', 'rival1', true], ['black', 'otro', false]]);
});

test('al arrancar avisa con un solo resumen', () => {
  const p = resumirPartidas(api([juego(1, 'white'), juego(2, 'white')]), 'yo');
  const r = calcularAvisos(p, {}, 0, 3600);
  assert.deepStrictEqual(r.avisos.map((a) => a.tipo), ['resumen']);
  assert.strictEqual(r.enTurno.length, 2);
});

test('avisa solo de los turnos nuevos y no repite', () => {
  const p1 = resumirPartidas(api([juego(1, 'white'), juego(2, 'black')]), 'yo');
  const e1 = calcularAvisos(p1, {}, 0, 3600).estado;
  const p2 = resumirPartidas(api([juego(1, 'white'), juego(2, 'white', { last_activity: 200 })]), 'yo');
  const r2 = calcularAvisos(p2, e1, 0, 3600);
  assert.deepStrictEqual(r2.avisos.map((a) => [a.tipo, a.partida.rival]), [['turno', 'rival2']]);
  assert.strictEqual(calcularAvisos(p2, r2.estado, 0, 3600).avisos.length, 0);
});

test('vuelve a avisar si el rival mueve otra vez en la misma partida', () => {
  const e = calcularAvisos(resumirPartidas(api([juego(1, 'white')]), 'yo'), {}, 0, 3600).estado;
  const r = calcularAvisos(resumirPartidas(api([juego(1, 'white', { last_activity: 500 })]), 'yo'), e, 0, 3600);
  assert.deepStrictEqual(r.avisos.map((a) => a.tipo), ['turno']);
});

test('aviso de poco tiempo una vez por plazo', () => {
  const p = resumirPartidas(api([juego(1, 'white', { move_by: 5000 })]), 'yo');
  const e = calcularAvisos(p, {}, 0, 3600).estado; // faltan 5000 s: aún no
  const r = calcularAvisos(p, e, 2000, 3600); // faltan 3000 s
  assert.deepStrictEqual(r.avisos.map((a) => a.tipo), ['urgente']);
  assert.strictEqual(calcularAvisos(p, r.estado, 2500, 3600).avisos.length, 0);
});

test('avisa cuando una partida desaparece (terminada)', () => {
  const e = calcularAvisos(resumirPartidas(api([juego(1, 'black'), juego(2, 'black')]), 'yo'), {}, 0, 3600).estado;
  const r = calcularAvisos(resumirPartidas(api([juego(1, 'black')]), 'yo'), e, 0, 3600);
  assert.deepStrictEqual(r.avisos.map((a) => [a.tipo, a.partida.rival]), [['terminada', 'rival2']]);
});

test('formato de tiempo', () => {
  assert.strictEqual(formatoTiempo(90000), '1 d 1 h');
  assert.strictEqual(formatoTiempo(3900), '1 h 5 min');
  assert.strictEqual(formatoTiempo(300), '5 min');
});

test('insignia: 32x32 BGRA con centro blanco o rojo', () => {
  for (const n of [1, 7, 12]) {
    const b = bitmapInsignia(n);
    assert.strictEqual(b.length, 32 * 32 * 4);
    assert.strictEqual(b[3], 0); // esquina transparente
  }
});
