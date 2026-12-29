// The parts that make this an app rather than a page: the offline service worker
// and its updates, the install prompt, keeping the screen awake mid-session, and
// handing files and text to the rest of the phone.

import { registerSW } from 'virtual:pwa-register';
import { device } from './lib/device';
import { feedback } from './lib/feedback';
import { flushed, getActive, notify, subscribe } from './lib/store';
import { sync } from './lib/sync';
import { canReloadQuietly } from './lib/update';
import type { UpdateSituation } from './lib/update';
import { toast, ui } from './ui';

/* ---------- updates ---------- */

// A new version reaches the phone in three steps. The browser downloads it in the
// background (it looks on launch, when the app comes back to the front, and every
// half hour while it's open). It then waits, because swapping the code under a page
// that is in use would break it. Finally the page reloads onto it: by itself when
// nothing would be lost, or when the person taps Reload. The log is on the device,
// not in the page, so a workout under way is still there after the reload.

let reg: ServiceWorkerRegistration | null = null;
let reloading = false;
let applying = false;
const CHECK_EVERY = 30 * 60_000;
const RELOADED_AT = 'tl:reloaded-at', UPDATED = 'tl:updated';
const BUILD = __APP_VERSION__ + ' ' + __BUILD_ID__ + ' ' + __BUILD_DATE__;

export const updates: { checkedAt: number; checking: boolean } = { checkedAt: 0, checking: false };

const session = {
  get(k: string): string { try { return sessionStorage.getItem(k) ?? ''; } catch { return ''; } },
  set(k: string, v: string): void { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch { /* private window */ } },
};

function situation(): UpdateSituation {
  const ae = document.activeElement;
  // A reload that landed on a different build did its job; only one that changed nothing counts as a failed try.
  const [stamp, from] = session.get(RELOADED_AT).split('|');
  const at = from === BUILD ? +stamp : 0;
  return {
    sheets: ui.stack.length,
    workout: !!getActive(),
    typing: !!ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName),
    busy: sync.status === 'syncing' || feedback.running,
    sinceReload: at ? Date.now() - at : null,
  };
}

async function reloadNow(): Promise<void> {
  if (reloading) return;
  reloading = true;
  try { await flushed(); } catch { /* nothing more can be done for a failed write */ }
  session.set(RELOADED_AT, Date.now() + '|' + BUILD);
  session.set(UPDATED, '1');
  location.reload();
}

/** Switches to the downloaded version and reloads onto it. */
export function applyUpdate(): void {
  applying = true; // asked for by the person, so it goes ahead whatever is open
  switchVersion();
}

/** The last step of an update nobody tapped for. Things may have been opened since it began. */
function finishUpdate(): void {
  if (reloading) return;
  if (applying || canReloadQuietly(situation())) void reloadNow();
  else markReady();
}

function switchVersion(): void {
  const waiting = reg?.waiting;
  if (!waiting) { finishUpdate(); return; }
  waiting.postMessage({ type: 'SKIP_WAITING' }); // the reload follows from 'controllerchange'
  setTimeout(finishUpdate, 4000); // in case the browser never reports the switch
}

function considerUpdate(): void {
  if (!ui.updateReady || reloading) return;
  if (canReloadQuietly(situation())) switchVersion();
}

function markReady(): void {
  if (!ui.updateReady) { ui.updateReady = true; notify(); }
  considerUpdate();
}

/** A downloaded version that is waiting only counts as an update if a version is already running. */
function noticeWaiting(): void {
  if (reg?.waiting && navigator.serviceWorker.controller) markReady();
}

/**
 * Asks the browser to look for a new version right now. 'found' means one is being
 * downloaded or is waiting; it is applied, or the reload banner appears, once ready.
 */
export async function checkForUpdate(): Promise<'unavailable' | 'offline' | 'current' | 'found'> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return 'unavailable';
  if (navigator.onLine === false) return 'offline';
  if (updates.checking) return 'current';
  updates.checking = true;
  try {
    reg = reg ?? (await navigator.serviceWorker.getRegistration()) ?? null;
    if (!reg) return 'unavailable';
    await reg.update();
    updates.checkedAt = Date.now();
    noticeWaiting();
    return reg.installing || reg.waiting ? 'found' : 'current';
  } catch {
    return 'offline'; // the check itself is a network request
  } finally {
    updates.checking = false;
    notify();
  }
}

