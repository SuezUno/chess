import { Chess } from 'chess.js';
import { Chessground } from 'chessground';
import type { Key } from 'chessground/types';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
import 'chessground/assets/chessground.cburnett.css';
import './style.css';
import { analyzeGame } from './analysis';
import { linkAccount, syncAccount } from './chesscom';
import {
  eloChartScale,
  eloEvolutionByModality,
  primaryTimeClass,
  TIME_CLASSES,
  type EloConfidence,
  type GameRow,
  type ModalityElo,
  type MoveRow,
  type TimeClass,
} from './core';
import { db, getSetting, importExport, saveAnalysis, setSetting, type Account } from './db';
import { Engine } from './engine';
import { buildProfile, fmtPct, type Evidence, type Finding } from './profile';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
// Text from chess.com goes into innerHTML below, so escape it.
const esc = (s = '') => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
let stopRequested = false;
let selectedTimeClass: TimeClass | undefined;

const TIME_CLASS_LABEL: Record<TimeClass, string> = {
  rapid: 'Rápidas',
  blitz: 'Blitz',
  bullet: 'Bullet',
  daily: 'Diarias',
};
const CONF_DOTS: Record<EloConfidence, string> = { baja: '●○○', media: '●●○', alta: '●●●' };
const fmtDelta = (d: number) => (d > 0 ? `+${d}` : String(d));
const deltaClass = (d: number) => (d > 0 ? 'up' : d < 0 ? 'down' : 'flat');

async function currentAccount(): Promise<Account | undefined> {
  return (await (await db()).getAll('accounts'))[0];
}

async function render() {
  const acc = await currentAccount();
  $('setup').hidden = !!acc;
  $('main').hidden = !acc;
  if (!acc) return;
  const d = await db();
  const games = (await d.getAll('games')) as GameRow[];
  const analyzed = games.filter((g) => g.analyzedAt);
  $('account').textContent = `chess.com/${acc.username}`;
  $('sync-status').textContent = acc.lastSyncStatus === 'error'
    ? `Error: ${acc.lastError}`
    : acc.lastSyncAt ? `Última sincronización: ${new Date(acc.lastSyncAt).toLocaleString()}` : 'Sin sincronizar';
  const byId = new Map(analyzed.map((g) => [g.id, g]));
  const moves = ((await d.getAll('moves')) as MoveRow[]).filter((m) => byId.has(m.gameId));
  const elo = eloEvolutionByModality(games);
  const primary = primaryTimeClass(games);
  renderStats(games, analyzed, byId, moves, elo, primary);
  renderElo(elo, primary);
  renderProfile(games, moves, analyzed.length);
  renderErrors(byId, moves);
}

const isErr = (m: MoveRow) => m.classification === 'blunder' || m.classification === 'mistake';

function renderStats(
  games: GameRow[],
  analyzed: GameRow[],
  byId: Map<string, GameRow>,
  moves: MoveRow[],
  elo: Record<TimeClass, ModalityElo | null>,
  primary: TimeClass | undefined,
) {
  const mainElo = primary ? elo[primary] : undefined;
  $('stat-elo').textContent = mainElo ? String(mainElo.current) : '–';
  $('stat-elo-sub').textContent = mainElo ? `${TIME_CLASS_LABEL[mainElo.timeClass]} · ${mainElo.level.label}` : '';
  $('stat-games').textContent = String(games.length);
  $('stat-games-sub').textContent = `${analyzed.length} analizadas`;
  const n = analyzed.length;
  const mineErr = moves.filter((m) => isErr(m) && m.color === byId.get(m.gameId)!.userColor).length;
  const theirErr = moves.filter((m) => isErr(m) && m.color !== byId.get(m.gameId)!.userColor).length;
  $('stat-errors').textContent = n ? (mineErr / n).toLocaleString('es', { maximumFractionDigits: 1 }) : '–';
  $('stat-errors-sub').textContent = n ? `por partida · rivales ${(theirErr / n).toLocaleString('es', { maximumFractionDigits: 1 })}` : 'analiza partidas';
}

