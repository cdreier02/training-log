// How long a workout took and roughly what it burned, worked out from the log
// itself. A separate calorie log reads these two numbers from the synced file,
// so they are stored on the session rather than recomputed each time it's shown.

import type { ActiveDoc, Prefs, SessionDoc, SessionLift, WeightUnit } from './types';

/** A workout shorter or longer than this (minutes) is taken as a clock that can't be trusted. */
const MIN_SPAN = 10, MAX_SPAN = 150;
/** What one set costs in time, rest included, when there is no trustworthy clock. */
export const MIN_PER_SET = 3;
/** Resistance training, general: 3.5 times resting energy use. */
export const LIFTING_MET = 3.5;
const LB_PER_KG = 2.2046226218;

const MINUTE = 60_000, HOUR = 60 * MINUTE;

function setTimes(lifts: ReadonlyArray<Pick<SessionLift, 'sets'>>): number[] {
  const out: number[] = [];
  for (const l of lifts) for (const s of l.sets) if (s.t) out.push(s.t);
  return out.sort((a, b) => a - b);
}

const plausible = (min: number): boolean => min >= MIN_SPAN && min <= MAX_SPAN;

/**
 * Minutes the workout took. The times the sets were logged are the best evidence:
 * the end is the last set, not the moment Finish was tapped, which can be days
 * later. Without set times the start and end stamps are used if they describe one
 * gym visit. Failing both, about three minutes a set. Undefined when there is
 * nothing to go on.
 */
export function workoutMinutes(s: Pick<SessionDoc, 'startedAt' | 'endedAt' | 'lifts' | 'run'>): number | undefined {
  const nSets = s.lifts.reduce((t, l) => t + l.sets.length, 0);
  const runMin = s.run?.min ? s.run.min : 0;
  if (!nSets) return runMin ? Math.round(runMin) : undefined;

  const start = Date.parse(s.startedAt);
  const times = setTimes(s.lifts);
  // Only if every set has a time: a workout begun on an older version of the app has them
  // for its later sets alone, and would come out far too short.
  if (times.length === nSets) {
    const first = times[0], last = times[times.length - 1];
    // Started in the app long before the first set (opened at home, lifted later): count from the first set.
    const from = isFinite(start) && first - start >= 0 && first - start <= 30 * MINUTE ? start : first - MIN_PER_SET * MINUTE;
    const span = Math.round((last - from) / MINUTE);
    if (plausible(span)) return span;
  } else {
    const span = Math.round((Date.parse(s.endedAt) - start) / MINUTE);
    if (plausible(span)) return span;
  }
  return Math.round(nSets * MIN_PER_SET + runMin);
}

export function toKg(weight: number, unit: WeightUnit): number {
  return unit === 'kg' ? weight : weight / LB_PER_KG;
}

/** Estimated calories for a lifting workout of this length, or undefined without a body weight. */
export function estimateKcal(minutes: number | undefined, prefs: Pick<Prefs, 'unit' | 'bodyWeight'>): number | undefined {
  if (!minutes || !prefs.bodyWeight) return undefined;
  const kcal = Math.round(LIFTING_MET * toKg(prefs.bodyWeight, prefs.unit) * (minutes / 60));
  return kcal >= 1 ? kcal : undefined;
}

/**
 * Fills in a session's length and calories as it is filed. Calories are only
 * estimated for sessions with lifting in them: the figure used is for lifting,
 * and would badly undercount a run.
 */
export function withEffort(s: SessionDoc, prefs: Pick<Prefs, 'unit' | 'bodyWeight'>): SessionDoc {
  const out = { ...s };
  const minutes = workoutMinutes(s);
  if (minutes) out.minutes = minutes; else delete out.minutes;
  const kcal = s.lifts.length ? estimateKcal(minutes, prefs) : undefined;
  if (kcal) out.kcal = kcal; else delete out.kcal;
  return out;
}

/* ---------- a workout that was left open ---------- */

/** When anything last happened in the workout under way: its newest set, or its start. */
export function lastActivity(A: Pick<ActiveDoc, 'startedAt' | 'lastSetAt' | 'lifts' | 'resumedAt'>): number {
  const times = setTimes(A.lifts);
  return Math.max(Date.parse(A.startedAt) || 0, A.lastSetAt ?? 0, times.length ? times[times.length - 1] : 0, A.resumedAt ?? 0);
}

/** When the last set was logged, or null if none was (or it was before set times were kept). */
export function lastSetTime(A: Pick<ActiveDoc, 'lastSetAt' | 'lifts'>): number | null {
  const times = setTimes(A.lifts);
  const t = Math.max(A.lastSetAt ?? 0, times.length ? times[times.length - 1] : 0);
  return t > 0 && A.lifts.some((l) => l.sets.length) ? t : null;
}

/**
 * True when the workout under way looks forgotten rather than in progress: nothing
 * logged for four hours, or it belongs to an earlier day and has been quiet for an
 * hour (so a late session that runs past midnight isn't interrupted).
 */
export function leftOpen(A: Pick<ActiveDoc, 'date' | 'startedAt' | 'lastSetAt' | 'lifts' | 'resumedAt'>, today: string, now: number): boolean {
  const idle = now - lastActivity(A);
  return idle >= 4 * HOUR || (A.date < today && idle >= HOUR);
}