function initUpdates(): void {
  if (!('serviceWorker' in navigator)) return;
  if (session.get(UPDATED)) {
    session.set(UPDATED, '');
    toast('Updated to the latest version.');
  }
  // Another tab (or this one) switched versions: the code on this page is now the old one.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    finishUpdate();
  });

  registerSW({
    immediate: true,
    onNeedRefresh: markReady,
    onNeedReload: finishUpdate,
    onRegisteredSW(_url, r) {
      if (!r) return;
      reg = r;
      noticeWaiting();
      r.addEventListener('updatefound', () => {
        const sw = r.installing;
        sw?.addEventListener('statechange', () => { if (sw.state === 'installed') noticeWaiting(); });
      });
      void checkForUpdate(); // on launch
    },
  });

  // A phone app can stay open for weeks, so look again whenever it comes back to the front.
  const back = () => { if (document.visibilityState === 'visible') { considerUpdate(); void checkForUpdate(); } };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('pageshow', (e) => { if (e.persisted) back(); });
  window.addEventListener('online', () => void checkForUpdate());
  setInterval(() => { if (document.visibilityState === 'visible' && Date.now() - updates.checkedAt >= CHECK_EVERY) void checkForUpdate(); }, 60_000);
  // An update that had to wait (a sheet was open, a workout was under way) goes in as soon as that's over.
  let queued = false;
  subscribe(() => {
    if (!ui.updateReady || queued) return;
    queued = true;
    setTimeout(() => { queued = false; considerUpdate(); }, 400);
  });
}

/* ---------- install ---------- */

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let installEvent: InstallEvent | null = null;

export const canPromptInstall = (): boolean => !!installEvent;

export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

export type Platform = 'ios' | 'android' | 'desktop';
export function platform(): Platform {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}

export async function promptInstall(): Promise<boolean> {
  if (!installEvent) return false;
  const e = installEvent;
  installEvent = null;
  await e.prompt();
  const choice = await e.userChoice;
  notify();
  return choice.outcome === 'accepted';
}

/* ---------- screen wake lock ---------- */

let lock: WakeLockSentinel | null = null;
let asking = false;

async function syncWakeLock(): Promise<void> {
  const want = device().keepAwake && !!getActive() && document.visibilityState === 'visible';
  if (want && !lock && !asking && 'wakeLock' in navigator) {
    asking = true;
    try {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } catch {
      lock = null; // low battery or not allowed: the screen just follows the phone's own timeout
    }
    asking = false;
  } else if (!want && lock) {
    const l = lock;
    lock = null;
    try { await l.release(); } catch { /* already released */ }
  }
}

/* ---------- handing things to the phone ---------- */

const coarse = () => window.matchMedia('(pointer: coarse)').matches;

/** Saves a file: the share sheet on a phone (so it can go to Files or Drive), a download elsewhere. */
export async function saveFile(name: string, text: string, mime: string): Promise<boolean> {
  const file = new File([text], name, { type: mime });
  if (coarse() && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return true;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false;
      // fall through to a plain download
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return true;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Opens the phone's share sheet with some text. Resolves 'none' where there isn't one. */
export async function shareText(text: string, title: string): Promise<'shared' | 'cancelled' | 'none'> {
  if (!coarse() || !navigator.share) return 'none';
  try {
    await navigator.share({ text, title });
    return 'shared';
  } catch (e) {
    return e instanceof DOMException && e.name === 'AbortError' ? 'cancelled' : 'none';
  }
}

export function initPwa(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as InstallEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => { installEvent = null; notify(); });

  subscribe(() => void syncWakeLock());
  document.addEventListener('visibilitychange', () => void syncWakeLock());

  if (import.meta.env.PROD) initUpdates();
  try { void navigator.storage?.persist?.(); } catch { /* optional */ }
}