function trendText(m: ModalityElo): string {
  if (m.trend === 'insufficient') return 'pocos datos para estimar tendencia';
  const dir = m.trend === 'up' ? 'al alza' : m.trend === 'down' ? 'a la baja' : 'estable';
  return `tendencia ${dir} (${fmtDelta(m.deltaRecent)} en las últimas ${m.recentGames} partidas)`;
}

function fmtAxisDate(unixSeconds: number, showYear: boolean): string {
  return new Date(unixSeconds * 1000).toLocaleDateString('es', showYear
    ? { month: 'short', year: '2-digit' }
    : { day: 'numeric', month: 'short' });
}

function buildEloSvg(m: ModalityElo): string {
  const W = 640;
  const H = 210;
  const padL = 48;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const bottomY = padT + plotH;
  const { min, max, ticks } = eloChartScale(m.points);
  const yOf = (r: number) => padT + ((max - r) / (max - min)) * plotH;

  const grid = ticks.map((t) => {
    const y = yOf(t).toFixed(1);
    return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="elo-gridline" />
      <text x="${padL - 8}" y="${(yOf(t) + 4).toFixed(1)}" text-anchor="end" class="elo-axis">${t}</text>`;
  }).join('');

  const label = TIME_CLASS_LABEL[m.timeClass];
  if (m.points.length === 1) {
    const p = m.points[0];
    const x = (padL + plotW / 2).toFixed(1);
    const y = yOf(p.rating).toFixed(1);
    const date = fmtAxisDate(p.time, false);
    return `<svg class="elo-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Elo en ${esc(label)}: ${p.rating} en 1 partida">
      ${grid}
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="elo-guide" />
      <circle cx="${x}" cy="${y}" r="5" class="elo-dot-last"><title>${esc(date)}: ${p.rating} Elo</title></circle>
      <text x="${x}" y="${H - 8}" text-anchor="middle" class="elo-axis">${esc(date)} · 1 partida</text>
    </svg>`;
  }

  const t0 = m.points[0].time;
  const t1 = m.points[m.points.length - 1].time;
  const spanDays = (t1 - t0) / 86400;
  const showYear = spanDays > 240;
  const xOf = (t: number, i: number) =>
    t1 === t0 ? padL + (i / (m.points.length - 1)) * plotW : padL + ((t - t0) / (t1 - t0)) * plotW;

  const coords = m.points.map((p, i) => ({
    x: +xOf(p.time, i).toFixed(1),
    y: +yOf(p.rating).toFixed(1),
    p,
  }));
  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x} ${c.y}`).join(' ');
  const areaPath = `M${coords[0].x} ${bottomY} ${coords.map((c) => `L${c.x} ${c.y}`).join(' ')} L${coords[coords.length - 1].x} ${bottomY} Z`;

  const dots = coords.map((c, i) => {
    const isLast = i === coords.length - 1;
    if (!isLast && i !== 0 && coords.length > 30) return '';
    const d = new Date(c.p.time * 1000).toLocaleDateString('es');
    const cls = isLast ? 'elo-dot-last' : 'elo-dot';
    const r = isLast ? 5 : 3;
    return `<circle cx="${c.x}" cy="${c.y}" r="${r}" class="${cls}"><title>${esc(d)}: ${c.p.rating} Elo</title></circle>`;
  }).join('');

  const midLabel = spanDays >= 14
    ? `<text x="${(padL + plotW / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="elo-axis">${esc(fmtAxisDate((t0 + t1) / 2, showYear))}</text>`
    : '';
  const xLabels = `<text x="${padL}" y="${H - 8}" text-anchor="start" class="elo-axis">${esc(fmtAxisDate(t0, showYear))}</text>
    ${midLabel}
    <text x="${W - padR}" y="${H - 8}" text-anchor="end" class="elo-axis">${esc(fmtAxisDate(t1, showYear))}</text>`;

  return `<svg class="elo-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución de Elo en ${esc(label)}: de ${m.first} a ${m.current} en ${m.games} partidas">
    ${grid}
    <path d="${areaPath}" class="elo-area" />
    <path d="${linePath}" class="elo-line" />
    ${dots}
    ${xLabels}
  </svg>`;
}

function renderElo(elo: Record<TimeClass, ModalityElo | null>, primary: TimeClass | undefined) {
  const active = (selectedTimeClass && elo[selectedTimeClass] ? selectedTimeClass : undefined)
    ?? (primary && elo[primary] ? primary : undefined)
    ?? TIME_CLASSES.find((tc) => !!elo[tc]);
  selectedTimeClass = active;

  $('elo-note').textContent = active
    ? 'Nivel orientativo según tus partidas guardadas'
    : 'Sin partidas clasificatorias guardadas';

  const buttons = TIME_CLASSES.map((tc) => {
    const m = elo[tc];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `elo-mod${m ? '' : ' empty'}${tc === active ? ' active' : ''}`;
    btn.disabled = !m;
    btn.setAttribute('aria-pressed', String(tc === active));
    if (!m) {
      btn.innerHTML = `<div class="elo-mod-top"><span class="elo-mod-name">${esc(TIME_CLASS_LABEL[tc])}</span></div>
        <div class="elo-mod-val"><b>–</b></div>
        <div class="elo-mod-lvl"><span>Sin partidas</span></div>`;
      return btn;
    }
    const deltaHtml = m.games > 1
      ? `<span class="elo-delta ${deltaClass(m.deltaRecent)}" title="Cambio en las últimas ${m.recentGames} partidas">${esc(fmtDelta(m.deltaRecent))}</span>`
      : '';
    btn.innerHTML = `<div class="elo-mod-top"><span class="elo-mod-name">${esc(TIME_CLASS_LABEL[tc])}</span><span>${m.games} part.</span></div>
      <div class="elo-mod-val"><b>${m.current}</b>${deltaHtml}</div>
      <div class="elo-mod-lvl"><span>${esc(m.level.label)}</span><span class="dots" title="Confianza ${m.level.confidence} (${m.games} partidas)">${CONF_DOTS[m.level.confidence]}</span></div>`;
    btn.onclick = () => {
      selectedTimeClass = tc;
      renderElo(elo, primary);
    };
    return btn;
  });
  $('elo-modalities').replaceChildren(...buttons);

  const detail = $('elo-detail');
  if (!active || !elo[active]) {
    detail.innerHTML = '<p class="muted small">Sincroniza tus partidas para ver tu nivel aproximado y la evolución de tu Elo por modalidad.</p>';
    return;
  }
  const m = elo[active]!;
  const [rMin, rMax] = m.level.range;
  const rangeNote = rMin !== rMax ? `~${m.level.approx}, rango reciente ${rMin}–${rMax}` : `~${m.level.approx}`;
  const uncertainty = m.level.confidence === 'baja'
    ? `<span class="elo-uncertain">Orientativo · pocos datos (${m.games} ${m.games === 1 ? 'partida' : 'partidas'})</span>`
    : '';
  detail.innerHTML = `<div class="elo-summary">
      <p class="elo-level-line">
        <b>${esc(TIME_CLASS_LABEL[m.timeClass])}: ${esc(m.level.label)}</b>
        <span class="muted">(${esc(rangeNote)})</span>${uncertainty}
        <br><span class="muted small">${esc(trendText(m))}</span>
      </p>
      <div class="elo-meta">
        <span>Máx <b>${m.max}</b></span>
        <span>Mín <b>${m.min}</b></span>
        <span>Total <b class="${deltaClass(m.deltaTotal)}">${esc(fmtDelta(m.deltaTotal))}</b></span>
      </div>
    </div>
    ${buildEloSvg(m)}`;
}

function evidenceChip({ game, move }: Evidence) {
  const label = `${move ? `${Math.ceil(move.ply / 2)}. ${move.san} · ` : ''}vs ${game.opponent ?? '?'}`;
  if (move) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => showPosition(move, game);
    return b;
  }
  const a = document.createElement('a');
  a.textContent = label;
  if (game.url?.startsWith('https://www.chess.com/')) Object.assign(a, { href: game.url, target: '_blank', rel: 'noopener' });
  return a;
}

