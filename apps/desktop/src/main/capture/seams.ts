import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { type BrowserWindow, screen } from 'electron';
import { millis, textOf } from '@rotaris/kernel';
import { CHANNEL, CONTRACT_SCHEMA_VERSION, viewPosition, type NoticeAction, type NoticeSeverity, type SessionListItemPayload } from '@rotaris/contracts';
import { inputEvent, submitEvents, textEvents } from './probe.js';
import { type CaptureHost, type CaptureStep, type CaptureTarget, captureViewPosition, centre, centreWhen, chordEvent, clickAt, doubleClickAt, gripOffset, onStep, parseSelectors, parseSteps, pause, pressCategory, releaseProbe, selectWait, settleAt, settled, stepFailed, targetProbe } from './host.js';

/**
 * THE SCRIPTABLE SEAMS — clicks, typed text, chords, renderer `eval`, notices, prompts, drags, OS input,
 * the persona windows, the gap injection. Verification only, and **a packaged build has none of them**.
 *
 * This module is reached by ONE dynamic import, inside `if (__ROTARIS_SEAMS__)` in `./index.ts`. With
 * `ROTARIS_BUILD=package` that flag is `false`, rollup removes the branch, and the chunk then has no
 * reference at all — so every variable named below leaves the bundle with it. `scripts/package.mjs`
 * asserts exactly that and fails the package otherwise.
 *
 * Before this module the same code was four hundred lines inline in `main()`, guarded by the same flag
 * and relying on rollup to eliminate the branch in place. The gate is unchanged; what changed is that it
 * is now a boundary you can see.
 *
 * Without the gate at all the shipped binary carried all of it, able to click, type and evaluate script
 * in a window the user had signed into, for anything that could set a variable in the app's environment.
 * The proofs need that surface; the product never did.
 */

export { captureViewPosition };

export interface SeamOptions {
  /** The typed prompt, when there is one — the stop control's seam only means something after a submit. */
  readonly prompt: string | undefined;
  /** `ROTARIS_CAPTURE_RESUME`, read by `./index.ts` because the packaged prompt seam times itself against it. */
  readonly resumeWanted: string | undefined;
}

