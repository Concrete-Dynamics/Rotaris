import { afterEach, describe, expect, it } from 'vitest';
import { FakeClock } from '@rotaris/kernel';
import type { CaptureHost } from './host.js';
import { submitEvents, textEvents } from './probe.js';
import { captureViewPosition, installSeams } from './seams.js';

/**
 * The scriptable seams, driven against a window stand-in whose document is a small model: the few facts a seam reads
 * (a point, a class) answered from state the stand-in's own input events change, so a press lands where the model's
 * layout says it lands and not where the seam hoped it would.
 */

const VARIABLES = ['ROTARIS_CAPTURE_VIEW', 'ROTARIS_CAPTURE_VIEW_MS', 'ROTARIS_CAPTURE_SETTINGS', 'ROTARIS_CAPTURE_TYPE', 'ROTARIS_CAPTURE_TYPE_AT', 'ROTARIS_CAPTURE_PERSONA_PROBE_AT'] as const;
const saved = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
afterEach(() => {
  for (const v of VARIABLES) { if (saved[v] === undefined) delete process.env[v]; else process.env[v] = saved[v]; }
});

/** Settings' categories in their drawn order (`SETTINGS_CATEGORIES`), one 40 px row each; the model draws no group heading, which the seam never reads. */
const CATEGORIES = ['Models', 'Personas', 'Runtime', 'Interface', 'Display', 'Skills', 'Instructions', 'Hooks', 'MCP Servers', 'Plugins', 'Tools', 'Project', 'About'];
const ROW = 40;
const TOP = 100;

/**
 * Settings as the seam meets it: Ctrl+6 opens it on Models (PD-SHELL-015 clause 3), a press selects the category under the pointer, and a
 * notice banner drawn above the view moves the whole list down by `shiftBy` — in the SAME instant as the seam's
 * first read, which is what `code-intel-proof`'s `setup-again` met on 2026-09-29.
 */
function settings(options: { shiftOnFirstRead: number; deflectEveryRead?: boolean }) {
  const clock = new FakeClock();
  const lines: string[] = [];
  let open = false;
  let selected = 'Models';
  let shift = 0;
  let reads = 0;
  const presses: { x: number; y: number; landed: string | null }[] = [];
  const rowAt = (y: number) => { const i = Math.floor((y - TOP - shift) / ROW); return i >= 0 && i < CATEGORIES.length ? CATEGORIES[i]! : null; };
  const webContents = {
    sendInputEvent: (event: { type: string; keyCode?: string; modifiers?: string[]; x?: number; y?: number }) => {
      if (event.type === 'keyDown' && event.keyCode === '6' && event.modifiers?.includes('control')) open = true;
      if (event.type === 'mouseUp' && event.y !== undefined) {
        const landed = rowAt(event.y);
        presses.push({ x: event.x ?? 0, y: event.y, landed });
        if (landed) selected = landed;
      }
    },
    executeJavaScript: (script: string) => {
      if (!open || !script.includes('.nav-list__item')) return Promise.resolve(null);
      const label = CATEGORIES.find((c) => script.includes(JSON.stringify(c)));
      if (!label) return Promise.resolve(null);
      const answer = { x: 80, y: TOP + shift + CATEGORIES.indexOf(label) * ROW + ROW / 2, selected: selected === label };
      reads += 1;
      if (reads === 1) shift += options.shiftOnFirstRead;
      else if (options.deflectEveryRead) shift += ROW;
      return Promise.resolve(answer);
    },
  };
  const host = { win: { webContents }, clocks: clock, log: (m: string) => { lines.push(m); }, personaWindows: { list: () => [] } } as unknown as CaptureHost;
  return { host, clock, lines, presses, selected: () => selected };
}

/** Advances the fake clock in small steps, letting the seam's awaited renderer answers settle between them. */
async function run(clock: FakeClock, ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 10) {
    clock.advance(10);
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  }
}

