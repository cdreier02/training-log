// The body weight used to estimate calories. It can come from two places: a number
// typed in Settings (kept with the plan, as before), or the latest weigh-in in the
// food log on the same phone, so that nobody has to type a weight they have already
// stepped on a scale for. Whichever is more recent is used.

import { toDate } from './dates';
import type { Prefs, WeightUnit } from './types';

const LB_PER_KG = 2.2046226218;

/** The weigh-in as the food log reports it. */
export interface WeighIn {
  date: string;
  lb: number;
  /** "HH:MM" on that day, when the scale recorded it. */
  time?: string;
}

/** What this device remembers of it (see device.ts). */
export interface Scale {
  scaleLb: number;
  scaleDate: string;
  scaleAt: number;
  weightTypedAt: number;
}

export interface BodyWeight {
  /** In the unit the log is set to, to one decimal. */
  value: number;
  from: 'scale' | 'typed';
  /** The day of the weigh-in, when that is where it came from. */
  date?: string;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/**
 * The moment a weigh-in was taken, in milliseconds. One with no time counts from the
 * start of its day, so a weight typed later that same day is not ignored.
 */
export function weighInMoment(w: Pick<WeighIn, 'date' | 'time'>): number {
  const d = toDate(w.date);
  const m = /^(\d\d):(\d\d)$/.exec(w.time ?? '');
  if (m) d.setHours(+m[1], +m[2], 0, 0);
  return d.getTime();
}

/** Checks what the food log sent before it is believed. Null if it isn't a usable weigh-in. */
export function readWeighIn(v: unknown): WeighIn | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(o.date)) return null;
  if (typeof o.lb !== 'number' || !isFinite(o.lb) || o.lb < 44 || o.lb > 2200) return null; // the same range Settings accepts, in pounds
  return { date: o.date, lb: o.lb, ...(typeof o.time === 'string' && /^\d\d:\d\d$/.test(o.time) ? { time: o.time } : {}) };
}

export function scaleIn(unit: WeightUnit, lb: number): number {
  return round1(unit === 'kg' ? lb / LB_PER_KG : lb);
}

/**
 * The weight to use. The weigh-in wins unless a weight was typed after it was taken;
 * a typed weight from before this version has no time on it, so any weigh-in replaces it.
 */
export function currentWeight(prefs: Pick<Prefs, 'unit' | 'bodyWeight'>, scale: Scale): BodyWeight | null {
  const typed = prefs.bodyWeight;
  const hasScale = scale.scaleLb > 0 && !!scale.scaleDate;
  if (hasScale && !(typed && scale.weightTypedAt > scale.scaleAt)) return { value: scaleIn(prefs.unit, scale.scaleLb), from: 'scale', date: scale.scaleDate };
  return typed ? { value: typed, from: 'typed' } : null;
}

/** The prefs to estimate calories with: the same, with the weight that is current. */
export function effortPrefs(prefs: Pick<Prefs, 'unit' | 'bodyWeight'>, scale: Scale): Pick<Prefs, 'unit' | 'bodyWeight'> {
  const w = currentWeight(prefs, scale);
  return w ? { unit: prefs.unit, bodyWeight: w.value } : { unit: prefs.unit };
}
