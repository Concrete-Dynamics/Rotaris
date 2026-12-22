/**
 * Verification only: how a probe reads the notification panel (PD-NOTIFY-002). The panel is drawn only while its bell is open,
 * so a selector that names it opens the bell for the read. `keepOpen` leaves it standing, for a picture taken next; otherwise
 * it is closed again and the focus goes back to where it was, so the read changes nothing but "read". Readings asked for at one
 * instant take turns: two that each found the panel closed would press the bell twice.
 *
 * `reading` is the source of an expression; so is what this returns, a promise of the same value.
 */
export function bellReading(selector: string, reading: string, keepOpen = false): string {
  if (!selector.includes('[data-testid="notification-panel"]')) return reading;
  return `(async () => {
    const turn = async () => {
      const bell = document.querySelector('[data-testid="notification-bell"]');
      const panel = () => document.querySelector('[data-testid="notification-panel"]') !== null;
      const drawn = async (wanted) => { for (let i = 0; i < 100 && panel() !== wanted; i += 1) await new Promise((r) => setTimeout(r, 10)); };
      const held = document.activeElement;
      const opened = bell !== null && !panel();
      if (opened) { bell.click(); await drawn(true); }
      const found = ${reading};
      if (opened && ${!keepOpen}) { bell.click(); await drawn(false); held?.focus?.(); }
      return found;
    };
    const mine = (globalThis.rotarisBellReading ?? Promise.resolve()).then(turn);
    globalThis.rotarisBellReading = mine.catch(() => undefined);
    return await mine;
  })()`;
}