function findingItem(f: Finding) {
  const li = document.createElement('li');
  li.className = f.kind;
  const dots = { baja: '●○○', media: '●●○', alta: '●●●' }[f.confidence];
  const max = Math.max(f.compare.you, f.compare.them) || 1;
  const bar = (cls: string, name: string, v: number) =>
    `<span class="name">${esc(name)}</span><span class="bar ${cls}"><i style="width:${(v / max) * 100}%"></i></span><span class="val">${fmtPct(v)}</span>`;
  li.innerHTML = `<div class="finding-head"><b>${esc(f.title)}</b><span class="dots" title="Confianza ${f.confidence}">${dots}</span></div>
    <div class="bars">${bar('you', f.compare.labels[0], f.compare.you)}${bar('them', f.compare.labels[1], f.compare.them)}</div>
    <p class="finding-detail">${esc(f.detail)}</p><div class="evidence"></div>`;
  li.querySelector('.evidence')!.append(...f.evidence.map(evidenceChip));
  return li;
}

function renderProfile(games: GameRow[], moves: MoveRow[], analyzedCount: number) {
  const findings = buildProfile(games, moves);
  $('profile-note').textContent = analyzedCount < 200
    ? `${analyzedCount} partidas analizadas · comparado con tus rivales · analiza más para afinarlo`
    : `${analyzedCount} partidas analizadas · comparado con tus rivales`;
  const fill = (id: string, kind: Finding['kind'], empty: string) => {
    const items = findings.filter((f) => f.kind === kind).map(findingItem);
    if (!items.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = empty;
      items.push(li);
    }
    $(id).replaceChildren(...items);
  };
  fill('strengths', 'strength', 'Aún no hay ninguna diferencia clara a tu favor. Con más partidas analizadas saldrán.');
  fill('weaknesses', 'weakness', 'Nada destaca en contra frente a tus rivales.');
}

