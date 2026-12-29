import { describe, expect, it } from 'vitest';
import { estimateKcal, lastSetTime, leftOpen, toKg, withEffort, workoutMinutes } from '../src/lib/effort';
import { effortLine, lengthPhrase, reportText, sessionLength } from '../src/lib/format';
import { buildSession, newActive, outingBests, outingKind, outings } from '../src/lib/logic';
import { canReloadQuietly } from '../src/lib/update';
import type { ActiveDoc, SessionDoc, SetRec } from '../src/lib/types';
import { config, did, PRESS, ROW, session, sets } from './fixtures';

const MIN = 60_000, HOUR = 60 * MIN;
const T0 = Date.parse('2026-03-02T18:00:00.000Z');
/** Sets logged at the given minutes after T0. */
const timed = (w: number, ...at: number[]): SetRec[] => at.map((m) => ({ w, r: 10, t: T0 + m * MIN }));
const iso = (ms: number) => new Date(ms).toISOString();

describe('workoutMinutes', () => {
  it('runs from the start to the last set, not to when Finish was tapped', () => {
    const s = session('2026-03-02', [did(PRESS, timed(30, 4, 8, 12)), did(ROW, timed(70, 30, 41))], { startedAt: iso(T0), endedAt: iso(T0 + 3 * 24 * HOUR) });
    expect(workoutMinutes(s)).toBe(41);
  });
  it('does not trust set times that only cover part of the workout', () => {
    const lifts = [did(PRESS, sets(30, 10, 10, 10)), did(ROW, timed(70, 42, 50, 60))];
    expect(workoutMinutes(session('2026-03-02', lifts, { startedAt: iso(T0), endedAt: iso(T0 + 61 * MIN) }))).toBe(61);
  });
  it('counts from the first set when the workout was opened long before it', () => {
    const s = session('2026-03-02', [did(PRESS, timed(30, 200, 206, 230))], { startedAt: iso(T0), endedAt: iso(T0 + 231 * MIN) });
    expect(workoutMinutes(s)).toBe(33); // 30 between first and last set, plus one set's worth before the first
  });
  it('falls back to about three minutes a set when the span is not believable', () => {
    const quick = session('2026-03-02', [did(PRESS, timed(30, 1, 2, 3))], { startedAt: iso(T0) });
    expect(workoutMinutes(quick)).toBe(9);
    const twoDays = session('2026-03-02', [did(PRESS, timed(30, 5, 9)), did(ROW, timed(70, 1500, 1504))], { startedAt: iso(T0) });
    expect(workoutMinutes(twoDays)).toBe(12);
  });
  it('uses the start and end stamps for a session with no set times, if they describe one visit', () => {
    const lifts = [did(PRESS, sets(30, 10, 10, 9)), did(ROW, sets(70, 8, 8))];
    expect(workoutMinutes(session('2026-03-02', lifts, { startedAt: iso(T0), endedAt: iso(T0 + 52 * MIN) }))).toBe(52);
    expect(workoutMinutes(session('2026-03-02', lifts, { startedAt: iso(T0), endedAt: iso(T0 + 50 * HOUR) }))).toBe(15);
    expect(workoutMinutes(session('2026-03-02', lifts))).toBe(15); // start and end the same
  });
  it('adds a run’s time only when the lifting is being estimated, and uses it alone for a run', () => {
    const run = { mi: 3, min: 28, note: '' };
    expect(workoutMinutes(session('2026-03-02', [did(PRESS, sets(30, 10, 10))], { run }))).toBe(34);
    expect(workoutMinutes(session('2026-03-02', [], { run }))).toBe(28);
    expect(workoutMinutes(session('2026-03-02', [], { run: { mi: 3, min: 0, note: '' } }))).toBeUndefined();
  });
});

