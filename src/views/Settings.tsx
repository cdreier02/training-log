import { useEffect, useRef, useState } from 'preact/hooks';
import { Banner, Choice, Head, Icon } from '../components/common';
import { clock, longDate, sincePhrase } from '../lib/dates';
import { unitW } from '../lib/format';
import { applyTheme, device, setDevice } from '../lib/device';
import type { Theme } from '../lib/device';
import { getConfig, getSessions, notify, saveConfig, status } from '../lib/store';
import { sync, syncOn } from '../lib/sync';
import type { DistUnit, WeightUnit } from '../lib/types';
import { applyUpdate, checkForUpdate, isStandalone, updates } from '../pwa';
import { openOverlay, ui } from '../ui';
import type { Overlay } from '../ui';

function syncLine(): string {
  if (!syncOn()) return 'Off';
  if (sync.status === 'syncing') return 'Syncing…';
  if (sync.status === 'offline') return 'Offline. Will sync later.';
  if (sync.status === 'error') return 'Needs attention';
  const d = device();
  return d.lastSyncAt ? 'Synced ' + sincePhrase(d.lastSyncAt) : 'On';
}

function NavRow(p: { label: string; sub?: string; value?: string; to: Overlay }) {
  return (
    <li>
      <button class="row" onClick={() => openOverlay(p.to)}>
        <span class="n">{p.label}{p.sub ? <span class="sub">{p.sub}</span> : null}</span>
        <span class="side-v" style="display:flex;align-items:center;gap:6px">{p.value}<span class="chev">{Icon.chev()}</span></span>
      </button>
    </li>
  );
}