function renderErrors(byId: Map<string, GameRow>, moves: MoveRow[]) {
  const errors = moves.filter((m) => isErr(m) && m.color === byId.get(m.gameId)!.userColor);
  const blunders = errors.filter((e) => e.classification === 'blunder').length;
  $('summary').textContent = byId.size
    ? `${blunders} graves · ${errors.length - blunders} errores · los 100 más recientes`
    : 'Analiza algunas partidas para ver tus errores.';
  errors.sort((a, b) => byId.get(b.gameId)!.endTime - byId.get(a.gameId)!.endTime || a.ply - b.ply);
  $('errors').replaceChildren(...errors.slice(0, 100).map((m) => {
    const g = byId.get(m.gameId)!;
    const li = document.createElement('li');
    li.className = m.classification!;
    li.innerHTML = `<span class="sev">${m.classification === 'blunder' ? 'Grave' : 'Error'}</span>
      <span class="move">${Math.ceil(m.ply / 2)}. ${esc(m.san)}<span>mejor ${esc(m.bestSan ?? '?')}</span></span>
      <span class="drop">${Math.round(m.winBefore)} → ${Math.round(m.winAfter)} %</span>
      <small>vs ${esc(g.opponent)} · ${esc(g.timeClass)} · ${new Date(g.endTime * 1000).toLocaleDateString()}</small>`;
    li.onclick = () => showPosition(m, g);
    return li;
  }));
}

