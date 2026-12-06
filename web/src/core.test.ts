import { describe, expect, it } from 'vitest';
import {
  classify,
  downsampleElo,
  eloChartScale,
  eloConfidence,
  eloEvolutionByModality,
  levelLabel,
  parseChesscomGame,
  parseClock,
  primaryTimeClass,
  scorePlies,
  winChance,
  type GameRow,
} from './core';

const raw = (white: string, black: string, rw: string, rb: string) => ({
  uuid: 'u1', url: 'https://www.chess.com/game/live/1', time_class: 'blitz', time_control: '180',
  rated: true, rules: 'chess', end_time: 1700000000,
  white: { username: white, rating: 500, result: rw }, black: { username: black, rating: 510, result: rb },
  eco: 'https://www.chess.com/openings/Italian-Game', pgn: '[ECO "C50"]\n\n1. e4 e5 *',
});

describe('core', () => {
  it('win chance and thresholds match the Python version', () => {
    expect(winChance(0)).toBeCloseTo(50);
    expect(winChance(300)).toBeGreaterThan(75);
    expect(classify(35)).toBe('blunder');
    expect(classify(25)).toBe('mistake');
    expect(classify(5)).toBeUndefined();
  });

  it('parses a chess.com game from either side', () => {
    const w = parseChesscomGame(raw('Player1', 'rival', 'win', 'resigned'), 'player1', 'chesscom:player1')!;
    expect([w.userColor, w.result, w.resultDetail, w.eco, w.opening]).toEqual(['white', 'win', 'resigned', 'C50', 'Italian Game']);
    const b = parseChesscomGame(raw('rival', 'player1', 'agreed', 'agreed'), 'player1', 'chesscom:player1')!;
    expect([b.userColor, b.result]).toEqual(['black', 'draw']);
    expect(parseChesscomGame(raw('a', 'b', 'win', 'lose'), 'player1', 'x')).toBeNull();
  });

  it('reads clocks and scores a blunder', () => {
    expect(parseClock('[%clk 0:02:59.9]')).toBeCloseTo(179.9);
    const base = { gameId: 'g', fenBefore: '', san: 'x' };
    const moves = scorePlies(
      [{ ...base, ply: 1, color: 'white', uci: 'a2a3', bestUci: 'e2e4' }, { ...base, ply: 2, color: 'black', uci: 'e7e5', bestUci: 'e7e5' }],
      [30, -900, -900],
    );
    expect(moves[0].classification).toBe('blunder');
    expect(moves[1].classification).toBeUndefined();
  });
});

const game = (id: string, timeClass: string | undefined, endTime: number, userRating?: number, extra: Partial<GameRow> = {}): GameRow => ({
  id,
  accountId: 'chesscom:test',
  platformGameId: id,
  timeClass,
  rated: true,
  rules: 'chess',
  endTime,
  userColor: 'white',
  userRating,
  result: 'win',
  pgn: '1. e4 e5 *',
  ...extra,
});

