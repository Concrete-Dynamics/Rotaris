import {
  CONTRACT_SCHEMA_VERSION, NOTICE_ENTRIES_PER_PROJECT, NOTICE_ENTRY_DAYS,
  type AcknowledgementKind, type AcknowledgementPublish, type Notice, type NoticeAction, type NoticeEntry, type NoticeSeverity,
} from '@rotaris/contracts';
import type { NoticeHistory } from './notice-history.js';

/**
 * PD-NOTIFY-002 (ADR-0049 as amended 2026-12-21) — the ONE notice store of the application process: the ordered list of every
 * notice published, which each main window's bell shows its own project's part of.
 *
 * REQ-NOTIFY-025: the store belongs to main, not to a window. Clause 2: a publication replaces nothing. REQ-NOTIFY-033 /
 * ADR-0049 decision 2: publications, changes and removals are ONE serialised chain applied in acceptance order.
 * REQ-NOTIFY-268 / ADR-0049 decision 3: a `warning` or `error` notice is RECORDED before it is shown — into the session's
 * timeline where a session applies, else the application diagnostics.
 *
 * Clause 7: an error is `open` from its publication. One that states a lasting `condition` is settled by `resolve` alone, which
 * the finder of the condition calls; any other also when the user closes its acknowledgement, removes it, or starts a run in
 * its session.
 *
 * REQ-NOTIFY-003 / ADR-0049 decision 5: exactly two publishing entry points. `report` raises a notice — an entry, announced
 * once as an acknowledgement (clause 5). `acknowledge` raises a transient and nothing else, and its shape has no place for an
 * action or a severity: an event needing either cannot be acknowledged away.
 */
export interface NoticeRecord {
  readonly noticeId: number;
  readonly severity: 'warning' | 'error';
  readonly title: string;
  readonly message: string;
  readonly detail: string;
  /** The session whose timeline takes the entry — the notice's own, else the focused run's; never empty here. */
  readonly sessionId: string;
}

/** What changed, for the windows (channel 4): each is sent the entries of its own project and those of none. */
export interface NoticeChange {
  readonly entries: readonly NoticeEntry[];
  readonly removed: readonly number[];
  readonly withdraw: readonly number[];
}

/** Clause 5: where a notice was announced — a window of its own project, another one, or none because no window stood. */
export type AnnouncedIn = 'own' | 'elsewhere' | 'nowhere';

export interface NoticeStoreDeps {
  readonly publish: (change: NoticeChange) => void;
  /** Clause 5: show the entry's acknowledgement in one window, and answer where. */
  readonly announce: (entry: NoticeEntry) => AnnouncedIn;
  /** Channel 8 for a transient that announces no notice. */
  readonly pushAcknowledgement: (a: AcknowledgementPublish) => void;
  /** REQ-NOTIFY-268: write the entry to the session's timeline; false where it could not be written. */
  readonly record: (entry: NoticeRecord) => Promise<boolean>;
  /** The application diagnostics — main's log (the diagnostics store of REQ-STARTUP-130ff is not built; ADR-0049's note says so). */
  readonly log: (line: string) => void;
  /** REQ-NOTIFY-028: the session the main window follows, or null. */
  readonly focusedSession: () => string | null;
  /** The project of a notice that names none: its session's where that is known, else the one in front of the user; null for none. */
  readonly projectOf: (sessionId: string) => string | null;
  /** The wall clock, ISO 8601 UTC. */
  readonly now: () => string;
  /** PD-NOTIFY-003: the entries of earlier starts, and where this start's are kept. Absent, the list lives as long as the process. */
  readonly history?: Pick<NoticeHistory, 'load' | 'save' | 'settled'>;
}

export interface ReportInput {
  readonly severity: NoticeSeverity;
  readonly title: string;
  readonly message?: string;
  readonly detail?: string;
  /** REQ-NOTIFY-023's field. Every entry of the bell can be removed, so nothing here reads it. */
  readonly persistent?: boolean;
  readonly action?: { readonly label: string; readonly action: NoticeAction } | undefined;
  /** REQ-NOTIFY-043: the optional meter, a whole percent; only the update's download face sets it (R-117). */
  readonly progress?: number;
  /** REQ-NOTIFY-028: empty or absent means the focused run. */
  readonly sessionId?: string;
  /** PD-NOTIFY-002 clause 4: the project it belongs to; null for the application's own; absent, `projectOf` decides. */
  readonly project?: string | null;
  /** Clause 7: it states a lasting condition, which its finder ends with `resolve`. */
  readonly condition?: boolean;
  /** Absent, it is announced (clause 5). False for a change the bell alone shows (PD-SHELL-005 revision 4). */
  readonly announce?: boolean;
  /** REQ-NOTIFY-224: once per key within this application session. */
  readonly key?: string;
}

