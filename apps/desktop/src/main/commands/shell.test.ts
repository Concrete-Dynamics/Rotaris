import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PANE_LAYOUT_VIEWS, PreferenceStore, paneLayoutKeys } from '@rotaris/platform';
import { FakeClock } from '@rotaris/kernel';
import { setLanguage, languagesOffered, t } from '@rotaris/i18n';
import { CHANNEL, CONTRACT_SCHEMA_VERSION } from '@rotaris/contracts';
import { createNoticeWindows } from '../notice-windows.js';
import { quietNoticeStore } from '../notices.test-support.js';
import type { CommandAt, CommandContext, MainWindowState } from './context.js';

/**
 * Channel 14 — REQ-CHAT-167 ("changing it changes every reasoning row at once") and REQ-CONFIG-403 (each Display toggle
 * wired to the stored preference and "a live re-render notification"). Until 2026-10-14 `prefs.set` stored a display
 * preference and told no window, so a persona window already open kept the values it booted with
 * (`docs/archive/defects/an-open-persona-window-keeps-the-display-preferences-it-booted-with.md`). The windows are plain
 * objects standing where Electron's are; no Electron window is reached.
 */
type Sent = { channel: string; payload: unknown };
const windows: { sent: Sent[]; destroyed: boolean; isDestroyed: () => boolean; webContents: { send: (channel: string, payload: unknown) => void } }[] = [];
const fakeWindow = (destroyed = false) => {
  const w = { sent: [] as Sent[], destroyed, isDestroyed: () => w.destroyed, webContents: { send: (channel: string, payload: unknown) => { w.sent.push({ channel, payload }); } } };
  windows.push(w);
  return w;
};
/**
 * REQ-SHELL-069's pane count, per view: the table `prefs.get` reads against is `platform`'s own, made mutable here so a case
 * can give one view a third pane — the change the read must follow (a layout stored for the old count refused, one for the
 * new count applied). Every other export is the real one.
 */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- tsc reads `{}` without it and refuses the indexing below.
const paneCounts = vi.hoisted(() => ({} as Record<string, number>));
vi.mock('@rotaris/platform', async (importOriginal) => {
  const actual = await importOriginal<{ readonly PANE_LAYOUT_PANES: Readonly<Record<string, number>> }>();
  Object.assign(paneCounts, actual.PANE_LAYOUT_PANES);
  return { ...actual, PANE_LAYOUT_PANES: paneCounts };
});
/** The platform's opener (`shell.openPath`) and the licence bundle's path, as a case sets them. */
const opener = vi.hoisted(() => ({ open: (_path: string): Promise<string> => Promise.resolve(''), bundle: null as string | null }));
vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => windows }, app: { getPreferredSystemLanguages: () => ['en-US'], isPackaged: false, getVersion: () => '0.0.0', getAppPath: () => '.' }, nativeTheme: {}, shell: { openPath: (path: string) => opener.open(path) } }));
vi.mock('../about.js', async (importOriginal) => ({ ...await importOriginal<object>(), thirdPartyLicensesPath: () => opener.bundle }));
const { shellCommands, announceDisplayPreference } = await import('./shell.js');

const written: [string, unknown][] = [];
const preferences = { write: async (key: string, value: unknown) => { written.push([key, value]); }, read: () => undefined, writeThemeSync: () => undefined } as unknown as CommandContext['preferences'];
const facet = shellCommands({
  capturing: false, currentTheme: () => ({ name: 'rotaris-dim' }) as never, log: () => undefined, notices: {} as never, preferences, processes: [],
  requirementsPreferenceKey: (k: string) => k, runHost: {} as never, services: new Map() as never, setTheme: (() => ({})) as never,
  themeBackground: () => '#000', updater: {} as never,
} as unknown as Parameters<typeof shellCommands>[0]);
const at: CommandAt = { w: { workspaceId: 'ws-1', workspace: '/work/p', followedSessionId: null } as MainWindowState, senderId: 1, awaitWorkspace: async () => undefined };