describe('ROTARIS_CAPTURE_VIEW=settings selects the Settings category it names, and says so (seams.ts)', () => {
  it('presses again when a notice drawn in the same instant deflects the first press onto the category above', async () => {
    process.env['ROTARIS_CAPTURE_VIEW'] = 'settings';
    process.env['ROTARIS_CAPTURE_SETTINGS'] = 'MCP Servers';
    delete process.env['ROTARIS_CAPTURE_VIEW_MS'];
    const s = settings({ shiftOnFirstRead: ROW });
    installSeams(s.host, { prompt: undefined, resumeWanted: undefined });
    await run(s.clock, 3_000);
    // The first press went where the list WAS: one row above here (the recorded red, under a taller banner, two).
    expect(s.presses[0]?.landed).toBe('Hooks');
    expect(s.selected()).toBe('MCP Servers');
    expect(s.presses).toHaveLength(2);
    expect(s.lines.some((l) => /Settings category "MCP Servers" selected after 2 presses/.test(l))).toBe(true);
  });

  it('presses once when nothing moves, and not at all when the category is already the selected one', async () => {
    process.env['ROTARIS_CAPTURE_VIEW'] = 'settings';
    process.env['ROTARIS_CAPTURE_SETTINGS'] = 'Runtime';
    const once = settings({ shiftOnFirstRead: 0 });
    installSeams(once.host, { prompt: undefined, resumeWanted: undefined });
    await run(once.clock, 3_000);
    expect(once.presses.map((p) => p.landed)).toEqual(['Runtime']);
    expect(once.lines.some((l) => /Settings category "Runtime" selected after 1 press /.test(l))).toBe(true);

    process.env['ROTARIS_CAPTURE_SETTINGS'] = 'Models';
    const none = settings({ shiftOnFirstRead: 0 });
    installSeams(none.host, { prompt: undefined, resumeWanted: undefined });
    await run(none.clock, 3_000);
    expect(none.presses).toEqual([]);
    expect(none.selected()).toBe('Models');
  });

  it('logs that the category never became selected when every press is deflected, and stops pressing at the deadline', async () => {
    process.env['ROTARIS_CAPTURE_VIEW'] = 'settings';
    process.env['ROTARIS_CAPTURE_SETTINGS'] = 'Project';
    const s = settings({ shiftOnFirstRead: ROW, deflectEveryRead: true });
    installSeams(s.host, { prompt: undefined, resumeWanted: undefined });
    await run(s.clock, 10_000);
    expect(s.selected()).not.toBe('Project');
    expect(s.lines.some((l) => /Settings category "Project" never selected within 5000 ms/.test(l))).toBe(true);
    const pressed = s.presses.length;
    await run(s.clock, 2_000);
    expect(s.presses).toHaveLength(pressed);
  });
});

/** A window that records the input events it is sent, and nothing else. */
function typing() {
  const clock = new FakeClock();
  const sent: { type: string; keyCode: string; modifiers?: string[] }[] = [];
  const host = { win: { webContents: { sendInputEvent: (e: { type: string; keyCode: string; modifiers?: string[] }) => { sent.push(e); }, executeJavaScript: () => Promise.resolve(null) } }, clocks: clock, log: () => undefined, personaWindows: { list: () => [] } } as unknown as CaptureHost;
  for (const v of VARIABLES) delete process.env[v];
  return { host, clock, sent };
}

describe('the TYPE and TYPE_AT seams type a line break as Shift+Enter (REQ-CHAT-001; docs/archive/defects/the-driver-and-the-type-seams-type-a-newline-as-a-character.md)', () => {
  it('REQ-CHAT-001: ROTARIS_CAPTURE_TYPE sends no `\\n` character, keeps each break as Shift+Enter, and submits once at the end', () => {
    const t = typing();
    process.env['ROTARIS_CAPTURE_TYPE'] = 'one\ntwo@100';
    installSeams(t.host, { prompt: undefined, resumeWanted: undefined });
    t.clock.advance(100);
    expect(t.sent).toEqual(submitEvents('one\ntwo', 'char'));
    expect(t.sent.some((e) => e.keyCode === '\n')).toBe(false);
    expect(t.sent.filter((e) => e.type === 'char' && e.keyCode === 'Return' && e.modifiers?.includes('shift'))).toHaveLength(1);
  });

  it('REQ-CHAT-001: `>>no-enter` leaves the multi-line text in the control, unsubmitted', () => {
    const t = typing();
    process.env['ROTARIS_CAPTURE_TYPE'] = 'one\ntwo>>no-enter@100';
    installSeams(t.host, { prompt: undefined, resumeWanted: undefined });
    t.clock.advance(100);
    expect(t.sent).toEqual(textEvents('one\ntwo', 'char'));
    expect(t.sent.some((e) => e.keyCode === 'Return' && e.modifiers === undefined)).toBe(false);
  });

  it('REQ-CHAT-001: ROTARIS_CAPTURE_TYPE_AT keeps its keyDown/char/keyUp per character and sends a break as Shift+Enter', () => {
    const t = typing();
    process.env['ROTARIS_CAPTURE_TYPE_AT'] = 'a\r\nb@100';
    installSeams(t.host, { prompt: undefined, resumeWanted: undefined });
    t.clock.advance(100);
    expect(t.sent).toEqual([
      { type: 'keyDown', keyCode: 'a' }, { type: 'char', keyCode: 'a' }, { type: 'keyUp', keyCode: 'a' },
      ...['keyDown', 'char', 'keyUp'].map((type) => ({ type, keyCode: 'Return', modifiers: ['shift'] })),
      { type: 'keyDown', keyCode: 'b' }, { type: 'char', keyCode: 'b' }, { type: 'keyUp', keyCode: 'b' },
    ]);
  });
});

