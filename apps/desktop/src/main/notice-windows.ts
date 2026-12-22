import { CHANNEL, CONTRACT_SCHEMA_VERSION, SEVERITY_ACKNOWLEDGEMENT, type AcknowledgementPublish, type ChannelName, type NoticeEntry, type NoticeList } from '@rotaris/contracts';
import type { AnnouncedIn, NoticeChange } from './notices.js';
import { projectNameOf } from './project-name.js';

/** A main window as the bell needs it: the project it holds (null for none) and the way to its renderer. */
export interface NoticeWindow {
  readonly wcId: number;
  readonly project: string | null;
  readonly send: (channel: ChannelName, payload: unknown) => void;
}

export interface NoticeWindowsDeps {
  /** The live main windows, the last active first. */
  readonly windows: () => readonly NoticeWindow[];
  readonly samePath: (left: string, right: string) => boolean;
}

/** PD-NOTIFY-002 clause 5: the acknowledgement that announces an entry, in a window of its project or in another one. */
export function announcementOf(entry: NoticeEntry, elsewhere: boolean): AcknowledgementPublish {
  return {
    v: CONTRACT_SCHEMA_VERSION,
    kind: SEVERITY_ACKNOWLEDGEMENT[entry.severity],
    title: elsewhere && entry.project !== null ? `${projectNameOf(entry.project)}: ${entry.title}` : entry.title,
    ...(entry.message === '' ? {} : { body: entry.message }),
    // Clause 6: an error never expires (REQ-NOTIFY-020).
    ...(entry.severity === 'error' ? { timeoutMs: 0 } : {}),
    notice: { id: entry.id, count: entry.count, stays: entry.severity === 'error', elsewhere, ...(elsewhere || entry.action === undefined ? {} : { action: entry.action }) },
  };
}

/**
 * PD-NOTIFY-002 clauses 4 and 5 — which window is told what: a bell lists its own project's entries and those of none, and a
 * notice is announced in one window. A window is announced to only once its renderer has asked for the list, since before that
 * nothing there listens.
 */
export function createNoticeWindows(deps: NoticeWindowsDeps) {
  const ready = new Set<number>();
  const lists = (window: NoticeWindow, entry: NoticeEntry): boolean => entry.project === null || (window.project !== null && deps.samePath(entry.project, window.project));
  return {
    publish(change: NoticeChange): void {
      for (const window of deps.windows()) {
        const entries = change.entries.filter((entry) => lists(window, entry));
        if (entries.length + change.removed.length + change.withdraw.length === 0) continue;
        window.send(CHANNEL.noticeList, { v: CONTRACT_SCHEMA_VERSION, entries, removed: [...change.removed], withdraw: [...change.withdraw] } satisfies NoticeList);
      }
    },
    announce(entry: NoticeEntry): AnnouncedIn {
      const windows = deps.windows();
      const own = windows.find((window) => lists(window, entry));
      const target = own ?? windows[0];
      if (target === undefined || !ready.has(target.wcId)) return 'nowhere';
      target.send(CHANNEL.acknowledgementPublish, announcementOf(entry, own === undefined));
      return own === undefined ? 'elsewhere' : 'own';
    },
    /** The window's page is gone: what is announced there waits until a new one asks for the list (`open`). */
    deaf(wcId: number): void { ready.delete(wcId); },
    /** The window's renderer listens from now on; its bell's entries, or null for a sender that is no main window. */
    open(wcId: number, entries: readonly NoticeEntry[]): { readonly list: NoticeList; readonly holds: (project: string) => boolean } | null {
      const window = deps.windows().find((w) => w.wcId === wcId);
      if (window === undefined) return null;
      ready.add(wcId);
      return {
        list: { v: CONTRACT_SCHEMA_VERSION, entries: entries.filter((entry) => lists(window, entry)), removed: [], withdraw: [] },
        holds: (project) => window.project !== null && deps.samePath(project, window.project),
      };
    },
  };
}
export type NoticeWindows = ReturnType<typeof createNoticeWindows>;
