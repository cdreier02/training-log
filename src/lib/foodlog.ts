// The food log on the same phone, when there is one. It is a separate app at the same
// address, and it publishes a small page (food-log/bridge.html) that this app loads in
// a hidden frame. Two things pass through it: this app says when a workout was
// finished, changed or deleted, so the food log can count what it burned, and it asks
// for the latest weigh-in, so body weight doesn't have to be typed here.
//
// Off unless the food log has been opened on this device (it leaves the key fl:device
// behind). Nothing about food is read, and nothing the food log says is put in the
// synced log: the weigh-in is kept with the device settings only.

import { readWeighIn, weighInMoment } from './bodyweight';
import { todayStr } from './dates';
import { device, setDevice } from './device';
import { allDocs, flushed, notify, subscribe } from './store';

const WAIT_MS = 8000;

let frame: HTMLIFrameElement | null = null;
let ready = false;
let nextId = 1;
const pending = new Map<string, { resolve: (m: Record<string, unknown>) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
const waiting = new Set<() => void>();

/** True if the food log has been used on this device. */
export function foodLogHere(): boolean {
  try {
    return localStorage.getItem('fl:device') !== null;
  } catch {
    return false;
  }
}

function onMessage(e: MessageEvent): void {
  if (e.origin !== location.origin || !frame || e.source !== frame.contentWindow) return;
  const m = e.data as Record<string, unknown> | null;
  if (!m || m.fl !== 1) return;
  if (m.type === 'ready') {
    // Arrives again if the food log updated itself and restarted the page in the frame.
    ready = true;
    for (const go of [...waiting]) go();
    void readWeight();
  } else if (m.type === 'changed') {
    void readWeight();
  } else if (typeof m.id === 'string' && pending.has(m.id)) {
    const p = pending.get(m.id)!;
    pending.delete(m.id);
    clearTimeout(p.timer);
    if (m.ok) p.resolve(m); else p.reject(new Error(typeof m.error === 'string' ? m.error : 'failed'));
  }
}

function load(): void {
  if (frame) return;
  window.addEventListener('message', onMessage);
  frame = document.createElement('iframe');
  frame.hidden = true;
  frame.title = 'Food log connection';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.src = new URL('../food-log/bridge.html', document.baseURI).href;
  document.body.appendChild(frame);
}

/**
 * Sends one request. Waits for the bridge if it is still starting, and gives up after
 * eight seconds with no answer: an older food log can't answer at all, and everything
 * asked here is asked again the next time something changes or the app opens.
 */
function ask(type: string, payload: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const id = 'tl' + nextId++;
    const go = () => {
      waiting.delete(go);
      if (pending.has(id)) frame?.contentWindow?.postMessage({ fl: 1, id, type, ...payload }, location.origin);
    };
    const timer = setTimeout(() => { pending.delete(id); waiting.delete(go); reject(new Error('no answer')); }, WAIT_MS);
    pending.set(id, { resolve, reject, timer });
    if (ready) go(); else waiting.add(go);
  });
}

/** Asks for the latest weigh-in and keeps it on this device if it is new. */
async function readWeight(): Promise<void> {
  try {
    const s = await ask('state', { date: todayStr() });
    const w = readWeighIn(s.weight);
    const d = device();
    if (!w) {
      if (s.weight === null && d.scaleLb) { setDevice({ scaleLb: 0, scaleDate: '', scaleAt: 0 }); notify(); } // every weigh-in was deleted
      return;
    }
    const at = weighInMoment(w);
    if (d.scaleLb !== w.lb || d.scaleDate !== w.date || d.scaleAt !== at) { setDevice({ scaleLb: w.lb, scaleDate: w.date, scaleAt: at }); notify(); }
  } catch {
    // No answer this time. The last weigh-in read is still on the device.
  }
}

/** Everything about finished workouts that the food log could care about, as one string. */
function workoutsMark(): string {
  let out = '';
  const docs = allDocs();
  for (const id in docs) {
    const d = docs[id];
    if (d.type === 'session' || (d.type === 'tombstone' && id !== 'active')) out += id + ':' + d.updatedAt + ';';
  }
  return out;
}

let pokeTimer: ReturnType<typeof setTimeout> | undefined;

/** Call once at startup, after the log has loaded. Does nothing on a device without the food log. */
export function initFoodLog(): void {
  if (!foodLogHere()) return;
  load();
  let mark = workoutsMark();
  // A workout finished, edited, deleted, or arrived from another device: tell the food
  // log, once the change is on disk, since it reads this app's stored log itself.
  subscribe(() => {
    const now = workoutsMark();
    if (now === mark) return;
    mark = now;
    clearTimeout(pokeTimer);
    pokeTimer = setTimeout(() => void flushed().then(() => ask('poke')).catch(() => { /* it looks again by itself when it next opens */ }), 1200);
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void readWeight(); });
}