/**
 * The first persona window as the persona seams meet it: absent until `open()`, then a document holding one element whose
 * text the test sets (null: nothing drawn yet), and the renderer's paint mark (`__rotarisPersonaPainted`), null until
 * `paint()`. Every script the seam evaluates in it is recorded.
 */
function personaWindow() {
  const clock = new FakeClock();
  const lines: string[] = [];
  const doc: { text: string | null; painted: { at: number; seq: number; agents: number } | null; open: boolean } = { text: null, painted: null, open: false };
  const scripts: string[] = [];
  const win = {
    isDestroyed: () => false,
    webContents: {
      executeJavaScript: (code: string) => {
        scripts.push(code);
        const found = doc.text === null ? [] : [{ text: doc.text, data: {} }];
        if (code.includes('painted: window.__rotarisPersonaPainted')) return Promise.resolve({ painted: doc.painted !== null, found });
        if (code.includes('__rotarisPersonaPainted')) return Promise.resolve(doc.painted);
        if (code.includes('.some((x) =>')) {
          const want = /x\.textContent\.trim\(\) === ("(?:[^"\\]|\\.)*")/.exec(code);
          return Promise.resolve(doc.text !== null && (want ? JSON.parse(want[1]!) === doc.text : true));
        }
        return Promise.resolve(found);
      },
    },
  };
  const host = {
    win: { webContents: { executeJavaScript: () => Promise.resolve(null), sendInputEvent: () => undefined } }, clocks: clock, log: (m: string) => { lines.push(m); },
    personaWindows: { list: () => (doc.open ? [{ persona: 'orchestrator' }] : []), entry: () => (doc.open ? { persona: 'orchestrator', win } : undefined) },
  } as unknown as CaptureHost;
  for (const v of VARIABLES) delete process.env[v];
  return { host, clock, lines, doc, scripts };
}