describe('prefs.set announces a stored display preference to every window — REQ-CHAT-167, REQ-CONFIG-403', () => {
  it('each of the three display keys reaches every live window, the writer and a persona window alike, after it is stored', async () => {
    windows.length = 0; written.length = 0;
    const main = fakeWindow();
    const persona = fakeWindow();
    for (const [key, value] of [['display/showReasoning', true], ['display/autoCollapseTools', true], ['display/groupToolCalls', false]] as const) {
      const out = await facet['prefs.set']({ kind: 'prefs.set', key, value }, at);
      expect(out).toEqual({ ok: true });
    }
    const expected = [
      { channel: CHANNEL.displayChanged, payload: { v: CONTRACT_SCHEMA_VERSION, preference: 'display/showReasoning', value: true } },
      { channel: CHANNEL.displayChanged, payload: { v: CONTRACT_SCHEMA_VERSION, preference: 'display/autoCollapseTools', value: true } },
      { channel: CHANNEL.displayChanged, payload: { v: CONTRACT_SCHEMA_VERSION, preference: 'display/groupToolCalls', value: false } },
    ];
    expect(main.sent).toEqual(expected);
    expect(persona.sent).toEqual(expected);
    expect(written).toEqual([['display/showReasoning', true], ['display/autoCollapseTools', true], ['display/groupToolCalls', false]]);
  });

  it('announces nothing for a refused value or a key that is not a display preference', async () => {
    windows.length = 0;
    const w = fakeWindow();
    expect((await facet['prefs.set']({ kind: 'prefs.set', key: 'display/showReasoning', value: 'yes' }, at)).ok).toBe(false);
    expect((await facet['prefs.set']({ kind: 'prefs.set', key: 'interface/agentPopout', value: true }, at)).ok).toBe(true);
    expect(w.sent).toEqual([]);
  });

  it('skips a destroyed window and sheds one whose frame throws, so the rest are still told', () => {
    windows.length = 0;
    const gone = fakeWindow(true);
    const broken = fakeWindow();
    broken.webContents.send = () => { throw new Error('Render frame was disposed'); };
    const live = fakeWindow();
    expect(announceDisplayPreference('display/showReasoning', false)).toBe(1);
    expect(gone.sent).toEqual([]);
    expect(live.sent).toEqual([{ channel: CHANNEL.displayChanged, payload: { v: CONTRACT_SCHEMA_VERSION, preference: 'display/showReasoning', value: false } }]);
  });
});

/** PD-SHELL-024: the language is one choice for the application: main's own words and every open window change with it. */
describe('prefs.set of the interface language (PD-SHELL-024)', () => {
  afterEach(() => { vi.unstubAllGlobals(); setLanguage(languagesOffered(false)[0]!); });
  it('stores it, changes the words main writes, tells every live window and announces the setup labels again', async () => {
    vi.stubGlobal('__ROTARIS_SEAMS__', true);
    windows.length = 0; written.length = 0;
    const main = fakeWindow();
    const persona = fakeWindow();
    fakeWindow(true);
    const republish = vi.fn(async () => undefined);
    const commands = shellCommands({ preferences, log: () => undefined, initialization: { republish } } as unknown as Parameters<typeof shellCommands>[0]);
    const before = t('common.cancel');
    expect(await commands['prefs.set']({ kind: 'prefs.set', key: 'interface/language', value: 'en-XA' }, at)).toEqual({ ok: true });
    expect(written).toEqual([['interface/language', 'en-XA']]);
    expect(t('common.cancel')).not.toBe(before);
    const told = [{ channel: CHANNEL.languageChanged, payload: { v: CONTRACT_SCHEMA_VERSION, language: 'en-XA' } }];
    expect([main.sent, persona.sent]).toEqual([told, told]);
    expect(republish).toHaveBeenCalledTimes(1);
    expect(await commands['prefs.set']({ kind: 'prefs.set', key: 'interface/language', value: 'system' }, at)).toEqual({ ok: true });
    expect(t('common.cancel')).toBe(before);
  });
  it('refuses what is no language tag and changes nothing', async () => {
    written.length = 0;
    const commands = shellCommands({ preferences, log: () => undefined } as unknown as Parameters<typeof shellCommands>[0]);
    for (const value of ['', '../x', 7]) expect(await commands['prefs.set']({ kind: 'prefs.set', key: 'interface/language', value } as never, at)).toMatchObject({ ok: false });
    expect(written).toEqual([]);
  });
});

