// Pure logic shared by sync and analysis (no browser APIs here, so it is unit-testable).

export const MATE = 10000;

export interface GameRow {
  id: string;               // `${accountId}:${platformGameId}`
  accountId: string;        // `chesscom:${username}`
  platformGameId: string;
  url?: string;
  timeClass?: string;
  timeControl?: string;
  rated: boolean;
  rules?: string;
  endTime: number;          // unix seconds
  userColor: 'white' | 'black';
  userRating?: number;
  opponent?: string;
  opponentRating?: number;
  result: 'win' | 'loss' | 'draw';
  resultDetail?: string;
  eco?: string;
  opening?: string;
  pgn: string;
  analyzedAt?: string;
  analysisDepth?: number;
}

export interface MoveRow {
  gameId: string;
  ply: number;              // 1 = white's first move
  color: 'white' | 'black';
  san: string;
  uci: string;
  fenBefore: string;
  clockSeconds?: number;
  evalBefore: number;       // centipawns, white's point of view (mate = +-MATE)
  evalAfter: number;
  bestUci?: string;
  bestSan?: string;
  winBefore: number;        // mover's win chance 0-100
  winAfter: number;
  classification?: 'inaccuracy' | 'mistake' | 'blunder';
}

const DRAW_CODES = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

/** Lichess' win-chance curve, mover's point of view. */
export function winChance(cp: number): number {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

export function classify(drop: number): MoveRow['classification'] {
  if (drop >= 30) return 'blunder';
  if (drop >= 20) return 'mistake';
  if (drop >= 10) return 'inaccuracy';
  return undefined;
}

export function parseChesscomGame(raw: any, username: string, accountId: string): GameRow | null {
  if (!raw?.pgn) return null;
  const { white, black } = raw;
  let me, opp, color: GameRow['userColor'];
  if (white.username.toLowerCase() === username) [me, opp, color] = [white, black, 'white'];
  else if (black.username.toLowerCase() === username) [me, opp, color] = [black, white, 'black'];
  else return null;
  const code: string = me.result ?? '';
  const result = code === 'win' ? 'win' : DRAW_CODES.has(code) ? 'draw' : 'loss';
  const ecoUrl: string = raw.eco ?? '';
  const platformGameId: string = raw.uuid ?? raw.url;
  return {
    id: `${accountId}:${platformGameId}`,
    accountId,
    platformGameId,
    url: raw.url,
    timeClass: raw.time_class,
    timeControl: raw.time_control,
    rated: !!raw.rated,
    rules: raw.rules,
    endTime: raw.end_time,
    userColor: color,
    userRating: me.rating,
    opponent: opp.username,
    opponentRating: opp.rating,
    result,
    resultDetail: code === 'win' ? opp.result : code,
    eco: /\[ECO "([^"]+)"\]/.exec(raw.pgn)?.[1],
    opening: ecoUrl ? ecoUrl.split('/').pop()!.replaceAll('-', ' ') : undefined,
    pgn: raw.pgn,
  };
}

/** "[%clk 0:02:59.9]" -> 179.9 */
export function parseClock(comment?: string): number | undefined {
  const m = comment && /\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/.exec(comment);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : undefined;
}

/** Fill eval/win/classification for each ply given evals of every position (plies.length + 1). */
export function scorePlies(
  plies: Omit<MoveRow, 'evalBefore' | 'evalAfter' | 'winBefore' | 'winAfter' | 'classification'>[],
  evals: number[],
): MoveRow[] {
  return plies.map((p, i) => {
    const sign = p.color === 'white' ? 1 : -1;
    const winBefore = winChance(sign * evals[i]);
    const winAfter = winChance(sign * evals[i + 1]);
    return {
      ...p,
      evalBefore: evals[i],
      evalAfter: evals[i + 1],
      winBefore: Math.round(winBefore * 10) / 10,
      winAfter: Math.round(winAfter * 10) / 10,
      classification: p.uci === p.bestUci ? undefined : classify(winBefore - winAfter),
    };
  });
}

export const TIME_CLASSES = ['rapid', 'blitz', 'bullet', 'daily'] as const;
export type TimeClass = (typeof TIME_CLASSES)[number];
export type EloConfidence = 'baja' | 'media' | 'alta';
export type EloTrend = 'up' | 'down' | 'flat' | 'insufficient';

export interface EloPoint {
  time: number;       // unix seconds
  rating: number;
}

export interface EloLevel {
  label: string;
  approx: number;
  range: [number, number];
  confidence: EloConfidence;
}

export interface ModalityElo {
  timeClass: TimeClass;
  games: number;
  current: number;
  first: number;
  min: number;
  max: number;
  deltaTotal: number;
  deltaRecent: number;
  recentGames: number;
  trend: EloTrend;
  level: EloLevel;
  points: EloPoint[];
}

const TIME_CLASS_SET = new Set<string>(TIME_CLASSES);
const LEVEL_BANDS: readonly [number, string][] = [
  [600, 'Iniciación'],
  [900, 'Principiante'],
  [1200, 'Aficionado'],
  [1500, 'Intermedio'],
  [1800, 'Intermedio alto'],
  [2100, 'Avanzado'],
];

export function isTimeClass(value?: string): value is TimeClass {
  return !!value && TIME_CLASS_SET.has(value);
}

/** Orientative level label from rating (not a rigid category; pair with confidence in UI). */
export function levelLabel(rating: number): string {
  for (const [limit, label] of LEVEL_BANDS) {
    if (rating < limit) return label;
  }
  return 'Experto';
}