describe('elo evolution', () => {
  it('returns null for all modalities when there are no valid games', () => {
    const empty = eloEvolutionByModality([]);
    expect(empty).toEqual({ rapid: null, blitz: null, bullet: null, daily: null });
    expect(primaryTimeClass([])).toBeUndefined();
  });

  it('groups by modality, sorts chronologically, and ignores unrated, variants or missing ratings', () => {
    const games: GameRow[] = [
      game('r2', 'rapid', 2000, 1060),
      game('r1', 'rapid', 1000, 1000),
      game('r-unrated', 'rapid', 1500, 1500, { rated: false }),
      game('r-960', 'rapid', 1600, 1400, { rules: 'chess960' }),
      game('r-norating', 'rapid', 1700, undefined),
      game('r-zero', 'rapid', 1800, 0),
      game('other-tc', 'correspondence', 1900, 1200),
      game('b1', 'blitz', 1100, 820),
      game('u1', 'bullet', 1200, 540),
      game('d1', 'daily', 1300, 1280),
    ];
    const evo = eloEvolutionByModality(games);
    expect(evo.rapid).toMatchObject({
      games: 2,
      first: 1000,
      current: 1060,
      min: 1000,
      max: 1060,
      deltaTotal: 60,
      deltaRecent: 60,
      recentGames: 2,
      trend: 'insufficient',
    });
    expect(evo.rapid!.points).toEqual([
      { time: 1000, rating: 1000 },
      { time: 2000, rating: 1060 },
    ]);
    expect(evo.blitz!.current).toBe(820);
    expect(evo.bullet!.level.label).toBe('Iniciación');
    expect(evo.daily!.level.label).toBe('Intermedio');
  });

  it('detects upward, downward, flat and insufficient trends', () => {
    const up = Array.from({ length: 10 }, (_, i) => game(`u${i}`, 'rapid', i * 100, 900 + i * 12));
    const down = Array.from({ length: 10 }, (_, i) => game(`d${i}`, 'blitz', i * 100, 1100 - i * 12));
    const flat = Array.from({ length: 10 }, (_, i) => game(`f${i}`, 'bullet', i * 100, 1000 + (i % 2 ? 5 : -5)));
    const few = [game('s1', 'daily', 100, 1200), game('s2', 'daily', 200, 1250)];

    const evo = eloEvolutionByModality([...up, ...down, ...flat, ...few]);
    expect(evo.rapid!.trend).toBe('up');
    expect(evo.rapid!.deltaRecent).toBe(108);
    expect(evo.blitz!.trend).toBe('down');
    expect(evo.blitz!.deltaRecent).toBe(-108);
    expect(evo.bullet!.trend).toBe('flat');
    expect(evo.daily!.trend).toBe('insufficient');
  });

  it('computes approximate level from recent median and confidence from sample size', () => {
    expect(levelLabel(450)).toBe('Iniciación');
    expect(levelLabel(750)).toBe('Principiante');
    expect(levelLabel(1050)).toBe('Aficionado');
    expect(levelLabel(1350)).toBe('Intermedio');
    expect(levelLabel(1650)).toBe('Intermedio alto');
    expect(levelLabel(1950)).toBe('Avanzado');
    expect(levelLabel(2200)).toBe('Experto');

    expect(eloConfidence(4)).toBe('baja');
    expect(eloConfidence(10)).toBe('media');
    expect(eloConfidence(30)).toBe('alta');

    // 30 games rising to ~1250 with one outlier at the end; median stays close to 1250.
    const ratings = [
      ...Array.from({ length: 20 }, (_, i) => 1000 + i * 10),
      1240, 1245, 1250, 1250, 1255, 1255, 1260, 1260, 1265, 1340,
    ];
    const games = ratings.map((r, i) => game(`g${i}`, 'rapid', 1000 + i * 60, r));
    const rapid = eloEvolutionByModality(games).rapid!;
    expect(rapid.level).toEqual({
      label: 'Intermedio',
      approx: 1255,
      range: [1240, 1340],
      confidence: 'alta',
    });
  });

  it('downsamples long series preserving exact first and last points', () => {
    const pts = Array.from({ length: 200 }, (_, i) => ({ time: 1000 + i * 10, rating: 800 + i }));
    const sampled = downsampleElo(pts, 40);
    expect(sampled.length).toBeLessThanOrEqual(40);
    expect(sampled[0]).toEqual(pts[0]);
    expect(sampled.at(-1)).toEqual(pts.at(-1));
    for (let i = 1; i < sampled.length; i++) {
      expect(sampled[i].time).toBeGreaterThanOrEqual(sampled[i - 1].time);
    }
    expect(downsampleElo(pts.slice(0, 5), 40)).toEqual(pts.slice(0, 5));
  });

  it('picks the most played valid time class in the last 100 games', () => {
    const older = Array.from({ length: 120 }, (_, i) => game(`old${i}`, 'rapid', i, 1000));
    const recent = Array.from({ length: 60 }, (_, i) => game(`new${i}`, 'blitz', 1000 + i, 950));
    expect(primaryTimeClass([...older, ...recent])).toBe('blitz');
  });

  it('builds clean Y-axis scales including flat series', () => {
    const flat = eloChartScale([{ time: 1, rating: 1000 }, { time: 2, rating: 1000 }]);
    expect(flat.min).toBeLessThan(1000);
    expect(flat.max).toBeGreaterThan(1000);
    expect(flat.ticks).toHaveLength(3);

    const normal = eloChartScale([{ time: 1, rating: 812 }, { time: 2, rating: 895 }]);
    expect(normal.min).toBeLessThanOrEqual(812);
    expect(normal.max).toBeGreaterThanOrEqual(895);
    expect(normal.ticks).toEqual([normal.min, Math.round((normal.min + normal.max) / 2), normal.max]);
  });
});