/**
 * PD-NOTIFY-002: the bell's commands. `notice.list` answers what the asking window's bell lists once every publication accepted
 * before the question has been applied, so a window opened after a publication shows it
 * (docs/archive/defects/a-main-window-added-after-a-notice-was-published-does-not-show-it.md).
 */
describe('the bell\'s commands (PD-NOTIFY-002)', () => {
  function bell(reach: unknown = { ok: true, added: true, window: { wcId: 9 } }) {
    const sent: { wcId: number; channel: string; payload: unknown }[] = [];
    const main = [{ wcId: 7, project: '/w/atlas' }, { wcId: 8, project: '/w/other' }];
    const windowsOf = createNoticeWindows({ windows: () => main.map((w) => ({ ...w, send: (channel, payload) => { sent.push({ wcId: w.wcId, channel, payload }); } })), samePath: (a, b) => a === b });
    const store = quietNoticeStore({ publish: (c) => { windowsOf.publish(c); }, announce: (e) => windowsOf.announce(e) });
    const reached: string[] = [];
    const dismissed: number[] = [];
    const commands = shellCommands({
      capturing: false, currentTheme: () => ({ name: 'rotaris-dim' }) as never, log: () => undefined, notices: store, noticeWindows: windowsOf, preferences, processes: [],
      requirementsPreferenceKey: (k: string) => k, runHost: {} as never, services: new Map() as never, setTheme: (() => ({})) as never,
      themeBackground: () => '#000', mainWindows: { reach: async (root: string) => { reached.push(root); return reach; } },
      updater: { noticeDismissed: async (id: number) => { dismissed.push(id); } },
    } as unknown as Parameters<typeof shellCommands>[0]);
    return { commands, store, sent, reached, dismissed };
  }
  const from = (senderId: number) => ({ w: {}, senderId, awaitWorkspace: async () => undefined }) as never;

  it('notice.list waits for the store\'s chain, answers the window\'s own project and the application\'s, and announces what waited', async () => {
    const h = bell();
    void h.store.report({ severity: 'error', title: 'atlas failed', project: '/w/atlas' });
    void h.store.report({ severity: 'info', title: 'an update', project: null });
    void h.store.report({ severity: 'error', title: 'other failed', project: '/w/other' });
    const answer = await h.commands['notice.list']({ kind: 'notice.list' }, from(7));
    expect(answer).toMatchObject({ ok: true, value: { removed: [], withdraw: [] } });
    expect((answer as { value: { entries: { title: string }[] } }).value.entries.map((e) => e.title)).toEqual(['an update', 'atlas failed']);
    await h.store.settled();
    // No window listened before: both of this window's are announced here, the other project's waits for its own window.
    expect(h.sent.filter((m) => m.channel === CHANNEL.acknowledgementPublish).map((m) => [m.wcId, (m.payload as { title: string }).title])).toEqual([[7, 'atlas failed'], [7, 'an update']]);
    expect(await h.commands['notice.list']({ kind: 'notice.list' }, from(99))).toMatchObject({ ok: false, code: 'window.notMain' });
  });

  it('notice.remove tells the updater before the entry is gone (REQ-STARTUP-116/117); notice.close tells it nothing', async () => {
    const h = bell();
    const { id } = await h.store.report({ severity: 'info', title: 'an update', project: null });
    await h.commands['notice.close']({ kind: 'notice.close', noticeId: id }, from(7));
    expect([h.dismissed, h.store.entry(id)?.read]).toEqual([[], true]);
    await h.commands['notice.remove']({ kind: 'notice.remove', noticeIds: [id] }, from(7));
    expect([h.dismissed, h.store.entry(id)]).toEqual([[id], null]);
  });

  it('notice.openProject reaches the entry\'s own project, and refuses an entry that is gone or belongs to none', async () => {
    const h = bell();
    const { id } = await h.store.report({ severity: 'error', title: 'failed', project: '/w/closed' });
    expect(await h.commands['notice.openProject']({ kind: 'notice.openProject', noticeId: id }, from(7))).toEqual({ ok: true, value: { window: 9, added: true } });
    expect(h.reached).toEqual(['/w/closed']);
    const none = await h.store.report({ severity: 'info', title: 'an update', project: null });
    for (const noticeId of [none.id, 404]) expect(await h.commands['notice.openProject']({ kind: 'notice.openProject', noticeId }, from(7))).toMatchObject({ ok: false, code: 'notice.gone' });
  });
});