/**
 * REQ-SHELL-118 / REQ-STARTUP-118 — what an update in place may change. Everything but the identity and the session:
 * the notice keeps its `id`, so the bell redraws the same entry. `action: null` removes
 * the action; absent keeps it.
 */
export interface NoticePatch {
  readonly severity?: NoticeSeverity;
  readonly title?: string;
  readonly message?: string;
  readonly detail?: string;
  readonly persistent?: boolean;
  readonly action?: Notice['action'] | null;
  /** REQ-NOTIFY-043's meter (R-117): a whole percent; `null` removes it, absent keeps it. */
  readonly progress?: number | null;
}

/** One entry by its identifier, or every entry a rule names, read when the change is applied: a publication accepted before it is met. */
export type WhichEntries = number | ((entry: NoticeEntry) => boolean);

export interface NoticeStore {
  /**
   * Publish a notice. Resolves once applied; `shown` is false for a key already published. A repeat of an entry not yet settled
   * raises that entry's count and answers its identifier (clause 10).
   */
  report(input: ReportInput): Promise<{ readonly id: number; readonly shown: boolean }>;
  /**
   * REQ-SHELL-118: change an entry IN PLACE — the update's offer, its progress, the failure it becomes. False, and nothing
   * drawn, when the entry was removed. `announce` shows it as a publication does: unread, on top, acknowledged. A patch that
   * raises the severity to `warning` or `error`, or renames a notice at that severity, is recorded first (REQ-NOTIFY-268).
   */
  update(noticeId: number, patch: NoticePatch, announce?: boolean): Promise<boolean>;
  /** A transient only (REQ-NOTIFY-003's "any other event"); no action, no severity, no record. */
  acknowledge(kind: AcknowledgementKind, title: string, body?: string): void;
  /** Clause 7: the condition the entry states has ended. */
  resolve(which: WhichEntries): Promise<void>;
  /** Clause 7: the user closed the entry's acknowledgement, or the product showed them what it was about. */
  close(which: WhichEntries): Promise<void>;
  /** Clause 9: the entries leave the list. */
  remove(noticeIds: readonly number[]): Promise<void>;
  /** Clause 8: a panel closed over these entries. */
  read(noticeIds: readonly number[]): Promise<void>;
  /** Clause 11 with REQ-NOTIFY-029/058: a run of the session started. */
  clearForRunStart(sessionId: string): Promise<void>;
  /**
   * A window that can show acknowledgements stands, holding `project`: announce what no window could, and withdraw from other
   * windows what was announced there because none held this project.
   */
  windowReady(holds: (project: string) => boolean): Promise<void>;
  /** Every entry, newest first, as of the last applied change. */
  entries(): readonly NoticeEntry[];
  /** One entry, or null once it is removed. */
  entry(noticeId: number): NoticeEntry | null;
  /** The last identifier handed out (verification and logs). */
  lastId(): number;
  /** Everything applied so far has been applied. */
  settled(): Promise<void>;
  /** Everything applied so far is in the history as well, for the quit. */
  kept(): Promise<void>;
}

const DAY_MS = 86_400_000;

/** Clause 10's "not yet settled": an open one, or a notice nothing settles that the user has not read. */
const unsettled = (e: NoticeEntry): boolean => e.open || (e.severity !== 'error' && !e.condition && !e.read);

/**
 * PD-NOTIFY-003 clause 1: the entries to drop — past 30 days, then past 200 in one project, the read ones first and the oldest
 * of them first. A condition still holding stays.
 */
export function expired(entries: readonly NoticeEntry[], now: string): readonly number[] {
  const holding = (e: NoticeEntry): boolean => e.condition && e.open;
  const oldest = Date.parse(now) - NOTICE_ENTRY_DAYS * DAY_MS;
  const gone = new Set(entries.filter((e) => !holding(e) && Date.parse(e.at) < oldest).map((e) => e.id));
  const projects = new Map<string | null, NoticeEntry[]>();
  for (const e of entries) if (!gone.has(e.id)) projects.set(e.project, [...(projects.get(e.project) ?? []), e]);
  for (const held of projects.values()) {
    const over = held.length - NOTICE_ENTRIES_PER_PROJECT;
    if (over <= 0) continue;
    const order = held.filter((e) => !holding(e)).sort((a, b) => Number(b.read) - Number(a.read) || a.rank - b.rank);
    for (const e of order.slice(0, over)) gone.add(e.id);
  }
  return [...gone];
}

