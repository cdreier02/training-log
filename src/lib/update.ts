// The one decision in updating that is worth testing on its own: whether a new
// version may be switched to without asking.

/** What decides between reloading quietly and asking first. */
export interface UpdateSituation {
  sheets: number;
  workout: boolean;
  typing: boolean;
  busy: boolean;
  /** Milliseconds since this page last reloaded itself for an update, or null if it hasn't. */
  sinceReload: number | null;
}

/** True when reloading right now would lose nothing and interrupt nothing. */
export function canReloadQuietly(x: UpdateSituation): boolean {
  if (x.sheets > 0 || x.workout || x.typing || x.busy) return false;
  return x.sinceReload == null || x.sinceReload > 30 * 60_000; // never reload in a loop if an update won't take
}