/**
 * REQ-SHELL-069: "the stored pane count differs from the view's current pane count" restores the declared defaults. `prefs.get`
 * reads each view's layout against THAT view's count (`PANE_LAYOUT_PANES`); until 2026-10-14 it read every view against a literal
 * 2, so a view that gained a pane would have had every layout it wrote discarded and a two-pane layout applied to it
 * (`docs/archive/defects/the-pane-layout-read-assumes-two-panes-for-every-view.md`). The store is a real `PreferenceStore` on disk.
 */
/**
 * REQ-SHELL-069: the components that WRITE each view's layout state its pane count as a literal (the renderer and `@rotaris/ui`
 * do not import `@rotaris/platform`), while `prefs.get` reads against `PANE_LAYOUT_PANES`. A view that gained a pane in one and not
 * the other would have every layout it writes discarded at the next read, silently (fin46's review, accept1-7; the fixed note
 * `docs/archive/defects/the-pane-layout-read-assumes-two-panes-for-every-view.md` says the two must change together). This holds
 * them together: each writer's `panes: N` is its view's figure in the table.
 */
describe('each view\'s layout writer states the pane count PANE_LAYOUT_PANES declares — REQ-SHELL-069', () => {
  const repo = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
  const writers: Readonly<Record<(typeof PANE_LAYOUT_VIEWS)[number], string>> = {
    overview: 'packages/ui/src/OverviewView.tsx',
    git: 'packages/ui/src/GitView.tsx',
    library: 'packages/ui/src/library/PromptsTab.tsx',
    workspace: 'apps/desktop/src/renderer/main.tsx',
    sidebar: 'packages/ui/src/AppShell.tsx',
  };
  it('names one writer per view, and each writes its view\'s count and no other', () => {
    expect(Object.keys(writers).sort()).toEqual([...PANE_LAYOUT_VIEWS].sort());
    for (const view of PANE_LAYOUT_VIEWS) {
      const counts = [...readFileSync(join(repo, writers[view]), 'utf8').matchAll(/onLayout\w*\(\{\s*version:\s*1,\s*panes:\s*(\d+)/g)].map((m) => Number(m[1]));
      expect(counts.length, `${view}: ${writers[view]} writes a layout`).toBeGreaterThan(0);
      for (const n of counts) expect(n, `${view}: ${writers[view]} writes panes: ${n}`).toBe(paneCounts[view]);
    }
  });
});

describe('prefs.get reads a pane layout against its own view\'s pane count — REQ-SHELL-069', () => {
  const dirs: string[] = [];
  const declared = { ...paneCounts };
  afterEach(() => {
    Object.assign(paneCounts, declared);
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const withStore = () => {
    const dir = mkdtempSync(join(tmpdir(), 'rotaris-shell-panes-'));
    dirs.push(dir);
    const store = new PreferenceStore(dir);
    const facet = shellCommands({
      capturing: false, currentTheme: () => ({ name: 'rotaris-dim' }) as never, log: () => undefined, notices: {} as never, preferences: store, processes: [],
      requirementsPreferenceKey: (k: string) => k, runHost: {} as never, services: new Map() as never, setTheme: (() => ({})) as never,
      themeBackground: () => '#000', updater: {} as never,
    } as unknown as Parameters<typeof shellCommands>[0]);
    const get = async (view: (typeof PANE_LAYOUT_VIEWS)[number]) => {
      const out = await facet['prefs.get']({ kind: 'prefs.get', key: paneLayoutKeys(view).state }, at);
      return out.ok ? (out.value as { value?: unknown }).value : 'refused';
    };
    return { store, get };
  };

  it('answers every view\'s stored layout at the pane count it declares: two, and four for the Workspace (PD-SHELL-017 revision 2)', async () => {
    expect(declared).toEqual({ overview: 2, git: 2, library: 2, workspace: 4, sidebar: 1 });
    const { store, get } = withStore();
    const layoutOf = (view: (typeof PANE_LAYOUT_VIEWS)[number]) => ({ version: 1 as const, panes: declared[view] ?? 2, sizes: [600, 300, 280, 0].slice(0, declared[view] ?? 2) });
    for (const view of PANE_LAYOUT_VIEWS) await store.writeLayout(view, layoutOf(view));
    for (const view of PANE_LAYOUT_VIEWS) expect(await get(view)).toEqual(layoutOf(view));
    // A Workspace layout stored before the directive, with two panes, restores the defaults (REQ-SHELL-069).
    await store.writeLayout('workspace', { version: 1, panes: 2, sizes: [600, 300] });
    expect(await get('workspace')).toBeUndefined();
  });

  it('a view that gains a pane applies a layout stored for its new count and restores defaults over one stored for the old', async () => {
    paneCounts['library'] = 3;
    const { store, get } = withStore();
    await store.writeLayout('library', { version: 1, panes: 3, sizes: [300, 300, 300] });
    await store.writeLayout('git', { version: 1, panes: 2, sizes: [400, 528] });
    expect(await get('library')).toEqual({ version: 1, panes: 3, sizes: [300, 300, 300] });
    expect(await get('git')).toEqual({ version: 1, panes: 2, sizes: [400, 528] });
    await store.writeLayout('library', { version: 1, panes: 2, sizes: [500, 400] });
    expect(await get('library')).toBeUndefined();
  });
});

/**
 * REQ-SHELL-142: "a failed open shows 'Could not open the third-party license bundle.'" — and an opener that never answers is a
 * failed open (REQ-SHELL-040: neither failure of the opener is silent). Until 2026-10-31 the command waited on it for good, as
 * Open log did (`docs/archive/defects/open-log-waits-on-the-platform-opener-without-a-bound.md`).
 */
describe('shell.openThirdPartyLicenses over an opener that never answers (REQ-SHELL-142, REQ-SHELL-040)', () => {
  const bundle = '/opt/rotaris/resources/THIRD_PARTY_NOTICES.txt';
  const licences = (clock: FakeClock) => shellCommands({ capturing: false, clocks: { timers: clock.timers }, log: () => undefined } as unknown as Parameters<typeof shellCommands>[0]);
  const flush = () => new Promise((resolve) => { setImmediate(resolve); });
  afterEach(() => { opener.bundle = null; opener.open = () => Promise.resolve(''); });

  it('answers licenses.failed once the bound passes, and not a moment before', async () => {
    const clock = new FakeClock();
    opener.bundle = bundle;
    const asked: string[] = [];
    opener.open = (path) => { asked.push(path); return new Promise<string>(() => undefined); };
    let outcome: unknown;
    void Promise.resolve(licences(clock)['shell.openThirdPartyLicenses']({ kind: 'shell.openThirdPartyLicenses' }, at)).then((o) => { outcome = o; });
    await flush();
    expect(asked).toEqual([bundle]);
    clock.advance(4_999);
    await flush();
    expect(outcome).toBeUndefined();
    clock.advance(1);
    await flush();
    // THE FALSIFIER: until 2026-10-31 `outcome` stayed undefined here — the command never answered.
    expect(outcome).toEqual({ ok: false, code: 'licenses.failed', headline: 'The license bundle could not be opened', detail: 'the platform opener did not answer within 5 s' });
    expect(clock.pendingCount()).toBe(0);
  });

  it('(as before) success opens the bundle, a refusal is the detail, and no bundle is licenses.absent', async () => {
    const clock = new FakeClock();
    const facet = licences(clock);
    expect(await facet['shell.openThirdPartyLicenses']({ kind: 'shell.openThirdPartyLicenses' }, at)).toMatchObject({ ok: false, code: 'licenses.absent' });
    opener.bundle = bundle;
    opener.open = async () => '';
    expect(await facet['shell.openThirdPartyLicenses']({ kind: 'shell.openThirdPartyLicenses' }, at)).toEqual({ ok: true, value: { path: bundle } });
    opener.open = async () => 'Failed to open path';
    expect(await facet['shell.openThirdPartyLicenses']({ kind: 'shell.openThirdPartyLicenses' }, at)).toEqual({ ok: false, code: 'licenses.failed', headline: 'The license bundle could not be opened', detail: 'Failed to open path' });
    expect(clock.pendingCount()).toBe(0);
  });
});

/**
 * B2 (2026-11-09), REQ-CONFIG-437 with REQ-CONFIG-350/464: the guided `web_search` card's `Open the file` — the command
 * carries nothing, main resolves the asking window's own workspace configuration file and hands it to the platform
 * opener, bounded as the licence bundle's open is. Until this command existed the card had no way to name-and-open the
 * file REQ-CONFIG-437 makes the empty state name; the strand check is that the renderer names NO path.
 */
describe('shell.openConfigFile opens the asking window\'s own configuration file (REQ-CONFIG-437, REQ-CONFIG-350/464)', () => {
  const dirs = { config: '/cfg' } as unknown as CommandContext['userDirs'];
  /** R-021: the expectation is built the way the command builds it (`scopeFiles`'s `join`), so this proof decides on every platform. */
  const expected = join('/work/p', '.rotaris', 'agents.yaml');
  const facet = () => shellCommands({ capturing: false, clocks: { timers: { after: () => ({ cancel: () => undefined }) } } as unknown as CommandContext['clocks'], log: () => undefined, userDirs: dirs } as unknown as Parameters<typeof shellCommands>[0]);
  afterEach(() => { opener.open = () => Promise.resolve(''); });

  it('resolves <workspace>/.rotaris/agents.yaml — the listing\'s own configFile — with no field on the wire, and answers the path', async () => {
    const asked: string[] = [];
    opener.open = (path) => { asked.push(path); return Promise.resolve(''); };
    const out = await facet()['shell.openConfigFile']({ kind: 'shell.openConfigFile' }, at);
    expect(out).toEqual({ ok: true, value: { path: expected } });
    expect(asked).toEqual([expected]);
  });

  it('a window with no workspace is refused before the opener is reached — fails if a window that holds no workspace can open a file', async () => {
    const asked: string[] = [];
    opener.open = (path) => { asked.push(path); return Promise.resolve(''); };
    const none: CommandAt = { w: { workspaceId: null, workspace: '(no workspace)' } as unknown as MainWindowState, senderId: 1, awaitWorkspace: async () => undefined };
    expect(await facet()['shell.openConfigFile']({ kind: 'shell.openConfigFile' }, none)).toEqual({ ok: false, code: 'workspace.none', headline: 'Open a workspace before opening its configuration file' });
    expect(asked).toEqual([]);
  });

  it('an opener that refuses answers config.open-failed naming the path — fails if the failure is silent', async () => {
    opener.open = async () => 'Failed to open path';
    expect(await facet()['shell.openConfigFile']({ kind: 'shell.openConfigFile' }, at)).toEqual({ ok: false, code: 'config.open-failed', headline: 'The configuration file could not be opened', detail: `${expected} — Failed to open path` });
  });
});

/**
 * R-091 (hardening §3.2 row 4; REQ-NOTIFY-005, REQ-NOTIFY-023): a renderer's own failure reaches main as `notice.report` at
 * `error` (`renderer/render-failure.ts`). Main raises the persistent notice with the detail block it was given and writes ONE
 * `error` line carrying that detail — until 2026-11-04 every renderer report was one `info` line naming only the title, so a
 * component that threw left nothing at `error` in the log. The text crossed from a renderer and is redacted on the way in.
 */
describe('notice.report: a renderer\'s error is one error line in main\'s log and a persistent error notice (R-091)', () => {
  const reportFacet = () => {
    const reported: unknown[] = [];
    const lines: { message: string; level: string }[] = [];
    const notices = { report: async (n: unknown) => { reported.push(n); return { id: 7, shown: true }; } };
    const f = shellCommands({
      capturing: false, currentTheme: () => ({ name: 'rotaris-dim' }) as never, log: (message: string, level = 'info') => { lines.push({ message, level }); }, notices: notices as never, preferences, processes: [],
      requirementsPreferenceKey: (k: string) => k, runHost: {} as never, services: new Map() as never, setTheme: (() => ({})) as never,
      themeBackground: () => '#000', updater: {} as never,
    } as unknown as Parameters<typeof shellCommands>[0]);
    return { f, reported, lines };
  };

  it('an error report raises the notice with its detail and writes exactly one error line carrying the stack', async () => {
    const { f, reported, lines } = reportFacet();
    const detail = 'Error: proof: a component threw\n\nComponent stack:\n    at RenderFaultSeam\n    at RenderFailureBoundary';
    const out = await f['notice.report']({ kind: 'notice.report', severity: 'error', title: 'This window stopped drawing', message: 'Part of this window failed while it was drawn.', detail, persistent: true }, at);
    expect(out).toEqual({ ok: true, value: { id: 7 } });
    expect(reported).toEqual([{ severity: 'error', title: 'This window stopped drawing', message: 'Part of this window failed while it was drawn.', detail, persistent: true }]);
    const errors = lines.filter((l) => l.level === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toBe(`notice from the renderer: error "This window stopped drawing" → #7\n${detail}`);
    expect(lines).toHaveLength(1);
  });

  it('a warning is one warn line with its detail, anything below one info line without it', async () => {
    const { f, lines } = reportFacet();
    await f['notice.report']({ kind: 'notice.report', severity: 'warning', title: 'Nothing was retried', detail: 'the draft is empty', persistent: true }, at);
    await f['notice.report']({ kind: 'notice.report', severity: 'info', title: 'Saved', detail: 'not written', persistent: true }, at);
    expect(lines).toEqual([
      { message: 'notice from the renderer: warning "Nothing was retried" → #7\nthe draft is empty', level: 'warn' },
      { message: 'notice from the renderer: info "Saved" → #7', level: 'info' },
    ]);
  });

  it('a credential in the text a renderer sent is masked before it is stored (REQ-TOOLS-171)', async () => {
    const { f, reported } = reportFacet();
    await f['notice.report']({ kind: 'notice.report', severity: 'error', title: 'This window stopped drawing', message: 'api_key=sk-live-123', detail: 'Authorization: Bearer abc.def', persistent: true }, at);
    expect(reported).toEqual([{ severity: 'error', title: 'This window stopped drawing', message: 'api_key=***', detail: 'Authorization: Bearer ***', persistent: true }]);
  });

  /*
   * Review of R-091 bundle B2 (2026-11-04): the handler stored the redacted title but wrote the line with the title as the
   * renderer sent it, so a credential in a title reached main's log file unmasked.
   */
  it('the line main writes carries the redacted title too, never the text the renderer sent (REQ-TOOLS-171)', async () => {
    const { f, lines } = reportFacet();
    await f['notice.report']({ kind: 'notice.report', severity: 'error', title: 'token=sk-live-title', detail: 'Authorization: Bearer abc.def', persistent: true }, at);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.message).not.toContain('sk-live-title');
    expect(lines[0]!.message).toBe('notice from the renderer: error "token=***" → #7\nAuthorization: Bearer ***');
  });
});