describe('ROTARIS_CAPTURE_PERSONA_PROBE_AT reads the first persona window (seams.ts)', () => {
  /*
   * docs/archive/defects/mission-proofs-reconcile-launch-probes-the-persona-window-before-its-first-paint.md: mission-proof
   * item 8 read the window once at 6.5 s, and under a load average of about 15 the window was created 1.6 s after the click
   * and painted its first frame after the probe, which read `[]` (REQ-MONITOR-213's assertion then failed on a window that
   * had not been drawn). A fixed-instant probe now waits, from its instant, for the window's first paint — bounded at 5 s,
   * the bound main's own paint measurement uses — and says how long it waited.
   */
  it('REQ-MONITOR-213: a fixed-instant probe waits for a window created and painted after its instant, and says how long', async () => {
    const p = personaWindow();
    process.env['ROTARIS_CAPTURE_PERSONA_PROBE_AT'] = '[data-testid="persona-agent-state"]@6500';
    installSeams(p.host, { prompt: undefined, resumeWanted: undefined });
    await run(p.clock, 6_600);
    // The instant has passed and no window exists yet: nothing is read.
    expect(p.lines.filter((l) => l.startsWith('capture: persona-probe-at'))).toEqual([]);
    p.doc.open = true;
    p.doc.text = null;
    await run(p.clock, 400);
    expect(p.lines.filter((l) => l.startsWith('capture: persona-probe-at'))).toEqual([]);
    p.doc.text = 'cancelled';
    p.doc.painted = { at: 0, seq: 3, agents: 4 };
    await run(p.clock, 100);
    const read = p.lines.filter((l) => l.startsWith('capture: persona-probe-at'));
    expect(read.at(-1)).toBe('capture: persona-probe-at 6500 [data-testid="persona-agent-state"] → [{"text":"cancelled","data":{}}]');
    expect(read[0]).toMatch(/^capture: persona-probe-at 6500 \[data-testid="persona-agent-state"\] waited \d+ ms for the window's first paint$/);
    expect(Number(/waited (\d+) ms/.exec(read[0]!)![1])).toBeGreaterThanOrEqual(400);
  });

  it('a window already painted at the instant is read at the instant, with no wait reported', async () => {
    const p = personaWindow();
    process.env['ROTARIS_CAPTURE_PERSONA_PROBE_AT'] = '[data-testid="persona-agent-state"]@1000';
    p.doc.open = true;
    p.doc.painted = { at: 0, seq: 1, agents: 1 };
    p.doc.text = 'running';
    installSeams(p.host, { prompt: undefined, resumeWanted: undefined });
    await run(p.clock, 1_050);
    expect(p.lines.filter((l) => l.startsWith('capture: persona-probe-at'))).toEqual(['capture: persona-probe-at 1000 [data-testid="persona-agent-state"] → [{"text":"running","data":{}}]']);
  });

  it('gives up 5 s after the instant when the window never paints, and reads what is there', async () => {
    const p = personaWindow();
    process.env['ROTARIS_CAPTURE_PERSONA_PROBE_AT'] = '[data-testid="persona-agent-state"]@1000';
    installSeams(p.host, { prompt: undefined, resumeWanted: undefined });
    await run(p.clock, 5_900);
    expect(p.lines.filter((l) => l.startsWith('capture: persona-probe-at'))).toEqual([]);
    await run(p.clock, 300);
    expect(p.lines.filter((l) => l.startsWith('capture: persona-probe-at'))).toEqual([
      'capture: persona-probe-at 1000 [data-testid="persona-agent-state"] waited 5000 ms for the window\'s first paint: not observed',
      'capture: persona-probe-at 1000 [data-testid="persona-agent-state"] → null',
    ]);
  });

  it('REQ-MONITOR-086/281: the waiting form `selector>>text@~ms` reads the window once the element holds that text, the label keeping the `~`', async () => {
    const p = personaWindow();
    process.env['ROTARIS_CAPTURE_PERSONA_PROBE_AT'] = '[data-testid="persona-compressions"]>>2 compressions across the run.@~60000';
    installSeams(p.host, { prompt: undefined, resumeWanted: undefined });
    await run(p.clock, 500);
    p.doc.open = true;
    p.doc.painted = { at: 0, seq: 1, agents: 1 };
    p.doc.text = '1 compression across the run.';
    await run(p.clock, 500);
    expect(p.lines.filter((l) => l.startsWith('capture: persona-probe-at'))).toEqual([]);
    p.doc.text = '2 compressions across the run.';
    await run(p.clock, 200);
    expect(p.lines.filter((l) => l.startsWith('capture: persona-probe-at'))).toEqual([
      'capture: persona-probe-at ~60000 [data-testid="persona-compressions"] → [{"text":"2 compressions across the run.","data":{}}]',
    ]);
  });
});

describe('ROTARIS_CAPTURE_VIEW names a primary view by identifier or by its place in the rail (PD-SHELL-015)', () => {
  it('reads an identifier as that view\'s place, so a proof that names its view does not move when the rail does', () => {
    // PD-SHELL-016 clause 1: Workspace leads, so the identifier `overview` is the second place and `workspace` the first.
    expect(['workspace', 'overview', 'requirements', 'git', 'library', 'settings'].map(captureViewPosition)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('reads a digit inside the rail as itself, and nothing set as no view', () => {
    expect(['1', '6'].map(captureViewPosition)).toEqual([1, 6]);
    expect([undefined, '', '0'].map(captureViewPosition)).toEqual([0, 0, 0]);
  });

  it('refuses a retired identifier and a place past the last view, rather than pressing an unbound chord', () => {
    expect(['mission', '7', 'home', '1.5'].map(captureViewPosition)).toEqual([null, null, null, null]);
  });
});

describe('ROTARIS_CAPTURE_RESUME=latest over a browser that lists in groups (PD-SESSION-007 clause 1)', () => {
  it('presses Open on the latest session that is not archived, by its id and never by its place', async () => {
    delete process.env['ROTARIS_CAPTURE_VIEW'];
    const clock = new FakeClock();
    const lines: string[] = [];
    const finders: string[] = [];
    const webContents = { sendInputEvent: () => undefined, executeJavaScript: (script: string) => { finders.push(script); return Promise.resolve({ x: 1, y: 1 }); } };
    const sessions = [{ sessionId: 'gone', archivedAt: 't' }, { sessionId: 'newest', archivedAt: null }, { sessionId: 'older', archivedAt: null }];
    const host = { win: { webContents }, clocks: clock, log: (m: string) => { lines.push(m); }, personaWindows: { list: () => [] }, command: async () => ({ ok: true, value: { sessions } }) } as unknown as CaptureHost;
    installSeams(host, { prompt: undefined, resumeWanted: 'latest' });
    await run(clock, 3_000);
    expect(finders.at(-1)).toContain('tr[data-session-id=\"newest\"] button');
    expect(lines).toContain('capture: opened session "latest" from the browser');
  });
});
