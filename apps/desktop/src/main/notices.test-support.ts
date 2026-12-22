import type { NoticeEntry } from '@rotaris/contracts';
import { createNoticeStore, type NoticeStore, type NoticeStoreDeps } from './notices.js';

/** The entry on top of the bell, or null for an empty one. */
export const newestOf = (store: Pick<NoticeStore, 'entries'>): NoticeEntry | null => store.entries()[0] ?? null;

/** The store over ports that do nothing: a test names the ones it watches. The clock steps one second a reading. */
export function quietNoticeStore(overrides: Partial<NoticeStoreDeps> = {}): NoticeStore {
  let second = 0;
  return createNoticeStore({
    publish: () => undefined, announce: () => 'own', pushAcknowledgement: () => undefined, record: async () => true, log: () => undefined,
    focusedSession: () => null, projectOf: () => null,
    now: () => new Date(Date.UTC(2026, 11, 22, 12, 0, second++)).toISOString(),
    ...overrides,
  });
}
