import { t } from '@rotaris/i18n';
import { forwardRef, useRef, type HTMLAttributes, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { classes } from './shared.js';

/**
 * The design system's one vertical pane divider (PD-SHELL-022, REQ-SHELL-066/067/068): a 6 px grab area painting a
 * hairline, between a pane whose width the user sets and the work beside it.
 *
 * Until PD-SHELL-022 every divider in the product was written by hand in the view that drew it (the Overview's, the Git
 * view's, the Library's Prompts tab and the composer's), each with its own pointer and key handling. The three dividers
 * PD-SHELL-022 adds — the sidebar's, the Run panel's and the inspector's — share this one instead; the four older ones
 * keep theirs until a change to their view moves them here.
 *
 * - **Pointer:** press, drag, release. The pane follows the pointer while it moves (`onPreview`) and the size is committed,
 *   and so stored, once, on release (`onCommit`): REQ-SHELL-067's debounce taken at its limit, a drag writes once.
 * - **Keyboard (REQ-SHELL-068):** the divider takes focus; Left and Right move it by 16 px, clamped at the bounds; Home
 *   restores the pane's declared default and commits it.
 * - **Double-click:** restores the declared default, as Home does (PD-SHELL-022 clause 3).
 *
 * `side` says on which side of the divider the sized pane stands: `'before'` (left of it — the sidebar, the Run panel),
 * where moving the divider right grows the pane, or `'after'` (right of it — the inspector), where moving it right shrinks
 * the pane.
 */
export interface PaneBounds {
  /** The narrowest the pane may be (REQ-SHELL-066). */
  readonly min: number;
  /** The widest the pane may be; a figure below `min` gives way to it. */
  readonly max: number;
  /** The declared default, which Home and a double-click restore (REQ-SHELL-068). */
  readonly defaultSize: number;
}

/** REQ-SHELL-068's step: one arrow press moves a divider by 16 px. */
export const PANE_DIVIDER_STEP = 16;

/** A pane size inside its bounds, in whole pixels. A `max` below `min` gives way to `min`; a size that is no number is the default. */
export function clampPaneSize(size: number, bounds: PaneBounds): number {
  const max = Math.max(bounds.min, bounds.max);
  const value = Number.isFinite(size) ? size : bounds.defaultSize;
  return Math.round(Math.min(max, Math.max(bounds.min, value)));
}

/** The size a pointer drag of `delta` px (positive is rightwards) gives a pane that began the drag at `start`. */
export function paneSizeForDrag(start: number, delta: number, side: 'before' | 'after', bounds: PaneBounds): number {
  return clampPaneSize(side === 'before' ? start + delta : start - delta, bounds);
}

/**
 * The size a key press gives the pane (REQ-SHELL-068), or `null` for a key the divider does not take. The arrows move the
 * divider itself: Right moves it right, which grows a pane before it and shrinks one after it.
 */
export function paneSizeForKey(key: string, size: number, side: 'before' | 'after', bounds: PaneBounds): number | null {
  if (key === 'Home') return clampPaneSize(bounds.defaultSize, bounds);
  const move = key === 'ArrowRight' ? PANE_DIVIDER_STEP : key === 'ArrowLeft' ? -PANE_DIVIDER_STEP : 0;
  if (move === 0) return null;
  return paneSizeForDrag(size, move, side, bounds);
}

export interface PaneDividerProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onKeyDown' | 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onDoubleClick' | 'role'> {
  /** The accessible name; REQ-SHELL-068 has it begin with "Resize ". */
  readonly label: string;
  /** The pane's current width, as drawn. */
  readonly size: number;
  readonly bounds: PaneBounds;
  readonly side: 'before' | 'after';
  /** The width while a drag is in flight; not stored. */
  readonly onPreview?: ((size: number) => void) | undefined;
  /**
   * A drag that ends with nothing to store — a press without a move, a cancelled pointer, a lost capture: the caller drops
   * its preview and draws what it stored. (Re-sending the start width instead left a panel drawn narrower than stored
   * pinned at that width; the first review of PD-SHELL-022.)
   */
  readonly onCancel?: (() => void) | undefined;
  /** The width the user settled on; the caller stores it. */
  readonly onCommit: (size: number) => void;
  readonly testId?: string | undefined;
}

/** The tooltip every pane divider carries: how it is worked, mouse and keyboard. */
export function paneDividerTitle(label: string): string {
  return t('designSystem.paneDivider.dragOrUseTheArrowKeys', { label });
}

export const PaneDivider = forwardRef<HTMLDivElement, PaneDividerProps>(function PaneDivider({ label, size, bounds, side, onPreview, onCancel, onCommit, testId, className, ...rest }, ref) {
  const drag = useRef<{ readonly x: number; readonly start: number; last: number } | null>(null);
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    drag.current = { x: e.clientX, start: size, last: size };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    // A move with no button held is a drag whose release this element never saw: it ends, and stores nothing.
    if (e.buttons === 0) { end(e, false); return; }
    const next = paneSizeForDrag(d.start, e.clientX - d.x, side, bounds);
    if (next !== d.last) { d.last = next; onPreview?.(next); }
  };
  function end(e: ReactPointerEvent<HTMLDivElement>, commit: boolean): void {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const next = paneSizeForDrag(d.start, e.clientX - d.x, side, bounds);
    if (commit && next !== d.start) onCommit(next);
    else onCancel?.();
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = paneSizeForKey(e.key, size, side, bounds);
    if (next === null) return;
    e.preventDefault();
    onCommit(next);
  };
  return (
    <div
      ref={ref}
      {...rest}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={bounds.min}
      aria-valuemax={Math.max(bounds.min, bounds.max)}
      aria-valuenow={size}
      tabIndex={0}
      title={paneDividerTitle(label)}
      className={classes('pane-divider', className)}
      data-ui-component="PaneDivider"
      data-side={side}
      data-testid={testId}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => end(e, true)}
      onPointerCancel={(e) => end(e, false)}
      onLostPointerCapture={(e) => end(e, false)}
      onDoubleClick={() => onCommit(clampPaneSize(bounds.defaultSize, bounds))}
      onKeyDown={onKeyDown}
    />
  );
});
