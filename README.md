# Training Log

A gym log that knows the weights your gym actually has. You tap the plate the pin is in, not a number pad.

It runs in a browser, installs on a phone like an app, and works with no signal. Your log is stored on the device. Optionally it also syncs to a private GitHub repository of your own, so a phone and a computer stay on the same log.

## Using it

Open the site, then use **Install on this device** to put it on your home screen.

- **Today** starts a routine and walks through it lift by lift: last time's numbers, your cue, a rest timer, and the next set to log.
- **History** charts each lift against the weights available for it, and lists every session. Runs and hikes each have their own chart and bests, and sessions brought in from Strava carry a small label.
- **Plan** is where routines, lifts, and each lift's available weights are set up.
- **Settings** has sync, backup and export, units, body weight, theme, the rest timer, and the version you're running.

### Moving to a new phone

1. Open the site on the phone and install it (**Install on this device**).
2. Tap **Set up sync** and paste a token (see below).

The whole history and the plan arrive on the first sync. A new device never replaces the synced plan with its own empty one, whatever was tapped in Settings before connecting.

### Updates

The installed app keeps itself up to date. It looks for a new version when it opens, when it comes back to the front, and every half hour while it's open. If nothing is open (no sheet, no workout under way) it switches over by itself. Otherwise it shows "A new version is ready" with a Reload link, and switches as soon as you're done. A workout under way is on the device, not in the page, so it is still there after the reload. **Settings → About** shows the version, the build it came from, and **Check for updates**.

### Sync between devices

Sync keeps one file, `training-log.json`, in a private GitHub repository you own. Each device reads it, merges it with what it has (the newest copy of each session wins), and writes it back. Nothing goes to any server but GitHub's, and the file's change history on GitHub is a running backup.

1. Create a private repository named `training-log-data` (once; every device uses the same one).
2. On each device, create a fine-grained personal access token. Repository access: **Only select repositories**, and pick that one. Repository permissions: **Contents: Read and write**. Nothing else.
3. In the app, open **Settings → Sync** and paste the token.

The token is stored only on the device it was pasted into. It is never included in a backup or in the synced file.

### Backup

**Settings → Backup and export** saves the whole log as one JSON file, exports every set as a CSV spreadsheet, and brings a backup back in (either added to what's there, or replacing it).

### Length and calories

When a session is finished the app stores how long it took and, if a body weight is set in Settings, roughly what it burned. Both can be corrected in **Edit session**.

- The length runs from the start to the last set logged, not to when Finish was tapped. If that span isn't between 10 and 150 minutes, it falls back to about 3 minutes a set.
- Calories are 3.5 MET × body weight in kg × hours, an estimate for lifting. With no body weight set, none is stored.
- A workout left open (from an earlier day, or with no set for four hours) offers to finish as of its last set, keep going, or discard.

### With the food log on the same phone

If the food log from the same site has been opened on the device, the two work together, with nothing to set up:

- Body weight comes from the latest weigh-in in the food log, so it doesn't have to be typed. Settings shows the number and the day it is from. A weight typed there is used instead until the next weigh-in. The weigh-in is kept on the device only; it is not put in the synced file.
- A workout that is finished, edited or deleted is passed to the food log, which records what it burned.

The apps talk through a hidden page the food log publishes (`food-log/bridge.html`). On a device without the food log, none of this is loaded and the app behaves as before.

These are in the synced file for other tools to read, such as a calorie log. A session may have `minutes`, `kcal` (a whole number) and `source` (`{ "app": "strava" | "artifact", "id": "..." }` for sessions that came from elsewhere), and a set may have `t`, the time it was logged in milliseconds. All are optional, and older versions of the app read files with or without them.

### Feedback from Claude

Each session report has an **Ask Claude** button. By default it shares or copies the report so it can be pasted into a Claude chat, and the reply can be pasted back to keep with the session. With an Anthropic API key entered in Settings, it asks Claude directly instead.

## Working on it

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

`npm run icons` redraws the app icons from `scripts/make-icons.mjs`.

Pushing to `main` runs the tests, builds, and deploys to GitHub Pages (`.github/workflows/deploy.yml`).

### How it's put together

- **Preact + TypeScript + Vite.** `vite-plugin-pwa` generates the service worker that makes the app work offline and update itself.
- `src/lib/` has no UI in it and is where the tests point:
  - `types.ts` is the data model. Everything stored is a doc with an `id` and an `updatedAt`.
  - `store.ts` holds the docs in memory and writes each change through to IndexedDB (`idb.ts`).
  - `merge.ts` merges two copies of the log: for each id the newer doc wins, and deletions are docs too.
  - `sync.ts` and `github.ts` do the read, merge, write loop against the repository.
  - `backup.ts` reads and writes log files, rebuilding every field so a damaged file can't break the app.
  - `effort.ts` works out a session's length and calories, and spots a workout that was left open.
  - `bodyweight.ts` picks the body weight to estimate with: a typed one or the food log's latest weigh-in. `foodlog.ts` is the connection to the food log on the same device.
  - `update.ts` decides whether a new version may be switched to without asking; `src/pwa.ts` does the checking and switching.
  - `logic.ts` and `format.ts` are the training rules and the wording: today's plan, records, "50s × 10, 10, 9".
- `src/views/` are the four tabs. `src/sheets/` are the full-screen sheets that open over them. `src/ui.ts` tracks which are open and ties them to the browser's back button.
- `src/lib/device.ts` holds what must stay on one device: the sync token, the API key, the theme.

Personal data never belongs in this repository. `private/` is ignored by git for local backups and import files.