/** Optional, and only used to estimate calories. Saved when the field is left, and synced with the plan. */
function BodyWeight() {
  const stored = getConfig().prefs.bodyWeight;
  const [text, setText] = useState(stored ? String(stored) : '');
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setText(stored ? String(stored) : ''); }, [stored]);
  const commit = () => {
    editing.current = false;
    const v = Math.round(parseFloat(text) * 10) / 10;
    const next = isFinite(v) && v >= 20 && v <= 1000 ? v : undefined;
    if (text.trim() && next == null) { setText(stored ? String(stored) : ''); return; } // not a weight: put back what was there
    if (next !== stored) saveConfig((c) => { if (next) c.prefs.bodyWeight = next; else delete c.prefs.bodyWeight; });
    setText(next ? String(next) : '');
  };
  return (
    <div class="field">
      <label for="p-bw">Body weight, {unitW()}</label>
      <input
        id="p-bw" type="number" inputmode="decimal" min="20" max="1000" step="0.1" value={text} placeholder="Optional" autocomplete="off" enterkeyhint="done"
        onFocus={() => { editing.current = true; }}
        onInput={(e) => setText((e.target as HTMLInputElement).value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      />
      <p class="tiny muted">
        {stored
          ? 'Used to estimate the calories for each session you finish from now on. It’s kept with your log and syncs to your other devices.'
          : 'With this, each session you finish gets an estimate of the calories it burned. Leave it empty and no estimate is made.'}
      </p>
    </div>
  );
}

export function Settings() {
  const d = device(), prefs = getConfig().prefs;
  const [checked, setChecked] = useState('');
  const n = getSessions().length;
  const installed = isStandalone();

  const check = async () => {
    setChecked('');
    const found = await checkForUpdate();
    if (ui.updateReady) return; // it is about to reload, or the reload banner is showing
    setChecked(found === 'found' ? 'A new version is downloading. It will switch over by itself when it’s ready.'
      : found === 'current' ? 'You have the latest version.'
      : found === 'offline' ? 'No connection. The app checks again by itself when you’re back online.'
      : 'This browser can’t keep the app updated in the background. Reload the page to get the latest version.');
  };

  return (
    <>
      <Banner />
      <Head date={n === 1 ? '1 session on this device' : n + ' sessions on this device'} title="Settings" />

      <section class="sect">
        <h2>Your log</h2>
        <ul class="rows">
          <NavRow label="Sync" sub={syncOn() ? d.repo : 'Keep your phone and computer on the same log'} value={syncLine()} to={{ type: 'sync' }} />
          <NavRow label="Backup and export" sub={d.lastBackupAt ? 'Last backup ' + sincePhrase(d.lastBackupAt) : 'Save a copy, or bring one in'} to={{ type: 'backup' }} />
          {!installed ? <NavRow label="Install on this device" sub="Opens from the home screen and works offline" to={{ type: 'install' }} /> : null}
        </ul>
      </section>

      <section class="sect">
        <h2>During a session</h2>
        <div class="field">
          <p class="lab">Rest timer</p>
          <Choice<number> label="Rest timer" value={prefs.restSec} cols="five"
            options={[[0, 'Off'], [60, clock(60)], [90, clock(90)], [120, clock(120)], [180, clock(180)]]}
            onPick={(v) => saveConfig((c) => { c.prefs.restSec = v; })} />
          <p class="tiny muted">Counts up after each set and marks when you’ve rested this long. A lift can have its own setting in Plan.</p>
        </div>
        <div class="field">
          <p class="lab">Screen</p>
          <button type="button" class="tog" aria-pressed={d.keepAwake ? 'true' : 'false'} onClick={() => { setDevice({ keepAwake: !d.keepAwake }); notify(); }}>
            {d.keepAwake ? 'Stays on during a session' : 'Keep the screen on during a session'}
          </button>
        </div>
      </section>

      <section class="sect">
        <h2>Units and look</h2>
        <div class="two" style="gap:10px">
          <div class="field">
            <p class="lab">Weight</p>
            <Choice<WeightUnit> label="Weight unit" value={prefs.unit} options={[['lb', 'lb'], ['kg', 'kg']]} onPick={(v) => saveConfig((c) => { c.prefs.unit = v; })} />
          </div>
          <div class="field">
            <p class="lab">Distance</p>
            <Choice<DistUnit> label="Distance unit" value={prefs.dist} options={[['mi', 'mi'], ['km', 'km']]} onPick={(v) => saveConfig((c) => { c.prefs.dist = v; })} />
          </div>
        </div>
        <p class="tiny muted" style="margin-top:6px">Changing units relabels your numbers. It doesn’t convert them.</p>
        <BodyWeight />
        <div class="field">
          <p class="lab">Theme</p>
          <Choice<Theme> label="Theme" value={d.theme} options={[['system', 'Match phone'], ['light', 'Light'], ['dark', 'Dark']]} onPick={(v) => { setDevice({ theme: v }); applyTheme(); notify(); }} />
        </div>
      </section>

      <section class="sect">
        <h2>Claude</h2>
        <ul class="rows">
          <NavRow label="Feedback on sessions" sub={d.apiKey ? 'Asks Claude directly with your API key' : 'By copy and paste. Can be made one tap.'} to={{ type: 'claude' }} />
        </ul>
      </section>

      <section class="sect">
        <h2>About</h2>
        <p class="small muted" style="margin-top:6px">
          Training Log <span data-testid="version">{__APP_VERSION__}{__BUILD_ID__ ? ' (' + __BUILD_ID__ + ')' : ''}</span>, built {longDate(__BUILD_DATE__)}, {__BUILD_DATE__.slice(0, 4)}. {status.persistent ? 'Your log is stored on this device' + (syncOn() ? ' and in your private repository.' : '.') : 'Storage is blocked in this window.'}
        </p>
        <p class="small muted" style="margin-top:6px">
          New versions install themselves. The app looks for one each time it opens{updates.checkedAt ? ' and last looked ' + sincePhrase(updates.checkedAt) : ''}.
        </p>
        {checked ? <p class="small" role="status" style="margin-top:6px">{checked}</p> : null}
        <div class="bar" style="margin-top:4px">
          {ui.updateReady ? <button class="link" onClick={applyUpdate}>Reload to update</button> : <button class="link" disabled={updates.checking} onClick={() => void check()}>{updates.checking ? 'Checking…' : 'Check for updates'}</button>}
        </div>
      </section>
    </>
  );
}
