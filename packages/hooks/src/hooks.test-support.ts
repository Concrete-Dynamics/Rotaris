import type { HookEntry } from '@rotaris/config';

/** A hook entry with every field set, for the suites of this package; `over` names the ones a case is about. */
export function hook(over: Partial<HookEntry> & { event: HookEntry['event'] }): HookEntry {
  return { id: `${over.source ?? 'global'}:${over.index ?? 0}:${over.event}`, command: 'echo x', name: '', matcher: '', timeoutSeconds: 60, required: false, enabled: true, source: 'global', index: 0, ...over };
}