function showPosition(m: MoveRow, g: GameRow) {
  const dialog = $<HTMLDialogElement>('position');
  $('position-title').textContent = `${Math.ceil(m.ply / 2)}${m.color === 'white' ? '.' : '…'} ${m.san} · vs ${g.opponent ?? '?'}`;
  const arrow = (uci: string, brush: string) => ({ orig: uci.slice(0, 2) as Key, dest: uci.slice(2, 4) as Key, brush });
  const shapes = [arrow(m.uci, 'red'), ...(m.bestUci ? [arrow(m.bestUci, 'green')] : [])];
  const cg = Chessground($('board'), {
    fen: m.fenBefore,
    orientation: g.userColor,
    viewOnly: true,
    coordinates: false,
    drawable: { autoShapes: shapes },
  });
  const reset = () => cg.set({ fen: m.fenBefore, lastMove: undefined, drawable: { autoShapes: shapes } });
  // Play from the starting position each time; chess.js computes the FEN (handles castling, en passant, promotion).
  const play = (uci: string) => {
    reset();
    const pos = new Chess(m.fenBefore);
    pos.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    cg.set({ fen: pos.fen(), lastMove: [uci.slice(0, 2) as Key, uci.slice(2, 4) as Key], drawable: { autoShapes: [] } });
  };
  $('play-mine').onclick = () => play(m.uci);
  $<HTMLButtonElement>('play-best').disabled = !m.bestUci;
  $('play-best').onclick = () => m.bestUci && play(m.bestUci);
  $('play-reset').onclick = reset;
  $('position-text').innerHTML = `Jugaste <b class="bad">${m.san}</b>; lo mejor era <b class="good">${m.bestSan ?? '?'}</b>.
    Tu probabilidad de ganar pasó de ${Math.round(m.winBefore)}% a ${Math.round(m.winAfter)}%.
    ${g.url?.startsWith('https://www.chess.com/') ? `<a href="${esc(g.url)}" target="_blank" rel="noopener">Ver partida</a>` : ''}`;
  dialog.showModal();
}

async function onLink(e: Event) {
  e.preventDefault();
  const name = $<HTMLInputElement>('username').value;
  if (!name.trim()) return;
  await linkAccount(name);
  await render();
  await onSync();
}

async function onSync() {
  const acc = await currentAccount();
  if (!acc) return;
  const btn = $<HTMLButtonElement>('sync');
  btn.disabled = true;
  try {
    const added = await syncAccount(acc, (msg) => ($('sync-status').textContent = msg));
    await render();
    $('sync-status').textContent += ` · ${added} nuevas`;
  } catch {
    await render();
  } finally {
    btn.disabled = false;
  }
}

async function onAnalyze() {
  const limit = +$<HTMLSelectElement>('limit').value;
  const depth = +$<HTMLSelectElement>('depth').value;
  await setSetting('depth', depth);
  const d = await db();
  const pending = ((await d.getAllFromIndex('games', 'endTime')) as GameRow[])
    .filter((g) => !g.analyzedAt && (!g.rules || g.rules === 'chess'))
    .reverse()
    .slice(0, limit);
  if (!pending.length) { $('analyze-status').textContent = 'No hay partidas pendientes.'; return; }
  const engine = new Engine();
  const start = performance.now();
  stopRequested = false;
  const progress = $<HTMLProgressElement>('analyze-progress');
  progress.value = 0;
  $('analyze').hidden = true;
  $('stop').hidden = false;
  progress.hidden = false;
  try {
    for (const [i, g] of pending.entries()) {
      if (stopRequested) break;
      await saveAnalysis(g, await analyzeGame(g, engine, depth), depth);
      const perGame = (performance.now() - start) / 1000 / (i + 1);
      progress.value = (i + 1) / pending.length;
      $('analyze-status').textContent = `${i + 1}/${pending.length} · ${perGame.toFixed(1)} s por partida`;
    }
  } catch (err) {
    $('analyze-status').textContent = `Error al analizar: ${(err as Error).message}`;
  } finally {
    engine.terminate();
    $('analyze').hidden = false;
    $('stop').hidden = true;
    progress.hidden = true;
    await render();
  }
}

$('link-form').addEventListener('submit', onLink);
$('sync').onclick = onSync;
$('import').onclick = () => $('import-file').click();
$<HTMLInputElement>('import-file').onchange = async (e) => {
  const input = e.target as HTMLInputElement;
  const acc = await currentAccount();
  if (!acc || !input.files?.[0]) return;
  try {
    const n = await importExport(await input.files[0].text(), acc.id);
    await render();
    $('sync-status').textContent = `${n} partidas importadas con su análisis`;
  } catch (err) {
    $('sync-status').textContent = `No se pudo importar: ${(err as Error).message}`;
  }
  input.value = '';
};
$('analyze').onclick = onAnalyze;
$('stop').onclick = () => (stopRequested = true);
$('close').onclick = () => $<HTMLDialogElement>('position').close();
getSetting('depth', 12).then((v) => ($<HTMLSelectElement>('depth').value = String(v)));
render();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
}
