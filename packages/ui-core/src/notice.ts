import { createStore, type StoreApi } from 'zustand/vanilla';
import { NoticeListSchema, type NoticeEntry, type NoticeList } from '@rotaris/contracts';

/**
 * PD-NOTIFY-002 / ADR-0049 — the renderer's copy of the entries its bell lists, fed by channel 4. Main owns the list, its order
 * and its rules; this store only mirrors what main last sent for this window's project, so two windows cannot disagree.
 */
export interface NoticeState {
  /** Newest first, as main ranks them. */
  readonly entries: readonly NoticeEntry[];
  /** A channel-4 change: always applied. The parsed change, or null for a message that did not parse. */
  apply(p: unknown): NoticeList | null;
  /**
   * Main's answer to `notice.list`, asked once when the window boots: what was published before this window existed. An entry the
   * channel already brought or removed is newer than the answer, so the answer adds only the ones the store has not met.
   */
  seed(p: unknown): boolean;
}
export type NoticeStore = StoreApi<NoticeState>;

const newestFirst = (entries: Iterable<NoticeEntry>): readonly NoticeEntry[] => [...entries].sort((a, b) => b.rank - a.rank);

export function createNoticeStore(): NoticeStore {
  const met = new Set<number>();
  return createStore<NoticeState>((set, get) => ({
    entries: [],
    apply: (p) => {
      const parsed = NoticeListSchema.safeParse(p);
      if (!parsed.success) return null;
      const { entries, removed } = parsed.data;
      if (entries.length + removed.length > 0) {
        for (const id of [...entries.map((e) => e.id), ...removed]) met.add(id);
        const next = new Map(get().entries.map((e) => [e.id, e]));
        for (const e of entries) next.set(e.id, e);
        for (const id of removed) next.delete(id);
        set({ entries: newestFirst(next.values()) });
      }
      return parsed.data;
    },
    seed: (p) => {
      const parsed = NoticeListSchema.safeParse(p);
      if (!parsed.success) return false;
      const missing = parsed.data.entries.filter((e) => !met.has(e.id));
      if (missing.length > 0) set({ entries: newestFirst([...get().entries, ...missing]) });
      return true;
    },
  }));
}

/** Clause 3: what the bell itself says — how many entries are unread, and whether an error among them all is open. */
export function bellSummary(entries: readonly NoticeEntry[]): { readonly unread: number; readonly errorOpen: boolean } {
  return { unread: entries.filter((e) => !e.read).length, errorOpen: entries.some((e) => e.open && e.severity === 'error') };
}

/** Clause 9: what "Clear all" removes — everything but a condition still holding. */
export const clearable = (entries: readonly NoticeEntry[]): readonly number[] => entries.filter((e) => !(e.condition && e.open)).map((e) => e.id);