export function eloConfidence(games: number): EloConfidence {
  if (games >= 30) return 'alta';
  if (games >= 10) return 'media';
  return 'baja';
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mean(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** Downsamples chronological Elo points keeping exact endpoints so long histories stay readable. */
export function downsampleElo(points: EloPoint[], maxPoints = 60): EloPoint[] {
  const limit = Math.max(2, Math.floor(maxPoints));
  if (points.length <= limit) return points.slice();
  const out: EloPoint[] = [points[0]];
  const middle = points.slice(1, -1);
  const buckets = limit - 2;
  for (let i = 0; i < buckets; i++) {
    const start = Math.floor((i * middle.length) / buckets);
    const end = Math.floor(((i + 1) * middle.length) / buckets);
    if (end <= start) continue;
    const slice = middle.slice(start, end);
    out.push({
      time: Math.round(mean(slice.map((p) => p.time))),
      rating: Math.round(mean(slice.map((p) => p.rating))),
    });
  }
  out.push(points[points.length - 1]);
  return out;
}

const isRatedStandardEloGame = (g: GameRow): g is GameRow & { timeClass: TimeClass; userRating: number } =>
  isTimeClass(g.timeClass)
  && g.rated !== false
  && (!g.rules || g.rules === 'chess')
  && typeof g.userRating === 'number'
  && Number.isFinite(g.userRating)
  && g.userRating > 0
  && typeof g.endTime === 'number'
  && Number.isFinite(g.endTime);

/** Approximate level and Elo evolution per chess.com time class from stored games. */
export function eloEvolutionByModality(games: GameRow[], maxPoints = 60): Record<TimeClass, ModalityElo | null> {
  const grouped: Record<TimeClass, GameRow[]> = { rapid: [], blitz: [], bullet: [], daily: [] };
  for (const g of games) {
    if (isRatedStandardEloGame(g)) grouped[g.timeClass].push(g);
  }
  const result = {} as Record<TimeClass, ModalityElo | null>;
  for (const timeClass of TIME_CLASSES) {
    const sorted = grouped[timeClass].sort((a, b) => a.endTime - b.endTime || a.id.localeCompare(b.id));
    if (!sorted.length) {
      result[timeClass] = null;
      continue;
    }
    const raw: EloPoint[] = sorted.map((g) => ({ time: g.endTime, rating: g.userRating! }));
    const first = raw[0].rating;
    const current = raw[raw.length - 1].rating;
    let min = first;
    let max = first;
    for (const p of raw) {
      if (p.rating < min) min = p.rating;
      if (p.rating > max) max = p.rating;
    }

    const recent = raw.slice(-30);
    const deltaRecent = current - recent[0].rating;
    let trend: EloTrend = 'insufficient';
    if (recent.length >= 5) {
      const half = Math.floor(recent.length / 2);
      const diff = mean(recent.slice(-half).map((p) => p.rating)) - mean(recent.slice(0, half).map((p) => p.rating));
      trend = diff >= 15 ? 'up' : diff <= -15 ? 'down' : 'flat';
    }

    const levelRatings = raw.slice(-10).map((p) => p.rating).sort((a, b) => a - b);
    const approx = Math.round(median(levelRatings));
    result[timeClass] = {
      timeClass,
      games: raw.length,
      current,
      first,
      min,
      max,
      deltaTotal: current - first,
      deltaRecent,
      recentGames: recent.length,
      trend,
      level: {
        label: levelLabel(approx),
        approx,
        range: [levelRatings[0], levelRatings[levelRatings.length - 1]],
        confidence: eloConfidence(raw.length),
      },
      points: downsampleElo(raw, maxPoints),
    };
  }
  return result;
}

/** Most played valid time class in the last 100 games. */
export function primaryTimeClass(games: GameRow[]): TimeClass | undefined {
  const recent = games.filter(isRatedStandardEloGame).sort((a, b) => b.endTime - a.endTime).slice(0, 100);
  if (!recent.length) return undefined;
  const counts: Record<TimeClass, number> = { rapid: 0, blitz: 0, bullet: 0, daily: 0 };
  for (const g of recent) counts[g.timeClass]++;
  return TIME_CLASSES.reduce<TimeClass | undefined>(
    (best, tc) => (counts[tc] > (best ? counts[best] : 0) ? tc : best),
    undefined,
  );
}

/** Clean Y-axis bounds and ticks for an SVG Elo line chart. */
export function eloChartScale(points: EloPoint[]): { min: number; max: number; ticks: number[] } {
  if (!points.length) return { min: 0, max: 100, ticks: [0, 50, 100] };
  let minR = points[0].rating;
  let maxR = points[0].rating;
  for (const p of points) {
    if (p.rating < minR) minR = p.rating;
    if (p.rating > maxR) maxR = p.rating;
  }
  if (minR === maxR) {
    const low = Math.max(0, Math.floor((minR - 25) / 10) * 10);
    const high = Math.ceil((maxR + 25) / 10) * 10;
    return { min: low, max: high, ticks: [low, Math.round((low + high) / 2), high] };
  }
  const span = maxR - minR;
  const steps = [10, 25, 50, 100, 200, 250, 500];
  const step = steps.find((s) => s * 4 >= span) ?? 500;
  const min = Math.max(0, Math.floor(minR / step) * step);
  const max = Math.ceil(maxR / step) * step;
  const mid = Math.round((min + max) / 2);
  return { min, max, ticks: [min, mid, max] };
}
