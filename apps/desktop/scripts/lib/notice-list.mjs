/**
 * Reading the notification bell in a proof (PD-NOTIFY-002): every notice of the window's project is an entry of one list, newest
 * first, and the list is drawn only while the bell is open. A probe whose selector names the panel opens the bell for the read
 * (`apps/desktop/src/main/bell-reading.ts`); the expressions below do the same for `eval` and `ROTARIS_CAPTURE_EVAL_AT`.
 *
 * A proof asks for its notice BY TITLE. The banner these readings replaced held one notice, so a proof had to wait out every
 * other one; a list loses none.
 */
const PANEL = '[data-testid="notification-panel"]';
/** Selectors for a probe. The entry carries `data-notice-id`, `data-severity`, `data-session`, `data-open` and `data-resolved`. */
export const ENTRIES = `${PANEL} [data-testid="notification-entry"]`;
export const ENTRY_TITLES = `${PANEL} [data-testid="notice-title"]`;
export const ENTRY_MESSAGES = `${PANEL} [data-testid="notice-message"]`;
export const ENTRY_DETAILS = `${PANEL} [data-testid="notice-detail"]`;

/**
 * One entry as `READ_NOTICES` reads it.
 * @typedef {{ id: number, severity: string, session: string, open: boolean, resolved: boolean, isNew: boolean, title: string | null, count: number,
 *   label: string | null, message: string | null, detail: string | null, meta: string | null, action: string | null, actionKind: string | null, removable: boolean }} ListedNotice
 * @typedef {{ eval: (expression: string) => Promise<any>, click: (selector: string, options?: any) => Promise<any> }} Driver
 */

/** One entry's action control, for a probe or a press while the bell is open. @param {number} id */
export const entryAction = (id) => `${PANEL} [data-notice-id="${id}"] [data-testid="notice-action"]`;

/** The entries a launch's `ROTARIS_CAPTURE_PROBE` of `ENTRIES` found, from its log; none when the probe was not logged. @param {string} log */
export function probedEntries(log) {
  const label = `capture: probe ${ENTRIES} → `;
  const line = String(log).split('\n').findLast((l) => l.includes(label));
  return line === undefined ? [] : JSON.parse(line.slice(line.indexOf(label) + label.length));
}

/**
 * An expression answering every entry, newest first. `title` is without its repeat count, which is `count`; `action` is the
 * label of its one action or null, `actionKind` that action's member; `resolved` is a condition that has ended. One line, without
 * the capture grammar's `;;` and `>>`, so a `ROTARIS_CAPTURE_EVAL_AT` step can carry it.
 */
export const READ_NOTICES = `(async () => {
  const turn = async () => {
    const bell = document.querySelector('[data-testid="notification-bell"]');
    const panel = () => document.querySelector('${PANEL}');
    const drawn = async (wanted) => { for (let i = 0; i < 100 && (panel() !== null) !== wanted; i += 1) await new Promise((r) => setTimeout(r, 10)); };
    if (bell === null) return [];
    const held = document.activeElement;
    const opened = panel() === null;
    if (opened) { bell.click(); await drawn(true); }
    const read = (e) => {
      const of = (id) => e.querySelector('[data-testid="' + id + '"]');
      const title = of('notice-title');
      const repeats = title?.querySelector('.notice-count') ?? null;
      return {
        id: Number(e.dataset.noticeId), severity: e.dataset.severity, session: e.dataset.session, open: e.dataset.open === '1', resolved: e.dataset.resolved === '1', isNew: e.dataset.new === '1',
        title: title === null ? null : [...title.childNodes].filter((n) => n !== repeats).map((n) => n.textContent).join(''),
        count: repeats === null ? 1 : Number(repeats.textContent.slice(1)), label: e.getAttribute('aria-label'),
        message: of('notice-message')?.textContent ?? null, detail: of('notice-detail')?.textContent ?? null, meta: e.querySelector('.entry__meta')?.textContent ?? null,
        action: of('notice-action')?.textContent ?? null, actionKind: of('notice-action')?.dataset.action ?? null,
        removable: e.querySelector('.entry__remove') !== null,
      };
    };
    const entries = [...document.querySelectorAll('${PANEL} [data-testid="notification-entry"]')].map(read);
    if (opened) { bell.click(); await drawn(false); held?.focus?.(); }
    return entries;
  };
  const mine = (globalThis.rotarisBellReading ?? Promise.resolve()).then(turn);
  globalThis.rotarisBellReading = mine.catch(() => undefined);
  return await mine;
})()`.replace(/\s*\n\s*/g, ' ');

/** Every entry now, over a driver. @param {Driver} driver @returns {Promise<ListedNotice[]>} */
export const noticesNow = (driver) => driver.eval(READ_NOTICES);

/**
 * The newest entry whose title is `title` (a string) or matches it (a pattern) and which still stands, else null.
 * @param {readonly ListedNotice[] | undefined} entries @param {string | RegExp} title @returns {ListedNotice | null}
 */
export function noticeTitled(entries, title) {
  return (entries ?? []).find((e) => !e.resolved && (typeof title === 'string' ? e.title === title : title.test(e.title ?? ''))) ?? null;
}
/** @param {Driver} driver @param {string | RegExp} title */
export const noticeNow = async (driver, title) => noticeTitled(await noticesNow(driver), title);

/** The same press as `ROTARIS_CAPTURE_CLICKS` steps: the bell at `at` ms, the action labelled `action` once it is drawn. @param {string} action @param {number} at */
export const pressSteps = (action, at) => `[data-testid="notification-bell"][aria-expanded="false"]@${at};;${ENTRIES} [data-testid="notice-action"]>>${action}@${at + 500}`;

/** Opens the bell and presses the entry's one action with a real click. @param {Driver} driver @param {{ readonly id: number }} entry */
export async function pressNoticeAction(driver, entry, { timeoutMs = 15_000 } = {}) {
  if (await driver.eval(`document.querySelector('${PANEL}') === null`)) await driver.click('[data-testid="notification-bell"]', { timeoutMs });
  return driver.click(entryAction(entry.id), { timeoutMs });
}