/**
 * PD-NOTIFY-003 clause 3: this start says again what an earlier one said, so the earlier entry gives way to it: a condition
 * found again, or the same words the user has not read yet. Anything else happened then and stays listed.
 */
const saidAgain = (earlier: NoticeEntry, now: NoticeEntry): boolean =>
  earlier.earlier && now.sessionId === '' && earlier.sessionId === '' && earlier.severity === now.severity && earlier.title === now.title && earlier.project === now.project
  && ((earlier.condition && now.condition) || (!earlier.read && earlier.message === now.message && earlier.detail === now.detail));

export function createNoticeStore(deps: NoticeStoreDeps): NoticeStore {
  let seq = 0;
  let rank = 0;
  const list = new Map<number, NoticeEntry>();
  const publishedKeys = new Set<string>();
  /** Announced in no window yet, and announced in a window of another project. */
  const unannounced = new Set<number>();
  const elsewhere = new Set<number>();
  // ADR-0049 decision 2: a single promise chain; every mutation is enqueued in acceptance order.
  let chain: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(step: () => T | Promise<T>): Promise<T> => {
    const next = chain.then(step, step);
    chain = next.then(() => undefined, () => undefined);
    return next;
  };
  void enqueue(() => {
    const kept = deps.history?.load() ?? [];
    for (const e of kept) list.set(e.id, e);
    for (const id of expired(kept, deps.now())) list.delete(id);
    seq = Math.max(0, ...kept.map((e) => e.id));
    rank = Math.max(0, ...kept.map((e) => e.rank));
  });
  const forget = (id: number): void => { list.delete(id); unannounced.delete(id); elsewhere.delete(id); };
  /** Store the changed entries, drop what the bounds drop, and tell the windows once. */
  const apply = (changed: readonly NoticeEntry[], withdraw: readonly number[] = [], removed: readonly number[] = []): void => {
    for (const e of changed) list.set(e.id, e);
    const dropped = [...removed, ...expired([...list.values()], deps.now())];
    for (const id of dropped) forget(id);
    for (const id of withdraw) { unannounced.delete(id); elsewhere.delete(id); }
    const entries = changed.filter((e) => list.has(e.id));
    if (entries.length + dropped.length + withdraw.length === 0) return;
    deps.publish({ entries, removed: dropped, withdraw: [...new Set([...withdraw, ...dropped])] });
    if (entries.length + dropped.length > 0) deps.history?.save([...list.values()]);
  };
  const named = (which: WhichEntries): readonly NoticeEntry[] => [...list.values()].filter((e) => (typeof which === 'number' ? e.id === which : which(e)));
  const announce = (id: number): void => {
    const entry = list.get(id);
    if (entry === undefined) return;
    unannounced.delete(id);
    elsewhere.delete(id);
    const where = deps.announce(entry);
    if (where === 'nowhere') unannounced.add(id);
    if (where === 'elsewhere') elsewhere.add(id);
  };
  // REQ-NOTIFY-268: record BEFORE it is shown. The notice's session, else the focused run's; neither → the diagnostics.
  const record = async (notice: Notice): Promise<void> => {
    if (notice.severity !== 'warning' && notice.severity !== 'error') return;
    const sessionId = notice.sessionId !== '' ? notice.sessionId : (deps.focusedSession() ?? '');
    let recorded = false;
    if (sessionId !== '') recorded = await deps.record({ noticeId: notice.id, severity: notice.severity, title: notice.title, message: notice.message, detail: notice.detail, sessionId }).catch(() => false);
    if (!recorded) deps.log(`diagnostics: notice #${notice.id} ${notice.severity} "${notice.title}"${notice.message ? ` — ${notice.message}` : ''}${notice.detail ? `\n${notice.detail}` : ''}${sessionId === '' ? ' (no session applies)' : ` (session ${sessionId}: the timeline refused the entry)`}`);
  };

  return {
    report(input) {
      const sessionId = input.sessionId ?? '';
      // Read now and not in the chain: "the project in front of the user" is the one at the publication.
      const project = input.project !== undefined ? input.project : deps.projectOf(sessionId);
      return enqueue(async () => {
        if (input.key !== undefined) {
          if (publishedKeys.has(input.key)) return { id: seq, shown: false };
          publishedKeys.add(input.key);
        }
        const repeated = [...list.values()].find((e) => !e.earlier && unsettled(e) && e.severity === input.severity && e.title === input.title && e.project === project && e.sessionId === sessionId);
        const condition = input.condition ?? false;
        const entry: NoticeEntry = {
          id: repeated?.id ?? ++seq, severity: input.severity, title: input.title, message: input.message ?? '', detail: input.detail ?? '',
          persistent: input.persistent ?? true, sessionId, project,
          ...(input.action === undefined ? {} : { action: input.action }),
          ...(input.progress === undefined ? {} : { progress: input.progress }),
          rank: ++rank, at: deps.now(), count: (repeated?.count ?? 0) + 1, read: false,
          open: condition || input.severity === 'error', condition, resolvedAt: null, earlier: false,
        };
        await record(entry);
        apply([entry], [], [...list.values()].filter((e) => saidAgain(e, entry)).map((e) => e.id));
        if (input.announce !== false) announce(entry.id);
        return { id: entry.id, shown: true };
      });
    },
    update(noticeId, patch, announced = false) {
      return enqueue(async () => {
        const before = list.get(noticeId);
        if (before === undefined) return false;
        const { action, progress, ...fields } = patch;
        const { action: previousAction, progress: previousProgress, ...rest } = before;
        const severity = fields.severity ?? before.severity;
        const next: NoticeEntry = {
          ...rest,
          severity,
          title: fields.title ?? before.title,
          message: fields.message ?? before.message,
          detail: fields.detail ?? before.detail,
          persistent: fields.persistent ?? before.persistent,
          ...(progress === null ? {} : progress === undefined ? (previousProgress === undefined ? {} : { progress: previousProgress }) : { progress }),
          ...(action === null ? {} : action === undefined ? (previousAction === undefined ? {} : { action: previousAction }) : { action }),
          // An error is open from the change that made it one; a notice that stops being an error has nothing left to settle.
          open: before.condition ? before.open : severity === 'error' && (before.severity !== 'error' || announced || before.open),
          ...(announced ? { read: false, rank: ++rank, at: deps.now() } : {}),
        };
        // A patch that turns the notice into a warning or an error, or renames one, is a new fact for the record; a
        // progress figure on a notice already recorded at that severity is not.
        if ((next.severity === 'warning' || next.severity === 'error') && (next.severity !== before.severity || next.title !== before.title)) await record(next);
        // Changed without a new announcement, the acknowledgement on screen would state what no longer holds.
        const restated = !announced && (next.title !== before.title || next.severity !== before.severity);
        apply([next], restated ? [noticeId] : []);
        if (announced) announce(noticeId);
        return true;
      });
    },
    acknowledge(kind, title, body) {
      deps.pushAcknowledgement({ v: CONTRACT_SCHEMA_VERSION, kind, title, ...(body === undefined ? {} : { body }) });
    },
    resolve(which) {
      return enqueue(() => {
        const ended = named(which).filter((e) => e.open);
        apply(ended.map(({ action: _action, progress: _progress, ...rest }) => ({ ...rest, open: false, read: true, resolvedAt: deps.now() })), ended.map((e) => e.id));
      });
    },
    close(which) {
      return enqueue(() => {
        const closed = named(which);
        // Closed in another project's window, it still waits unread for its own bell (clause 5).
        apply(closed.map((e) => ({ ...e, open: e.open && e.condition, read: e.read || !elsewhere.has(e.id) })), closed.map((e) => e.id));
      });
    },
    remove(noticeIds) {
      return enqueue(() => { apply([], [], noticeIds.filter((id) => list.has(id))); });
    },
    read(noticeIds) {
      return enqueue(() => {
        apply(noticeIds.flatMap((id) => { const e = list.get(id); return e === undefined || e.read ? [] : [{ ...e, read: true }]; }));
      });
    },
    clearForRunStart(sessionId) {
      const project = deps.projectOf(sessionId);
      return enqueue(() => {
        // REQ-NOTIFY-029: the session's own notices and the unscoped ones, which of another project's are not this run's.
        const cleared = named((e) => (e.sessionId === '' ? e.project === null || e.project === project : e.sessionId === sessionId));
        const changed = cleared.filter((e) => !e.read || (e.open && !e.condition));
        const withdraw = cleared.filter((e) => e.open || !e.read).map((e) => e.id);
        apply(changed.map((e) => ({ ...e, read: true, open: e.open && e.condition })), withdraw);
      });
    },
    windowReady(holds) {
      return enqueue(() => {
        const home = [...elsewhere].filter((id) => { const p = list.get(id)?.project; return typeof p === 'string' && holds(p); });
        if (home.length > 0) apply([], home);
        for (const id of [...unannounced].sort((a, b) => a - b)) announce(id);
      });
    },
    entries: () => [...list.values()].sort((a, b) => b.rank - a.rank),
    entry: (noticeId) => list.get(noticeId) ?? null,
    lastId: () => seq,
    settled: () => chain.then(() => undefined),
    kept: async () => { await chain; await deps.history?.settled(); },
  };
}
