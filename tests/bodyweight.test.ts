import { describe, expect, it } from 'vitest';
import { currentWeight, effortPrefs, readWeighIn, scaleIn, weighInMoment } from '../src/lib/bodyweight';
import type { Scale } from '../src/lib/bodyweight';
import { estimateKcal } from '../src/lib/effort';

const NONE: Scale = { scaleLb: 0, scaleDate: '', scaleAt: 0, weightTypedAt: 0 };
const at = (date: string, time?: string) => weighInMoment({ date, time });
const scale = (lb: number, date: string, time?: string, typedAt = 0): Scale => ({ scaleLb: lb, scaleDate: date, scaleAt: at(date, time), weightTypedAt: typedAt });

describe('which body weight is used', () => {
  it('is the typed one when there is no weigh-in, as before', () => {
    expect(currentWeight({ unit: 'lb', bodyWeight: 180 }, NONE)).toEqual({ value: 180, from: 'typed' });
    expect(currentWeight({ unit: 'lb' }, NONE)).toBeNull();
  });
  it('is the weigh-in when nothing was typed, so it never has to be', () => {
    expect(currentWeight({ unit: 'lb' }, scale(181.4, '2026-03-02', '07:10'))).toEqual({ value: 181.4, from: 'scale', date: '2026-03-02' });
  });
  it('is the weigh-in over a weight typed before this was kept track of', () => {
    expect(currentWeight({ unit: 'lb', bodyWeight: 180 }, scale(181.4, '2026-03-02', '07:10'))?.from).toBe('scale');
  });
  it('is the typed weight when it was typed after the weigh-in', () => {
    const typedAt = at('2026-03-02', '18:00');
    expect(currentWeight({ unit: 'lb', bodyWeight: 179 }, scale(181.4, '2026-03-02', '07:10', typedAt))).toEqual({ value: 179, from: 'typed' });
    // and the next weigh-in takes over again
    expect(currentWeight({ unit: 'lb', bodyWeight: 179 }, scale(180.9, '2026-03-03', '07:05', typedAt))?.value).toBe(180.9);
  });
  it('lets a weight typed on the day of a weigh-in with no time count', () => {
    expect(currentWeight({ unit: 'lb', bodyWeight: 179 }, scale(181.4, '2026-03-02', undefined, at('2026-03-02', '09:00')))?.from).toBe('typed');
  });
  it('goes back to the weigh-in when the typed weight is cleared', () => {
    expect(currentWeight({ unit: 'lb' }, scale(181.4, '2026-03-02', '07:10', at('2026-03-02', '18:00')))?.from).toBe('scale');
  });
  it('converts pounds when the log is in kilograms', () => {
    expect(scaleIn('kg', 181.4)).toBe(82.3);
    expect(currentWeight({ unit: 'kg' }, scale(181.4, '2026-03-02'))?.value).toBe(82.3);
  });
});

describe('calories from the current weight', () => {
  it('uses the weigh-in in the estimate', () => {
    const p = effortPrefs({ unit: 'lb', bodyWeight: 150 }, scale(176.4, '2026-03-02', '07:10'));
    expect(p).toEqual({ unit: 'lb', bodyWeight: 176.4 });
    expect(estimateKcal(60, p)).toBe(280); // 3.5 x 80 kg x 1 hr
  });
  it('makes no estimate when there is no weight at all', () => {
    expect(estimateKcal(60, effortPrefs({ unit: 'lb' }, NONE))).toBeUndefined();
  });
});

describe('what the food log sends is checked', () => {
  it('accepts a weigh-in with or without a time', () => {
    expect(readWeighIn({ date: '2026-03-02', lb: 181.4, time: '07:10' })).toEqual({ date: '2026-03-02', lb: 181.4, time: '07:10' });
    expect(readWeighIn({ date: '2026-03-02', lb: 181.4, time: 'morning' })).toEqual({ date: '2026-03-02', lb: 181.4 });
  });
  it('refuses anything else', () => {
    for (const bad of [null, undefined, 181, {}, { date: 'today', lb: 181 }, { date: '2026-03-02', lb: '181' }, { date: '2026-03-02', lb: 0 }, { date: '2026-03-02', lb: 99999 }, { date: '2026-03-02', lb: NaN }]) {
      expect(readWeighIn(bad)).toBeNull();
    }
  });
  it('places a weigh-in at its time, or at the start of its day', () => {
    expect(new Date(weighInMoment({ date: '2026-03-02', time: '07:10' })).getHours()).toBe(7);
    expect(new Date(weighInMoment({ date: '2026-03-02' })).getHours()).toBe(0);
  });
});