export function installSeams(host: CaptureHost, options: SeamOptions): void {
  const { win, clocks, log } = host;
  const failed = stepFailed(log);
  const steps = (raw: string | undefined): CaptureStep[] => parseSteps(raw);
  const firstPersona = () => host.personaWindows.list().map((p) => host.personaWindows.entry(p.persona)).find((e) => e !== undefined && !e.win.isDestroyed()) ?? null;

  // ROTARIS_CAPTURE_RESUME=<sessionId|latest>: the user's route to a stored session — the title bar's
  // "Sessions" control opens the browser (REQ-SHELL-126), the row's "Open" loads it (REQ-SESSION-118).
  // Runs after the workspace is open (the list is the workspace's); the prompt seam then continues it.
  if (options.resumeWanted) {
    const resumeWanted = options.resumeWanted;
    clocks.timers.after(millis(600), settled(async () => {
      // Both waits are DEADLINES, not appointments. A fixed 700 ms after the click read the list once and
      // gave up when the browser had not finished listing — one run in four of `plan-gate-proof`, against a
      // store that held everything the resume needed. Neither waits longer than it has to, and each logs how
      // much of its budget was left, so a slow list still reads differently from an absent row.
      const control = await centreWhen(host, `document.querySelector('.title-bar__sessions')`, 5_000, 'the "Sessions" control');
      if (!control) { log('capture: no "Sessions" control on screen within 5000 ms'); return; }
      clickAt(win, control);
      // `latest` is the latest update and not the browser's first row: the rows stand in groups (PD-SESSION-007 clause 1), so
      // the id is taken from the listing, which arrives latest first, and its row is found as a named one is.
      const listed = resumeWanted === 'latest' ? await host.command({ kind: 'session.list' }) : null;
      const rows = listed?.ok ? (listed.value as { sessions: readonly SessionListItemPayload[] }).sessions : [];
      const wanted = resumeWanted === 'latest' ? rows.find((s) => s.archivedAt === null)?.sessionId ?? 'latest' : resumeWanted;
      const rowFinder = `document.querySelector('.session-browser tr[data-session-id=${JSON.stringify(wanted)}] button')`;
      const open = await centreWhen(host, rowFinder, 10_000, `the session row for "${resumeWanted}"`);
      if (!open) { log(`capture: no session row for "${resumeWanted}" in the browser within 10000 ms`); return; }
      clickAt(win, open);
      log(`capture: opened session "${resumeWanted}" from the browser`);
    }, failed));
  }

  // ROTARIS_CAPTURE_ACTION=backup|restore at ROTARIS_CAPTURE_ACTION_MS: the command a Settings action sends.
  const action = process.env['ROTARIS_CAPTURE_ACTION'];
  if (action === 'backup' || action === 'restore' || action === 'hooks-review') {
    clocks.timers.after(millis(Number(process.env['ROTARIS_CAPTURE_ACTION_MS'] ?? 1_500)), settled(async () => {
      const outcome = await host.command({ kind: action === 'backup' ? 'workspace.backup' : action === 'restore' ? 'workspace.restore' : 'hooks.review' });
      log(`capture: ${action} → ${JSON.stringify(outcome)}`);
    }, failed));
  }

  // ROTARIS_CAPTURE_VIEW=<id>|<n>: open that primary view by its Ctrl+<digit> chord and, for Settings, select the category
  // ROTARIS_CAPTURE_SETTINGS names (Session store by default; a page's label since PD-CONFIG-012). The value is a view's identifier (`settings`, `overview`, ...) or
  // its 1-based place in the rail; the identifier is the form to write, since PD-SHELL-015 moved four digits once and a
  // proof that names the view it means does not move with the rail. An identifier that names no view (a retired one
  // included) is reported and presses nothing. The first press still lands 200 ms after the chord; it is then verified
  // (`pressCategory`).
  const view = captureViewPosition(process.env['ROTARIS_CAPTURE_VIEW']);
  if (view === null) log(`capture: ROTARIS_CAPTURE_VIEW=${process.env['ROTARIS_CAPTURE_VIEW'] ?? ''} names no primary view`);
  else if (view > 0) {
    clocks.timers.after(millis(Number(process.env['ROTARIS_CAPTURE_VIEW_MS'] ?? 600)), settled(async () => {
      const wc = win.webContents;
      wc.sendInputEvent({ type: 'keyDown', keyCode: String(view), modifiers: ['control'] });
      wc.sendInputEvent({ type: 'keyUp', keyCode: String(view), modifiers: ['control'] });
      if (view === viewPosition('settings')) {
        await pause(host, 200);
        await pressCategory(host, process.env['ROTARIS_CAPTURE_SETTINGS'] ?? 'Session store', 5_000);
      }
    }, failed));
  }

  // ROTARIS_CAPTURE_MODE=<preset> at ROTARIS_CAPTURE_MODE_MS: click the mode selector's option, then the confirmation (REQ-TOOLS-077).
  const modeAt = Number(process.env['ROTARIS_CAPTURE_MODE_MS'] ?? 0);
  const modeWanted = process.env['ROTARIS_CAPTURE_MODE'];
  if (modeWanted && modeAt > 0) {
    const click = async (selector: string, text: string | null) => {
      const rect = await win.webContents.executeJavaScript(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => ${text === null ? 'true' : `x.textContent.trim() === ${JSON.stringify(text)}`}); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`) as { x: number; y: number } | null;
      if (!rect) { log(`capture: no "${text ?? selector}" control on screen`); return false; }
      clickAt(win, rect);
      log(`capture: clicked "${text ?? selector}"`);
      return true;
    };
    clocks.timers.after(millis(modeAt), settled(async () => {
      // PD-CHAT-001 replaced the always-drawn segmented row with a press-revealed popover, so the three presets are
      // reached in two clicks now: the chip, then the option. The option's own text is label + hint, so the click
      // lands on `.chip-menu__label`, whose text is the preset alone. (This seam still read `.seg-opt` until Part AT;
      // `docs/archive/defects/the-config-proof-clicks-a-control-that-became-a-popover.md`.)
      // BOTH trigger classes, because `PopoverMenu` has two: `.chip-menu` when it is drawn as a chip, and
      // `.strip-btn` once PD-CHAT-001's revisions docked the composer controls into a strip. Naming only
      // the first made this seam miss again on 2026-09-22, in the same way and for the same reason as the
      // `.seg-opt` miss the note above records — so it names the shape rather than one of its two forms.
      if (!(await click('[data-testid="chip-mode"] .chip-menu, [data-testid="chip-mode"] .strip-btn', null))) return;
      await pause(host, 200);
      if (!(await click('.chip-menu__panel .chip-menu__label', modeWanted))) return;
      if (modeWanted === 'autonomous') { await pause(host, 300); await click('.dialog-actions .btn-danger', 'Switch to autonomous'); }
    }, failed));
  }

  /**
   * The point a click step presses — re-read while the element is not the one drawn there, and REPORTED when it
   * never becomes so, rather than pressed through in silence.
   *
   * The retry is what a settling page needs: a step scheduled at an appointment can read its point out of a
   * layout the next render moves, and the press then lands wherever that point ended up. Three re-reads over
   * ~360 ms cost nothing when the first answer is already right, which is the ordinary case.
   */
  const aimAt = async (step: CaptureStep): Promise<CaptureTarget | null> => {
    const what = step.arg ?? step.selector;
    const read = () => win.webContents.executeJavaScript(targetProbe(step.selector, step.arg)) as Promise<CaptureTarget | null>;
    let target = await read();
    if (!target) { log(`capture: no "${what}" control on screen`); return null; }
    for (let attempt = 0; attempt < 3 && target.under !== null; attempt += 1) {
      // A tail-following transcript un-scrolls whatever was scrolled into view, so the first thing to try is
      // what a reader would do: stop following. It answers null when the target is in no such container.
      const released = await win.webContents.executeJavaScript(releaseProbe(step.selector, step.arg)) as { tries: number; following: string } | null;
      if (released) log(`capture: released the tail follow around "${what}" after ${released.tries} scrolls (following=${released.following})`);
      else await pause(host, 120);
      const again = await read();
      if (!again) { log(`capture: no "${what}" control on screen`); return null; }
      target = again;
    }
    if (target.under !== null) log(`capture: "${what}" is not under the pointer at ${Math.round(target.x)},${Math.round(target.y)} — "${target.under}" is`);
    return target;
  };

  // ROTARIS_CAPTURE_CLICKS="selector>>text@ms;;…": real clicks on Settings controls, for the configuration proof.
  for (const step of steps(process.env['ROTARIS_CAPTURE_CLICKS'])) {
    onStep(host, step, async () => {
      const target = await aimAt(step);
      if (!target) return;
      clickAt(win, target);
      log(`capture: clicked "${step.arg ?? step.selector}"`);
    });
  }

  // ROTARIS_CAPTURE_DOUBLE_CLICKS="selector>>text@ms;;…": the same match as a click, pressed twice — the card's
  // own `onDoubleClick` opens its detail (the single click only selects). The live run's requirements scenario
  // needs it: a re-render between a select-click and an Enter loses focus and the keystroke goes nowhere, while
  // a control the foot may not render (a selected-but-unopened card shows no foot) cannot be pressed at all.
  for (const step of steps(process.env['ROTARIS_CAPTURE_DOUBLE_CLICKS'])) {
    onStep(host, step, async () => {
      const target = await aimAt(step);
      if (!target) return;
      doubleClickAt(win, target);
      log(`capture: double-clicked "${step.arg ?? step.selector}"`);
    });
  }

  // ROTARIS_CAPTURE_TYPE="text@ms;;…": real key events into whatever control holds focus, then Enter (the composer's submit, REQ-CHAT-001).
  // A line break in the text is Shift+Enter, the composer's newline, never a character (`textEvents`).
  for (const step of steps(process.env['ROTARIS_CAPTURE_TYPE'])) {
    clocks.timers.after(millis(step.at), () => {
      const wc = win.webContents;
      // `>>composer` first focuses the composer with Ctrl+L (REQ-CHAT-002); `>>no-enter` leaves the text in the focused control.
      if (step.arg === 'composer') { wc.sendInputEvent({ type: 'keyDown', keyCode: 'L', modifiers: ['control'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'L', modifiers: ['control'] }); }
      for (const event of step.arg === 'no-enter' ? textEvents(step.selector, 'char') : submitEvents(step.selector, 'char')) wc.sendInputEvent(inputEvent(event));
      log(`capture: typed "${step.selector}"`);
    });
  }

  /**
   * ROTARIS_CAPTURE_KEYS="keyCode@ms;;…": one real key press (down and up) into whatever holds focus — how the Git
   * proof drags the divider with Left after clicking it (REQ-SHELL-069).
   *
   * `keyCode>>selector@~ms` presses as soon as the selector matches, giving up at `ms` — the same opt-in deadline
   * `selector@~ms` gives a click, for the presses that have a precondition rather than an appointment. The board
   * scenario needs it: Enter opens the focused card's detail (REQ-TRACE-484), so the press is meaningless until
   * the card it is aimed at is the focused one, and the moment that happens is the model's to choose, not ours.
   */
  for (const step of steps(process.env['ROTARIS_CAPTURE_KEYS'])) {
    void (async () => {
      if (step.until) await settleAt(host, { selector: step.arg ?? '*', arg: null, at: step.at, until: true, ...(step.from === undefined ? {} : { from: step.from }) });
      else await pause(host, step.at);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: step.selector });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: step.selector });
      log(`capture: key ${step.selector}`);
    })();
  }

  // Part W's seams. ROTARIS_CAPTURE_CHORDS="Ctrl+K@ms;;F1@ms;;Escape@ms": one real chord (down and up, with its
  // modifiers) into the main window — how the palette proof presses Ctrl+K, Ctrl+,, Ctrl+Return, F1 and Escape.
  for (const step of steps(process.env['ROTARIS_CAPTURE_CHORDS'])) {
    void (async () => {
      // The keys loop waits for its target; a chord does the same when `~` is used, so a press lands on a
      // state the run reaches when it reaches it rather than at an appointment the run can miss.
      if (step.until) await settleAt(host, { selector: step.selector, arg: null, at: step.at, until: true, ...(step.from === undefined ? {} : { from: step.from }) });
      else await pause(host, step.at);
      const { keyCode, modifiers } = chordEvent(step.selector);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      log(`capture: chord ${step.selector} at ${step.at}`);
    })();
  }

  // ROTARIS_CAPTURE_TYPE_AT="text@ms;;…": real characters into whatever holds focus (a chord alone moves no caret and
  // inserts nothing — the renderer needs the `char` event), so the proof fills the palette's filter field as a user does.
  // A line break is Shift+Enter, never a character (`textEvents`).
  for (const step of steps(process.env['ROTARIS_CAPTURE_TYPE_AT'])) {
    clocks.timers.after(millis(step.at), () => {
      for (const event of textEvents(step.selector, 'key')) win.webContents.sendInputEvent(inputEvent(event));
      log(`capture: type-at ${step.at} ${JSON.stringify(step.selector)}`);
    });
  }

  // ROTARIS_CAPTURE_INSPECT_AT="selector@ms;;…": every match's bounding rectangle, every attribute and its text, plus the
  // viewport and the focused element — the palette's 560×420 measured, its names read, focus return checked (REQ-SHELL-051/052).
  const inspectScript = (selector: string) => `(() => { const d = (el) => ({ tag: el.tagName.toLowerCase(), id: el.id || null, className: typeof el.className === 'string' ? el.className : null, label: el.getAttribute('aria-label'), testId: el.getAttribute('data-testid') }); return { viewport: { width: innerWidth, height: innerHeight }, active: document.activeElement ? d(document.activeElement) : null, matches: [...document.querySelectorAll(${JSON.stringify(selector)})].map((el) => { const r = el.getBoundingClientRect(); return { rect: { x: r.x, y: r.y, width: r.width, height: r.height }, attrs: Object.fromEntries([...el.attributes].map((a) => [a.name, a.value])), text: (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? el.value : (el.textContent || '')).trim().slice(0, 600) }; }) }; })()`;
  for (const step of steps(process.env['ROTARIS_CAPTURE_INSPECT_AT'])) {
    void (async () => {
      // The click loops wait for their element; the inspector follows the same `~` rule so a waited-for
      // measurement lands when the element exists rather than at an appointment the run may miss.
      if (step.until) await settleAt(host, { selector: step.selector, arg: null, at: step.at, until: true, ...(step.from === undefined ? {} : { from: step.from }) });
      else await pause(host, step.at);
      const found = await win.webContents.executeJavaScript(inspectScript(step.selector)).catch((cause: unknown) => ({ error: String(cause) })) as unknown;
      log(`capture: inspect-at ${step.at} ${step.selector} → ${JSON.stringify(found)}`);
    })();
  }

  // Part V's seams. ROTARIS_CAPTURE_NOTICES='<json>@ms;;…': one publication through the REAL store — the same
  // `report`/`acknowledge`/`dismiss`/`clearForRunStart` the product calls, never a shortcut to the channel — so the
  // proof exercises the queue, the record and the scoping rules rather than a stand-in for them.
  // The JSON is `{op:'report'|'acknowledge'|'dismiss'|'run-start', …}`.
  for (const step of steps(process.env['ROTARIS_CAPTURE_NOTICES'])) {
    clocks.timers.after(millis(step.at), () => {
      let parsed: Record<string, unknown>;
      try { parsed = JSON.parse(step.selector) as Record<string, unknown>; }
      catch (cause) { log(`capture: notices at ${step.at} — unreadable step: ${String(cause)}`); return; }
      const op = textOf(parsed['op'] ?? 'report');
      if (op === 'acknowledge') { host.notices.acknowledge(parsed['kind'] as 'info' | 'ok' | 'warn' | 'fail', String(parsed['title']), parsed['body'] === undefined ? undefined : textOf(parsed['body'])); log(`capture: notices at ${step.at} acknowledge ${String(parsed['title'])}`); return; }
      if (op === 'dismiss') { void host.notices.dismiss(parsed['id'] === undefined ? undefined : Number(parsed['id'])).then(() => log(`capture: notices at ${step.at} dismiss ${textOf(parsed['id'] ?? 'current')} → current ${host.notices.current()?.id ?? 'null'}`)); return; }
      if (op === 'run-start') { void host.notices.clearForRunStart(String(parsed['sessionId'])).then(() => log(`capture: notices at ${step.at} run-start ${String(parsed['sessionId'])} → current ${host.notices.current()?.id ?? 'null'}`)); return; }
      void host.notices.report({
        severity: (parsed['severity'] ?? 'info') as NoticeSeverity, title: String(parsed['title']),
        ...(parsed['message'] === undefined ? {} : { message: textOf(parsed['message']) }),
        ...(parsed['detail'] === undefined ? {} : { detail: textOf(parsed['detail']) }),
        ...(parsed['persistent'] === undefined ? {} : { persistent: Boolean(parsed['persistent']) }),
        ...(parsed['sessionId'] === undefined ? {} : { sessionId: textOf(parsed['sessionId']) }),
        ...(parsed['action'] === undefined ? {} : { action: parsed['action'] as { label: string; action: NoticeAction } }),
        ...(parsed['acknowledge'] === undefined ? {} : { acknowledge: parsed['acknowledge'] as { kind: 'info' | 'ok' | 'warn' | 'fail'; body?: string } }),
      }).then((r) => log(`capture: notices at ${step.at} report #${r.id} shown=${r.shown} → current ${host.notices.current()?.id ?? 'null'}`));
    });
  }

  // Part X's seam. ROTARIS_CAPTURE_PROMPTS="history>>text@ms;;stash>>text@ms": one saved-prompt write through the REAL
  // command — the same `prompts.push` a surface sends, so the store, the caps, the duplicate suppression and the library
  // revision are all exercised rather than stood in for. `{n}` before the text pushes n entries with the index appended,
  // which is how a proof reaches REQ-LIBRARY-139's cap without an env var per row.
  for (const step of steps(process.env['ROTARIS_CAPTURE_PROMPTS'])) {
    clocks.timers.after(millis(step.at), settled(async () => {
      const list = step.selector === 'stash' ? 'stash' : 'history';
      const raw = step.arg ?? '';
      const repeat = /^\{(\d+)\}(.*)$/.exec(raw);
      const count = repeat ? Number(repeat[1]) : 1;
      const template = repeat ? repeat[2] ?? '' : raw;
      let failures = 0;
      for (let n = 1; n <= count; n += 1) {
        const outcome = await host.command({ kind: 'prompts.push', list, text: repeat ? `${template}${n}` : template });
        if (!outcome.ok) failures += 1;
      }
      log(`capture: prompts at ${step.at} ${list} ×${count} → ${failures === 0 ? 'ok' : `${failures} refused`}, revision ${host.libraryRevision.value}`);
    }, failed));
  }

  // ROTARIS_CAPTURE_TEXT_AT="needle@ms": whether the document's rendered text contains the needle — a keyword must be
  // matched and never displayed (REQ-SHELL-053).
  for (const step of steps(process.env['ROTARIS_CAPTURE_TEXT_AT'])) {
    clocks.timers.after(millis(step.at), settled(async () => {
      const found = await win.webContents.executeJavaScript(`document.body.innerText.includes(${JSON.stringify(step.selector)})`).catch(() => 'error') as unknown;
      log(`capture: text-at ${step.at} ${JSON.stringify(step.selector)} → ${String(found)}`);
    }, failed));
  }

  // ROTARIS_CAPTURE_ORDER_AT="arm@ms;;read@ms": a mutation log over the document — the instant the palette left the DOM and
  // the instant the shell's view changed, in the order they happened (REQ-SHELL-052: close first, then run).
  for (const step of steps(process.env['ROTARIS_CAPTURE_ORDER_AT'])) {
    clocks.timers.after(millis(step.at), settled(async () => {
      if (step.selector === 'arm') {
        const armed = await win.webContents.executeJavaScript(`(() => { const log = []; const t0 = performance.now(); window.__rotarisOrder = log; const shell = document.querySelector('.app-shell'); const view0 = shell?.getAttribute('data-view'); const mo = new MutationObserver((records) => { for (const r of records) { if (r.type === 'childList') for (const n of r.removedNodes) if (n.nodeType === 1 && (n.matches('[data-testid="command-palette"]') || n.querySelector('[data-testid="command-palette"]'))) log.push({ event: 'palette-removed', at: performance.now() - t0 }); if (r.type === 'attributes' && r.target === shell && r.attributeName === 'data-view') log.push({ event: 'view-changed', from: r.oldValue, to: shell.getAttribute('data-view'), at: performance.now() - t0 }); } }); mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-view'] }); return { armed: true, view: view0, palette: document.querySelector('[data-testid="command-palette"]') !== null }; })()`).catch((cause: unknown) => ({ error: String(cause) })) as unknown;
        log(`capture: order-at ${step.at} arm → ${JSON.stringify(armed)}`);
      } else {
        const read = await win.webContents.executeJavaScript(`({ events: window.__rotarisOrder ?? null, view: document.querySelector('.app-shell')?.getAttribute('data-view'), palette: document.querySelector('[data-testid="command-palette"]') !== null })`).catch((cause: unknown) => ({ error: String(cause) })) as unknown;
        log(`capture: order-at ${step.at} read → ${JSON.stringify(read)}`);
      }
    }, failed));
  }

  // ROTARIS_CAPTURE_RESIZE="WxH@ms": the main window resized to that content size — the 1000×680 minimum of REQ-SHELL-022.
  for (const step of steps(process.env['ROTARIS_CAPTURE_RESIZE'])) {
    clocks.timers.after(millis(step.at), () => {
      const [w, h] = step.selector.split('x').map(Number);
      if (w && h) { win.setContentSize(w, h); log(`capture: resize at ${step.at} → content ${win.getContentSize().join('×')}`); }
    });
  }

  // ROTARIS_CAPTURE_OS_INPUT="click:<selector>@ms;;type:<text>@ms;;where@ms" with ROTARIS_CAPTURE_OS_INPUT_SCRIPT=<ps1>: input
  // delivered by the OPERATING SYSTEM to the first persona window — the cursor moved over the element and a real button
  // click, real keystrokes to whatever window the host holds as foreground (only ever one of ours; the script checks) — so
  // ADR-0048's application modality is observed as the host enforces it. Injected events bypass `setEnabled(false)`
  // (they enter the renderer below the host's input block), which is why this seam exists (ADR-0048's Part W note).
  const osScript = process.env['ROTARIS_CAPTURE_OS_INPUT_SCRIPT'];
  const handleOf = (w: BrowserWindow): string => { const b = w.getNativeWindowHandle(); return b.length >= 8 ? b.readBigUInt64LE(0).toString() : String(b.readUInt32LE(0)); };
  const runOs = (args: string[]): Promise<string> => new Promise((resolve) => {
    if (!osScript) { resolve('no script'); return; }
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', osScript, ...args], { timeout: 20_000, windowsHide: true }, (error, stdout, stderr) => resolve(error ? `error: ${error.message} ${stderr}` : String(stdout).trim()));
  });
  for (const step of steps(process.env['ROTARIS_CAPTURE_OS_INPUT'])) {
    clocks.timers.after(millis(step.at), settled(async () => {
      const e = firstPersona();
      if (!e) { log(`capture: os-input ${step.at} ${step.selector}: no persona window`); return; }
      const own = [handleOf(win), handleOf(e.win)];
      const colon = step.selector.indexOf(':');
      const op = colon === -1 ? step.selector : step.selector.slice(0, colon);
      const arg = colon === -1 ? '' : step.selector.slice(colon + 1);
      if (op === 'click') {
        const local = await e.win.webContents.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(arg)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`).catch(() => null) as { x: number; y: number } | null;
        if (!local) { log(`capture: os-input ${step.at} click ${arg}: no such element in the persona window`); return; }
        const content = e.win.getContentBounds();
        const point = screen.dipToScreenPoint({ x: Math.round(content.x + local.x), y: Math.round(content.y + local.y) });
        e.win.moveTop();
        const out = await runOs(['click', String(point.x), String(point.y), own[0]!, own[1]!]);
        log(`capture: os-input ${step.at} click ${arg} at screen ${point.x},${point.y} (persona hwnd ${own[1]}, enabled=${e.win.isEnabled()}) → ${out}`);
      } else if (op === 'type') {
        const out = await runOs(['type', arg, own[0]!, own[1]!]);
        log(`capture: os-input ${step.at} type ${JSON.stringify(arg)} (persona hwnd ${own[1]}, enabled=${e.win.isEnabled()}) → ${out}`);
      } else {
        const out = await runOs(['where', '0', '0', own[0]!, own[1]!]);
        log(`capture: os-input ${step.at} where (main hwnd ${own[0]}, persona hwnd ${own[1]}, enabled=${e.win.isEnabled()}) → ${out}`);
      }
    }, failed));
  }

  // ROTARIS_CAPTURE_PNG_AT="path@ms;;…": a capture of the painted window at that time, beside the one at the end — the wait
  // header read by eye while the run still waits (Part Q's proof).
  for (const step of steps(process.env['ROTARIS_CAPTURE_PNG_AT'])) {
    void (async () => {
      // `path@~ms` waits for `ROTARIS_CAPTURE_PNG_WHEN` to be on screen first, so the picture is OF something.
      await settleAt(host, step.until ? { ...step, selector: process.env['ROTARIS_CAPTURE_PNG_WHEN'] ?? step.selector, arg: null } : step);
      const image = await win.webContents.capturePage();
      writeFileSync(step.selector, image.toPNG());
      log(`capture: png-at ${step.until ? '~' : ''}${step.at} → ${step.selector}`);
    })();
  }

  // ROTARIS_CAPTURE_PROBE_AT="selector@ms;;…": a probe taken mid-run at that time (the same JSON as the end probes), so a proof
  // can read a state that is gone by the capture — the wait header's countdown (Part Q's proof).
  for (const step of steps(process.env['ROTARIS_CAPTURE_PROBE_AT'])) {
    onStep(host, step, async () => {
      const found = await win.webContents.executeJavaScript(`(() => [...document.querySelectorAll(${JSON.stringify(step.selector)})].map((el) => ({ text: (el.textContent || '').trim().slice(0, 400), data: Object.fromEntries([...el.attributes].filter((a) => a.name.startsWith('data-') || a.name.startsWith('aria-value')).map((a) => [a.name, a.value])) })))()`) as unknown;
      // The label keeps the REQUESTED form, `~` included, so a reader of the log can tell a sampled instant
      // from a waited-for one, and `probes(log, 'probe-at <n>')` in a proof still matches what it asked for.
      log(`capture: probe-at ${step.until ? '~' : ''}${step.at} ${step.selector} → ${JSON.stringify(found)}`);
    });
  }

  // Part AC's seam. ROTARIS_CAPTURE_QUESTION_ELSEWHERE="<option>@ms": the prompt the open stepper is showing, answered from
  // ANOTHER surface — main reads the request id off the stepper and sends `answerQuestion` itself. REQ-CHAT-098 (superseded by PD-CHAT-002) required
  // the modal to close programmatically without emitting a second decision, and the proof asserts exactly that by counting
  // the controls the renderer sent afterwards.
  for (const step of steps(process.env['ROTARIS_CAPTURE_QUESTION_ELSEWHERE'])) {
    clocks.timers.after(millis(step.at), settled(async () => {
      const found = await win.webContents.executeJavaScript('(() => { const el = document.querySelector(\'[data-testid="question-stepper"]\'); return el ? { requestId: el.getAttribute("data-request"), sessionId: el.getAttribute("data-session") } : null; })()') as { requestId: string; sessionId: string } | null;
      if (!found) { log(`capture: question-elsewhere ${step.at} → no stepper on screen`); return; }
      const r = await host.runHost.request({ kind: 'session.control', request: { op: 'answerQuestion', sessionId: found.sessionId, args: { requestId: found.requestId, selected: { [step.selector]: 'answered elsewhere' }, freeform: {} } } }, millis(10_000)).catch(() => null);
      log(`capture: question-elsewhere ${step.at} ${found.requestId} → ${r && r.kind === 'control.result' ? (r.result.ok ? 'delivered' : 'false') : 'undelivered'}`);
    }, failed));
  }

  // Part AA's seam. ROTARIS_CAPTURE_DRAG_AT="selector@ms;;…": a REAL pointer selection across the matched element — press just
  // inside its top-left, move, release just inside its bottom-right — then the resulting document selection logged.
  // REQ-CHAT-075 requires selection "in every row category including rows whose body is rendered Markdown", and a Range set
  // by script would prove the document model rather than the pointer.
  for (const step of steps(process.env['ROTARIS_CAPTURE_DRAG_AT'])) {
    clocks.timers.after(millis(step.at), settled(async () => {
      const box = await win.webContents.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(step.selector)}); if (!el) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`) as { x: number; y: number; width: number; height: number } | null;
      if (!box) { log(`capture: drag-at ${step.at} ${step.selector} → no such element`); return; }
      const from = { x: Math.round(box.x + 2), y: Math.round(box.y + 4) };
      const to = { x: Math.round(box.x + box.width - 2), y: Math.round(box.y + box.height - 4) };
      win.webContents.sendInputEvent({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1 });
      win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round((from.x + to.x) / 2), y: Math.round((from.y + to.y) / 2), button: 'left' });
      win.webContents.sendInputEvent({ type: 'mouseMove', x: to.x, y: to.y, button: 'left' });
      win.webContents.sendInputEvent({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1 });
      await pause(host, 120);
      const selected = await win.webContents.executeJavaScript('String(document.getSelection() ?? "")') as string;
      log(`capture: drag-at ${step.at} ${step.selector} → ${JSON.stringify(selected)}`);
    }, failed));
  }

  // ROTARIS_CAPTURE_GRIP_DRAG="selector>>dx,dy@ms;;…" (fin42): a REAL pointer drag of the matched element's resize grip — press
  // just inside its bottom-right corner, move by (dx, dy) in six steps, release — then the box before and after logged.
  // PD-ORCH-002 revision 3 lets a user drag the gate's revision field taller; `plan-gate-proof` had set the height a drag sets
  // by script, which proves the layout and not the pointer. `@~ms` waits for the selector (the offset is not matched as text).
  for (const step of steps(process.env['ROTARIS_CAPTURE_GRIP_DRAG'])) {
    void (async () => {
      await settleAt(host, { ...step, arg: null });
      const by = gripOffset(step.arg);
      if (!by) { log(`capture: grip-drag ${step.selector} → the offset "${step.arg ?? ''}" is not dx,dy`); return; }
      const read = `(() => { const el = document.querySelector(${JSON.stringify(step.selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`;
      await win.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(step.selector)})?.scrollIntoView({ block: 'nearest' })`);
      const before = await win.webContents.executeJavaScript(read) as { x: number; y: number; width: number; height: number } | null;
      if (!before) { log(`capture: grip-drag ${step.selector} → no such element`); return; }
      const from = { x: Math.round(before.x + before.width - 3), y: Math.round(before.y + before.height - 3) };
      win.webContents.sendInputEvent({ type: 'mouseMove', x: from.x, y: from.y });
      win.webContents.sendInputEvent({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1 });
      for (let i = 1; i <= 6; i += 1) {
        await pause(host, 16);
        win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(from.x + (by.dx * i) / 6), y: Math.round(from.y + (by.dy * i) / 6), button: 'left' });
      }
      win.webContents.sendInputEvent({ type: 'mouseUp', x: from.x + by.dx, y: from.y + by.dy, button: 'left', clickCount: 1 });
      await pause(host, 150);
      const after = await win.webContents.executeJavaScript(read) as { width: number; height: number } | null;
      log(`capture: grip-drag ${step.selector} → ${JSON.stringify({ before: { width: Math.round(before.width), height: Math.round(before.height) }, after: after === null ? null : { width: Math.round(after.width), height: Math.round(after.height) } })}`);
    })();
  }

  // ROTARIS_CAPTURE_SHOT="path@ms;;…": a PNG of the main window at that time, so a proof can keep a dialog mid-flow (the
  // checkpoint proof's confirmation dialog, REQ-GIT-097); the final capture still happens at the end.
  for (const step of steps(process.env['ROTARIS_CAPTURE_SHOT'])) {
    clocks.timers.after(millis(step.at), settled(async () => {
      try {
        // The same probes as the final capture, logged under a `shot-probe` prefix, so what the dialog showed is asserted, not eyeballed.
        for (const selector of parseSelectors(process.env['ROTARIS_CAPTURE_PROBE'])) {
          const found = await win.webContents.executeJavaScript(`(() => [...document.querySelectorAll(${JSON.stringify(selector)})].map((el) => ({ text: (el.tagName === 'TEXTAREA' ? el.value : (el.textContent || '')).trim().slice(0, 600), data: Object.fromEntries([...el.attributes].filter((a) => a.name.startsWith('data-') || a.name.startsWith('aria-') || a.name === 'disabled' || a.name === 'title').map((a) => [a.name, a.value])) })))()`) as unknown;
          log(`capture: shot-probe ${selector} → ${JSON.stringify(found)}`);
        }
        writeFileSync(step.selector, (await win.webContents.capturePage()).toPNG());
        log(`captured shot ${step.selector}`);
      } catch (cause) { log(`capture: shot ${step.selector} failed: ${String(cause)}`); }
    }, failed));
  }

  // Part R's seams. ROTARIS_CAPTURE_WINDOWS_AT="ms;;ms": the registry's persona windows — title, size, visible, minimized —
  // logged as JSON (REQ-SHELL-072/076/078). ROTARIS_CAPTURE_PERSONA_PNG_AT="path@ms" and
  // ROTARIS_CAPTURE_PERSONA_PROBE_AT="selector@ms": a capture of, and a probe inside, the FIRST persona window.
  // ROTARIS_CAPTURE_PERSONA_CLOSE_AT="ms": the user's close of that window (hides it). ROTARIS_CAPTURE_PERSONA_STEER="text@ms":
  // the steer card's text set and "Send steer" clicked inside it (REQ-MONITOR-070). ROTARIS_CAPTURE_PERSONA_CLICKS="selector@ms;;…":
  // the first element matching the selector clicked inside that window (its `click()`, so the handler has run when the
  // line is logged) — a tab, the run instance's Cancel and its confirmation (acceptance A35, REQ-MONITOR-127/130).
  // ROTARIS_CAPTURE_VIEWS="view@ms;;view@ms": that view's Ctrl+<digit> at each time — a sequence of views in one launch (the
  // parity probes of REQ-MONITOR-038). A view is written as `ROTARIS_CAPTURE_VIEW` writes it: its identifier, or its place.
  for (const step of steps(process.env['ROTARIS_CAPTURE_VIEWS'])) {
    const place = captureViewPosition(step.selector);
    if (place === null || place === 0) { log(`capture: ROTARIS_CAPTURE_VIEWS names no primary view: ${step.selector}`); continue; }
    clocks.timers.after(millis(step.at), () => {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: String(place), modifiers: ['control'] });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: String(place), modifiers: ['control'] });
      log(`capture: view ${step.selector} at ${step.at}`);
    });
  }

  /**
   * ROTARIS_CAPTURE_OPEN_AT="<sessionId>@ms;;…": the same route the resume seam takes — the title bar's "Sessions"
   * control, then that row's "Open" — repeated, so ONE process can hold three transcripts of different lengths in
   * turn. ADR-0045's element-count invariant is a within-iteration claim, so measuring it across three processes
   * would not be measuring it at all.
   */
  for (const step of steps(process.env['ROTARIS_CAPTURE_OPEN_AT'])) {
    clocks.timers.after(millis(step.at), settled(async () => {
      const control = await centre(win, `document.querySelector('.title-bar__sessions')`);
      if (!control) { log(`capture: open-at ${step.at}: no "Sessions" control on screen`); return; }
      clickAt(win, control);
      await pause(host, 700);
      const open = await centre(win, `document.querySelector('.session-browser tr[data-session-id=${JSON.stringify(step.selector)}] button')`);
      if (!open) { log(`capture: open-at ${step.at}: no session row for "${step.selector}"`); return; }
      clickAt(win, open);
      log(`capture: open-at ${step.at} opened session "${step.selector}"`);
    }, failed));
  }

  /**
   * Part Z's seams.
   *
   * ROTARIS_CAPTURE_EVAL_AT="<expression>@ms": one expression evaluated in the renderer at that time and logged
   * as JSON. The transcript proof reads ADR-0045's structural counts, the replica's six row-level counters and
   * the apply-to-paint samples through it, and drives the scroller with it — all of which are values the product
   * already computes for itself. It reads and moves nothing a user cannot reach; the counting rule it calls
   * (`window.__rotarisCounts`) is the product's ONE definition (ADR-0045's closing obligation), not a restatement.
   *
   * `<expression>>>selector@~ms` reads as soon as the selector matches, giving up at `ms`. A reading taken at an
   * appointment is the right shape for watching a value CHANGE — which is why the plain form stays and the poll
   * schedules keep using it — and the wrong shape for reading the state left behind by something the product did
   * when it was ready: that read has a precondition, and pinning it to a clock reports whatever the clock found.
   */
  for (const step of steps(process.env['ROTARIS_CAPTURE_EVAL_AT'])) {
    void (async () => {
      if (step.until) await settleAt(host, { selector: step.arg ?? '*', arg: null, at: step.at, until: true, ...(step.from === undefined ? {} : { from: step.from }) });
      else await pause(host, step.at);
      const found = await win.webContents.executeJavaScript(`(async () => { try { return await (${step.selector}); } catch (cause) { return { error: String(cause) }; } })()`).catch((cause: unknown) => ({ error: String(cause) })) as unknown;
      log(`capture: eval-at ${step.at} ${step.selector} → ${JSON.stringify(found)}`);
    })();
  }

  /**
   * ROTARIS_CAPTURE_GAP_AT="count@ms": `count` transcript publications delivered to the window with a sequence
   * number far above the one it expects — the deliberately dropped publication of ADR-0046 consequence 2, which
   * is the only way step 0's branch is ever executed. The FIRST is the gap the surface refuses; the rest arrive
   * while it is reconciling and are dropped by the subscription handler without reaching the apply stage, which
   * is what makes exactly one `refused` and one `reset` a property of the fixture rather than of arrival timing
   * (REQ-UIBENCH-083). The payloads are well formed; only the number is wrong.
   */
  for (const step of steps(process.env['ROTARIS_CAPTURE_GAP_AT'])) {
    clocks.timers.after(millis(step.at), () => {
      const followed = host.followedSessionId();
      if (!followed) { log(`capture: gap-at ${step.at}: no session followed`); return; }
      const count = Math.max(1, Number(step.selector) || 1);
      for (let i = 0; i < count; i += 1) {
        win.webContents.send(CHANNEL.transcriptIncrement, {
          v: CONTRACT_SCHEMA_VERSION, sessionId: followed, seq: 1_000_000 + i, earliestChanged: 0, rows: [], diffs: [], personas: [],
        });
      }
      log(`capture: gap-at ${step.at} → ${count} publications numbered from 1000000`);
    });
  }

  /**
   * ROTARIS_CAPTURE_CONFIG_PAIR_AT="<patch JSON>>><patch JSON>@ms": two configuration writes made from elsewhere, landing
   * together. Each patch goes through the renderer's own `config.setField`, one after the other, and main announces each
   * reloaded snapshot as it announces every write; the window's `config:changed` deliveries are held while the two writes
   * run and then handed over in one synchronous loop — two announcements in one tick, the arrival two quick writes (or a
   * write and a sign-in's reload) can produce and a timed click never does. The snapshots are the real ones, in their real
   * order; only their delivery is bunched (REQ-CONFIG-419, `docs/archive/defects/two-quick-configuration-reloads-mark-settings-unsaved.md`).
   */
  for (const step of steps(process.env['ROTARIS_CAPTURE_CONFIG_PAIR_AT'])) {
    clocks.timers.after(millis(step.at), settled(async () => {
      const contents = win.webContents;
      const send = contents.send.bind(contents);
      const held: unknown[][] = [];
      contents.send = (channel: string, ...args: unknown[]) => { if (channel === CHANNEL.configChanged) held.push(args); else send(channel, ...args); };
      const written: boolean[] = [];
      try {
        for (const patch of [step.selector, step.arg ?? '{}']) written.push((await host.command({ kind: 'config.setField', patch: JSON.parse(patch) as unknown })).ok);
      } finally {
        contents.send = send;
      }
      for (const args of held) send(CHANNEL.configChanged, ...args);
      log(`capture: config-pair-at ${step.at} → writes ${JSON.stringify(written)}, ${held.length} announcements delivered in one tick`);
    }, failed));
  }

  // ROTARIS_CAPTURE_RECONCILE_AT="ms;;ms": a whole read of the followed session at that time — one publication while a chosen
  // view is visible, for REQ-MONITOR-038's refresh measurement on a stored record.
  for (const step of steps(process.env['ROTARIS_CAPTURE_RECONCILE_AT'])) {
    clocks.timers.after(millis(step.at), () => {
      const followed = host.followedSessionId();
      if (followed) { void host.command({ kind: 'session.reconcile', sessionId: followed }); log(`capture: reconcile at ${step.at}`); }
      else log(`capture: reconcile at ${step.at}: no session followed`);
    });
  }

  for (const step of steps(process.env['ROTARIS_CAPTURE_WINDOWS_AT'])) {
    clocks.timers.after(millis(step.at), () => { log(`capture: windows-at ${step.at} → ${JSON.stringify(host.personaWindows.list())}`); });
  }

  for (const step of steps(process.env['ROTARIS_CAPTURE_PERSONA_PNG_AT'])) {
    clocks.timers.after(millis(step.at), settled(async () => {
      const e = firstPersona();
      if (!e) { log(`capture: persona-png-at ${step.at}: no persona window`); return; }
      try { writeFileSync(step.selector, (await e.win.webContents.capturePage()).toPNG()); log(`capture: persona-png-at ${step.at} → ${step.selector} ("${e.persona}")`); } catch (cause) { log(`capture: persona-png-at failed: ${String(cause)}`); }
    }, failed));
  }

  // `selector>>text@from~ms`, the waiting form the main window's probes take: the first persona window is read once an element
  // matching the selector (with that exact text, when one is given) is in it, or at the deadline — a reading with a
  // precondition, where a fixed instant reports whatever the clock found (compression-proof's `root-and-child`, which reads
  // the run-wide compression count once the run has counted both compressions, REQ-MONITOR-086/281). The label keeps the
  // requested form, `~` included, as `probe-at`'s does.
  //
  // A fixed-instant probe (`selector@ms`) reads a PAINTED window: from its instant it waits until the first persona window
  // exists and has painted a frame carrying a whole-session update (`__rotarisPersonaPainted`, the mark main's paint
  // measurement reads), bounded at 5 s like that measurement, and when it had to wait it says how long, so the instant a
  // reading was really taken is in the log. Until 2026-10-02 it read whatever was there at the instant: mission-proof item 8
  // read `[]` at 6.5 s from a window a loaded host created 1.6 s after the click and painted after the probe
  // (docs/archive/defects/mission-proofs-reconcile-launch-probes-the-persona-window-before-its-first-paint.md). The paint
  // check and the reading are one evaluation, so a window already painted is read at its instant, as before.
  const personaRead = (probe: string): Promise<unknown> => { const e = firstPersona(); return e ? e.win.webContents.executeJavaScript(probe) : Promise.resolve(false); };
  const PERSONA_PAINT_BOUND_MS = 5_000;
  for (const step of steps(process.env['ROTARIS_CAPTURE_PERSONA_PROBE_AT'])) {
    void (async () => {
      await settleAt(host, step, personaRead);
      const label = `${step.until ? '~' : ''}${step.at}`;
      const script = `(() => ({ painted: window.__rotarisPersonaPainted != null, found: [...document.querySelectorAll(${JSON.stringify(step.selector)})].map((el) => ({ text: (el.tagName === 'TEXTAREA' ? el.value : (el.textContent || '')).trim().slice(0, 400), data: Object.fromEntries([...el.attributes].filter((a) => a.name.startsWith('data-') || a.name.startsWith('aria-') || a.name === 'title').map((a) => [a.name, a.value])) })) }))()`;
      const from = clocks.monotonic.now();
      // Whether the first evaluation found the window unpainted: only then did the probe wait, and only then is a wait reported.
      let deferred = false;
      for (;;) {
        const e = firstPersona();
        const read = e ? await e.win.webContents.executeJavaScript(script).catch((cause: unknown) => ({ painted: true, found: `error: ${String(cause)}` })) as { painted: boolean; found: unknown } : null;
        const waited = Math.round(clocks.monotonic.now() - from);
        // The waiting form has already read its precondition in the window; only a fixed instant waits for the paint.
        if (read && (read.painted || step.until)) {
          if (deferred) log(`capture: persona-probe-at ${label} ${step.selector} waited ${waited} ms for the window's first paint`);
          log(`capture: persona-probe-at ${label} ${step.selector} → ${JSON.stringify(read.found)}`);
          return;
        }
        if (step.until || waited >= PERSONA_PAINT_BOUND_MS) {
          if (!step.until) log(`capture: persona-probe-at ${label} ${step.selector} waited ${waited} ms for the window's first paint: not observed`);
          log(`capture: persona-probe-at ${label} ${step.selector} → ${read ? JSON.stringify(read.found) : 'null'}`);
          return;
        }
        deferred = true;
        await pause(host, 20);
      }
    })();
  }

  for (const step of steps(process.env['ROTARIS_CAPTURE_PERSONA_CLOSE_AT'])) {
    clocks.timers.after(millis(step.at), () => { const e = firstPersona(); if (e) { e.win.close(); log(`capture: persona-close-at ${step.at} ("${e.persona}") → visible=${e.win.isVisible()} destroyed=${e.win.isDestroyed()}`); } else log(`capture: persona-close-at ${step.at}: no persona window`); });
  }

  for (const step of steps(process.env['ROTARIS_CAPTURE_PERSONA_STEER'])) {
    clocks.timers.after(millis(step.at), settled(async () => {
      const e = firstPersona();
      if (!e) { log(`capture: persona-steer-at ${step.at}: no persona window`); return; }
      const done = await e.win.webContents.executeJavaScript(`(() => { const el = document.querySelector('[data-testid="persona-steer"]'); if (!el) return 'no box'; const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; setter.call(el, ${JSON.stringify(step.selector)}); el.dispatchEvent(new Event('input', { bubbles: true })); const b = document.querySelector('[data-testid="persona-send"]'); if (!b) return 'no send'; b.click(); return 'sent'; })()`).catch((cause: unknown) => `error: ${String(cause)}`) as string;
      log(`capture: persona-steer-at ${step.at} → ${done}`);
    }, failed));
  }

  for (const step of steps(process.env['ROTARIS_CAPTURE_PERSONA_CLICKS'])) {
    clocks.timers.after(millis(step.at), settled(async () => {
      const e = firstPersona();
      if (!e) { log(`capture: persona-click-at ${step.at} ${step.selector}: no persona window`); return; }
      const done = await e.win.webContents.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(step.selector)}); if (!el) return 'absent'; el.click(); return 'clicked'; })()`).catch((cause: unknown) => `error: ${String(cause)}`) as string;
      log(`capture: persona-click-at ${step.at} ${step.selector} → ${done}`);
    }, failed));
  }

  // ROTARIS_CAPTURE_QUIT_MS: a user-initiated close of the main window at that time — the quit path of REQ-MONITOR-131, not the capture's exit.
  const quitAt = Number(process.env['ROTARIS_CAPTURE_QUIT_MS'] ?? 0);
  if (quitAt > 0) clocks.timers.after(millis(quitAt), () => { log('capture: closing the main window (user-initiated)'); win.close(); });

  // ROTARIS_CAPTURE_SELECT="selector>>value@ms;;…": a value chosen in a select, for the configuration proof.
  //
  // TWO control kinds, because the product has two and a seam that knows only one silently drives nothing.
  // A native `<select>` takes the value through the prototype setter and a `change` event. The design
  // system's `SearchableSelect` is a button plus a listbox, so it is driven the way a person drives it:
  // the trigger is clicked, and the `[role="option"]` carrying the wanted `data-value` is clicked in the
  // panel that opens. The panel appears on a React update, so the option is looked for on the next frame.
  //
  // The reason this exists: `config-proof`'s models scenario named `select[aria-label="Model for …"]` and
  // the control had become a `SearchableSelect`, so the step logged `no such control`, the launch carried on,
  // and the proof failed five assertions later on a file that was missing the key nobody had chosen.
  // `@ms` chooses at that instant; `@~ms` chooses as soon as the control is drawn, giving up at `ms` (`selectWait`).
  for (const step of steps(process.env['ROTARIS_CAPTURE_SELECT'])) {
    onStep(host, selectWait(step), async () => {
      const outcome = await win.webContents.executeJavaScript(`(async () => {
        const el = document.querySelector(${JSON.stringify(step.selector)});
        if (!el) return 'no such control';
        const wanted = ${JSON.stringify(step.arg ?? '')};
        if (el instanceof HTMLSelectElement) {
          // A disabled select, or one without the wanted option, keeps its value: say so rather than "chosen".
          if (el.disabled) return 'disabled';
          if (![...el.options].some((o) => o.value === wanted)) return 'no such option';
          const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
          setter.call(el, wanted);
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return 'chosen';
        }
        el.click();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const option = document.querySelector('[role="option"][data-value=' + JSON.stringify(wanted) + ']');
        if (!option) return 'no such option';
        option.click();
        return 'chosen';
      })()`) as string;
      log(`capture: select ${step.selector} = ${step.arg ?? ''} → ${outcome}`);
    });
  }

  // ROTARIS_CAPTURE_STOP_MS: press the stop control with a real click at its measured position (REQ-SESSION-186).
  const stopAt = Number(process.env['ROTARIS_CAPTURE_STOP_MS'] ?? 0);
  if (options.prompt && stopAt > 0) {
    clocks.timers.after(millis(stopAt), settled(async () => {
      const rect = await win.webContents.executeJavaScript(`(() => { const b = document.querySelector('.composer__actions .btn-danger'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, label: b.textContent }; })()`) as { x: number; y: number; label: string } | null;
      if (!rect) { log('capture: no stop control on screen'); return; }
      clickAt(win, rect);
      log(`capture: clicked "${rect.label}" at ${Math.round(rect.x)},${Math.round(rect.y)}`);
    }, failed));
  }
}
