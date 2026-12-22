import { NoticeEntrySchema, type NoticeActionKind, type NoticeEntry } from '@rotaris/contracts';
import { redact } from '@rotaris/kernel';
import { guardedRead, replaceDocument } from '@rotaris/platform';

/**
 * PD-NOTIFY-003 — the bell's entries, kept across restarts in the user's machine-local data (`dataLayout(...).notices`), never
 * in a project's store: a store that cannot be opened is one of the things a notice reports.
 *
 * Nothing here throws or answers a failure (clause 5): an unreadable file is an empty list, a failed write leaves the entries in
 * memory, and one log line says so.
 */
export interface NoticeHistory {
  /** What earlier starts left, already closed and stripped of what no longer acts (clauses 2 and 3). */
  load(): readonly NoticeEntry[];
  /** Write this list. A write under way takes the newest list when it ends, so a burst costs two writes and not one each. */
  save(entries: readonly NoticeEntry[]): void;
  /** Nothing is left to write. */
  settled(): Promise<void>;
}

const VERSION = 1;

/** Clause 2: the actions that open something. Every other one acts on the process that raised the notice. */
const OPENS: ReadonlySet<NoticeActionKind> = new Set<NoticeActionKind>(['focus-session', 'open-view', 'open-settings', 'open-library', 'open-hook-review', 'open-project-init']);

/** One entry as a later start lists it: settled, its meter gone, and its action only where it opens something. */
export function fromEarlierStart(entry: NoticeEntry): NoticeEntry {
  const { action, progress: _progress, ...rest } = entry;
  const kept = action !== undefined && OPENS.has(action.action.kind) ? { action: { label: action.label, action: action.action } } : {};
  return { ...rest, ...kept, open: false, earlier: true };
}

export interface NoticeHistoryDeps {
  readonly file: string;
  readonly log: (message: string, level?: 'warn') => void;
  /** ADR-0004's atomic replace; a test passes its own. */
  readonly write?: (file: string, content: string) => Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }>;
}

async function replace(file: string, content: string): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }> {
  const r = await replaceDocument(file, content, { createParent: true });
  return r.ok ? { ok: true } : { ok: false, reason: r.error.detail ?? r.error.headline };
}

export function createNoticeHistory({ file, log, write = replace }: NoticeHistoryDeps): NoticeHistory {
  /** An entry never changes, so each is masked and written out once however often the list is saved. */
  const lines = new WeakMap<NoticeEntry, string>();
  const lineOf = (entry: NoticeEntry): string => {
    const known = lines.get(entry);
    if (known !== undefined) return known;
    const line = JSON.stringify({ ...entry, title: redact(entry.title), message: redact(entry.message), detail: redact(entry.detail) });
    lines.set(entry, line);
    return line;
  };
  let waiting: readonly NoticeEntry[] | null = null;
  let writing: Promise<void> | null = null;
  let failing = false;
  const drain = async (): Promise<void> => {
    while (waiting !== null) {
      const entries = waiting;
      waiting = null;
      const r = await write(file, `{"version":${VERSION},"entries":[\n${entries.map(lineOf).join(',\n')}\n]}\n`)
        .catch((cause: unknown) => ({ ok: false as const, reason: String(cause) }));
      if (!r.ok && !failing) log(`notifications: the history could not be written (${r.reason}); entries stay in memory`, 'warn');
      failing = !r.ok;
    }
    writing = null;
  };
  return {
    load() {
      const read = guardedRead(file, (raw) => {
        const document = JSON.parse(raw) as { readonly version?: unknown; readonly entries?: unknown };
        if (document.version !== VERSION || !Array.isArray(document.entries)) throw new Error(`not a version ${VERSION} notification history`);
        return document.entries as readonly unknown[];
      });
      if (read.state === 'absent') return [];
      if (read.state === 'unreadable') {
        log(`notifications: the history could not be read (${read.reason}); the list starts empty`, 'warn');
        return [];
      }
      const entries = read.value.flatMap((value) => { const e = NoticeEntrySchema.safeParse(value); return e.success ? [fromEarlierStart(e.data)] : []; });
      const dropped = read.value.length - entries.length;
      if (dropped > 0) log(`notifications: ${dropped} of ${read.value.length} history entries could not be read and were left out`, 'warn');
      return entries;
    },
    save(entries) {
      waiting = entries;
      writing ??= drain();
    },
    settled: async () => { while (writing !== null) await writing; },
  };
}