describe('estimateKcal', () => {
  it('is 3.5 MET times body weight in kilograms times hours', () => {
    expect(estimateKcal(60, { unit: 'kg', bodyWeight: 80 })).toBe(280);
    expect(estimateKcal(45, { unit: 'kg', bodyWeight: 80 })).toBe(210);
    expect(toKg(176.4, 'lb')).toBeCloseTo(80.01, 1);
    expect(estimateKcal(60, { unit: 'lb', bodyWeight: 176.4 })).toBe(280);
  });
  it('is left out when there is no body weight or no length', () => {
    expect(estimateKcal(60, { unit: 'lb' })).toBeUndefined();
    expect(estimateKcal(undefined, { unit: 'kg', bodyWeight: 80 })).toBeUndefined();
  });
});

describe('withEffort', () => {
  const s = session('2026-03-02', [did(PRESS, timed(30, 5, 20, 45))], { startedAt: iso(T0), endedAt: iso(T0 + 46 * MIN) });
  it('stores the length, and the calories only when a body weight is set', () => {
    expect(withEffort(s, { unit: 'kg' })).toMatchObject({ minutes: 45 });
    expect(withEffort(s, { unit: 'kg' }).kcal).toBeUndefined();
    expect(withEffort(s, { unit: 'kg', bodyWeight: 80 })).toMatchObject({ minutes: 45, kcal: 210 });
  });
  it('does not put a lifting estimate on a session that is only a run', () => {
    const run = withEffort(session('2026-03-02', [], { run: { mi: 3, min: 28, note: '' } }), { unit: 'kg', bodyWeight: 80 });
    expect(run.minutes).toBe(28);
    expect(run.kcal).toBeUndefined();
  });
});

describe('how length and calories are worded', () => {
  it('prefers the stored length and marks calories as an estimate', () => {
    const s = session('2026-03-02', [did(PRESS, sets(30, 10))], { minutes: 65, kcal: 303 });
    expect(sessionLength(s)).toBe(65);
    expect(lengthPhrase(65)).toBe('1 hr 5 min');
    expect(lengthPhrase(45)).toBe('45 min');
    expect(effortLine(s)).toBe('Length: 1 hr 5 min. About 303 cal (an estimate).');
    expect(reportText(s).split('\n').pop()).toBe('Length: 1 hr 5 min. About 303 cal (an estimate).');
  });
  it('says nothing when neither is known', () => {
    const s = session('2026-03-02', [did(PRESS, sets(30, 10))]);
    expect(effortLine(s)).toBe('');
    expect(reportText(s)).not.toMatch(/Length|cal/);
  });
});

describe('a workout left open', () => {
  const start = Date.parse('2026-03-02T18:00:00');
  const open = (over: Partial<ActiveDoc> = {}): ActiveDoc => ({ ...newActive(config().routines[0], config(), [], '2026-03-02', start), ...over });
  const withSets = (...at: number[]) => { const A = open(); A.lifts[0].sets = at.map((m) => ({ w: 30, r: 10, t: start + m * MIN })); A.lastSetAt = start + at[at.length - 1] * MIN; return A; };

  it('is not flagged while sets are still coming, even past midnight', () => {
    const A = withSets(10, 340, 370); // last set at 12:10 am
    expect(leftOpen(A, '2026-03-02', start + 30 * MIN)).toBe(false);
    expect(leftOpen(A, '2026-03-03', start + 375 * MIN)).toBe(false);
  });
  it('is flagged after four quiet hours on the same day, or one quiet hour once the day has changed', () => {
    const A = withSets(10, 20);
    expect(leftOpen(A, '2026-03-02', start + 20 * MIN + 3 * HOUR)).toBe(false);
    expect(leftOpen(A, '2026-03-02', start + 20 * MIN + 4 * HOUR)).toBe(true);
    expect(leftOpen(A, '2026-03-03', start + 20 * MIN + 30 * MIN)).toBe(false);
    expect(leftOpen(A, '2026-03-03', start + 14 * HOUR)).toBe(true);
    expect(leftOpen(open(), '2026-03-05', start + 70 * HOUR)).toBe(true); // started, never logged
  });
  it('stops asking once the person chooses to keep going, until it goes quiet again', () => {
    const now = start + 3 * 24 * HOUR;
    const A = { ...withSets(10, 20), resumedAt: now };
    expect(leftOpen(A, '2026-03-05', now + 5 * MIN)).toBe(false);
    expect(leftOpen(A, '2026-03-05', now + 2 * HOUR)).toBe(true);
  });
  it('finishes as of the last set: that day, that end time, and a length from the sets', () => {
    const A = withSets(6, 15, 38);
    const now = start + 3 * 24 * HOUR;
    const end = lastSetTime(A)!;
    expect(end).toBe(start + 38 * MIN);
    const s = withEffort(buildSession(A, now, end), { unit: 'kg', bodyWeight: 80 });
    expect(s.date).toBe('2026-03-02');
    expect(Date.parse(s.endedAt)).toBe(start + 38 * MIN);
    expect(s.minutes).toBe(38);
    expect(s.kcal).toBe(177);
    expect(s.lifts[0].sets.every((x) => typeof x.t === 'number')).toBe(true);
    expect(lastSetTime(open())).toBeNull();
  });
  it('gets a believable length even when Finish is tapped days later', () => {
    const s = withEffort(buildSession(withSets(6, 15, 38), start + 3 * 24 * HOUR), { unit: 'kg' });
    expect(s.minutes).toBe(38);
  });
});

