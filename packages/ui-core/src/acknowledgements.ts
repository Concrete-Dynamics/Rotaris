import { createStore, type StoreApi } from 'zustand/vanilla';
import { AcknowledgementPublishSchema, type AcknowledgementAction, type AcknowledgementKind, type NoticeAnnouncement } from '@rotaris/contracts';

/**
 * ADR-0049 (Part V) — the transient acknowledgement stack, ONE per window.
 *
 * The stack is not the notice store and does not belong to main (ADR-0049's fourth decision): each window that raises
 * an acknowledgement owns its own, so a persona window's acknowledgements are its own and nothing crosses a boundary
 * to show one. What main pushes over channel 8 lands in the window it was pushed to and nowhere else.
 *
 * REQ-NOTIFY-016: three are visible at most; publishing a fourth removes the oldest immediately.
 * REQ-NOTIFY-017 with PD-NOTIFY-002 clause 12: the newest occupies the slot nearest the anchoring corner, the top right, and
 * earlier ones move away from it. The order here is oldest first; the surface draws it from the other end.
 * REQ-NOTIFY-011: the lifetime is 4200 ms and this module is the product's single declaration of it — REQ-SHELL-112
 * and REQ-SHELL-113 cite REQ-NOTIFY-011 rather than declaring a lifetime of their own, and so does every surface.
 * REQ-NOTIFY-020: a timeout of zero or less stays until something removes it, and the countdown can be restarted.
 * Closing one in the same instant its timer expires removes it once and raises nothing — the store is keyed by
 * identifier and a second removal of the same identifier is a no-op.
 * REQ-NOTIFY-021: one clear operation, at a view change, removes every visible acknowledgement at once, except an error's
 * (PD-NOTIFY-002 clause 6).
 *
 * PD-NOTIFY-002 clause 5: an acknowledgement may be the announcement of a notice, and then carries `notice`. A second one for
 * the same notice renews the first (clause 10). An error's stays; at most two stay at once.
 *
 * Time comes from the caller, never from a global: the surface supplies the timer so a test can drive it and so the
 * renderer's own clock rules hold.
 */
export const ACKNOWLEDGEMENT_LIFETIME_MS = 4_200;
/** REQ-NOTIFY-016: three visible at most. */
export const ACKNOWLEDGEMENT_STACK_DEPTH = 3;
/** PD-NOTIFY-002 clause 6: errors that stay, at most. */
export const ACKNOWLEDGEMENT_STAYING = 2;

export interface Acknowledgement {
  readonly id: number;
  readonly kind: AcknowledgementKind;
  readonly title: string;
  readonly body: string;
  /** Milliseconds on screen; zero or less never expires (REQ-NOTIFY-020). */
  readonly timeoutMs: number;
  /**
   * Stage C — at most one action, under `PD-WORKSPACE-001`, which extends `REQ-NOTIFY-013` to allow it. The
   * surface draws a control for it; taking it neither closes nor prolongs the acknowledgement, since the
   * lifetime of REQ-NOTIFY-011 is the surface's and not the action's.
   */
  readonly action?: AcknowledgementAction | undefined;
  /** PD-NOTIFY-002: the notice this announces; absent for a transient of its own. */
  readonly notice?: NoticeAnnouncement | undefined;
}

export interface AcknowledgementState {
  readonly items: readonly Acknowledgement[];
  /** Raises one and returns its identifier. The oldest goes where a fourth arrives (REQ-NOTIFY-016). */
  publish(input: { kind: AcknowledgementKind; title: string; body?: string; timeoutMs?: number; action?: AcknowledgementAction; notice?: NoticeAnnouncement }): number;
  /** Channel 8's payload; false where the message did not parse (the window ignores what it cannot read). */
  apply(payload: unknown): boolean;
  /** Removes one by identifier; removing one that is already gone does nothing (REQ-NOTIFY-020). */
  close(id: number): void;
  /** REQ-NOTIFY-021: every visible acknowledgement at once, except an error's that stays. */
  clearAll(): void;
  /** Main withdrew the announcements of these notices: settled, removed, or shown where they belong. */
  withdraw(noticeIds: readonly number[]): void;
  /**
   * PD-NOTIFY-002 clause 8: while the panel is open, this window announces no notice its panel lists. One of another project is
   * listed nowhere here, so it is still shown.
   */
  setPanelOpen(open: boolean): void;
  /** REQ-NOTIFY-020: restart a non-expiring one's countdown, or any one's. */
  restart(id: number, timeoutMs: number): void;
}
export type AcknowledgementStore = StoreApi<AcknowledgementState>;

const listedHere = (a: Pick<Acknowledgement, 'notice'>): boolean => a.notice !== undefined && !a.notice.elsewhere;

/** Oldest first in, oldest first out: a third that stays displaces the oldest staying one, a fourth the oldest that does not. */
function bounded(items: readonly Acknowledgement[]): readonly Acknowledgement[] {
  const stays = (a: Acknowledgement): boolean => a.notice?.stays === true;
  const staying = items.filter(stays);
  const kept = staying.length > ACKNOWLEDGEMENT_STAYING ? items.filter((a) => a !== staying[0]) : items;
  if (kept.length <= ACKNOWLEDGEMENT_STACK_DEPTH) return kept;
  const oldest = kept.find((a) => !stays(a));
  return kept.filter((a) => a !== oldest);
}

export function createAcknowledgementStore(): AcknowledgementStore {
  let seq = 0;
  let panelOpen = false;
  return createStore<AcknowledgementState>((set, get) => {
    const keep = (which: (a: Acknowledgement) => boolean): void => {
      const items = get().items;
      const kept = items.filter(which);
      if (kept.length < items.length) set({ items: kept });
    };
    return {
      items: [],
      publish({ kind, title, body, timeoutMs, action, notice }) {
        const id = ++seq;
        const item: Acknowledgement = {
          id, kind, title, body: body ?? '', timeoutMs: timeoutMs ?? ACKNOWLEDGEMENT_LIFETIME_MS,
          ...(action === undefined ? {} : { action }), ...(notice === undefined ? {} : { notice }),
        };
        if (panelOpen && listedHere(item)) return id;
        // Newest last. Only a renewed notice changes its place (PD-NOTIFY-002 clause 10); nothing else is reordered (REQ-NOTIFY-017).
        set({ items: bounded([...get().items.filter((a) => notice === undefined || a.notice?.id !== notice.id), item]) });
        return id;
      },
      apply(payload) {
        const parsed = AcknowledgementPublishSchema.safeParse(payload);
        if (!parsed.success) return false;
        const { kind, title, body, timeoutMs, action, notice } = parsed.data;
        get().publish({
          kind, title, ...(body === undefined ? {} : { body }), ...(timeoutMs === undefined ? {} : { timeoutMs }),
          ...(action === undefined ? {} : { action }), ...(notice === undefined ? {} : { notice }),
        });
        return true;
      },
      close(id) { keep((a) => a.id !== id); },
      clearAll() { keep((a) => a.notice?.stays === true); },
      withdraw(noticeIds) { keep((a) => a.notice === undefined || !noticeIds.includes(a.notice.id)); },
      setPanelOpen(open) {
        panelOpen = open;
        if (open) keep((a) => !listedHere(a));
      },
      restart(id, timeoutMs) {
        const items = get().items;
        if (!items.some((a) => a.id === id)) return;
        set({ items: items.map((a) => (a.id === id ? { ...a, timeoutMs } : a)) });
      },
    };
  });
}