describe('runs and hikes', () => {
  const out = (date: string, name: string, mi: number, min: number, strava = ''): SessionDoc =>
    session(date, [], { id: (strava ? 'strava_' : 's_') + date.replace(/-/g, ''), routineId: '', routineName: name, run: { mi, min, note: '' }, ...(strava ? { source: { app: 'strava' as const, id: strava } } : {}) });
  const list = [
    out('2026-03-01', 'Run', 3, 27),
    out('2026-03-04', 'Hike', 9.5, 260, '700001'),
    out('2026-03-07', 'Run', 5, 49, '700002'),
    out('2026-03-09', 'Run', 0.5, 3.5),
    session('2026-03-10', [did(PRESS, sets(30, 10))], { run: { mi: 1, min: 10, note: 'warm up' } }),
  ];
  it('tells a hike from a run by the session’s name', () => {
    expect(list.map(outingKind)).toEqual(['run', 'hike', 'run', 'run', 'run']);
    expect(outingKind(session('2026-03-11', [did(PRESS, sets(30, 10))]))).toBeNull();
    expect(outings(list, 'hike').map((s) => s.date)).toEqual(['2026-03-04']);
  });
  it('keeps hikes out of the running records, and short sprints out of the pace record', () => {
    const best = outingBests(outings(list, 'run'));
    expect(best.longest?.date).toBe('2026-03-07'); // 5, not the 9.5 hike
    expect(best.fastest?.date).toBe('2026-03-01'); // 9:00 a unit; the half-unit dash at 7:00 doesn't count
    expect(outingBests(outings(list, 'hike')).longest?.date).toBe('2026-03-04');
    expect(outingBests([])).toEqual({ longest: null, fastest: null });
  });
});

describe('canReloadQuietly', () => {
  const idle = { sheets: 0, workout: false, typing: false, busy: false, sinceReload: null };
  it('reloads by itself only when nothing would be lost or interrupted', () => {
    expect(canReloadQuietly(idle)).toBe(true);
    expect(canReloadQuietly({ ...idle, sheets: 1 })).toBe(false);
    expect(canReloadQuietly({ ...idle, workout: true })).toBe(false);
    expect(canReloadQuietly({ ...idle, typing: true })).toBe(false);
    expect(canReloadQuietly({ ...idle, busy: true })).toBe(false);
  });
  it('will not reload twice in a row if an update does not take', () => {
    expect(canReloadQuietly({ ...idle, sinceReload: 5_000 })).toBe(false);
    expect(canReloadQuietly({ ...idle, sinceReload: 40 * MIN })).toBe(true);
  });
});
