/**
 * RQ-20261215-F05A3Q — the renderer-sandbox reading linux-acceptance-proof makes of the first launch's process tree
 * (`renderer-sandbox.mjs`): the parsers of `/proc/<pid>/{stat,status,cmdline}`, the tree by parent pid, and the evidence,
 * every requirement of which fails on its own. Everything here reads written fixtures; the one real `/proc` read is this
 * test process's own status.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SANDBOX_DISABLING_SWITCHES } from './appimage-launcher.mjs';
import * as rs from './renderer-sandbox.mjs';

type Entry = rs.ProcEntry;
const status = (o: { seccomp?: number; filters?: number | null; nnp?: number; nspid?: string | null; uid?: string | null; capEff?: string | null } = {}) => [
  'Name:\trotaris',
  ...(o.uid === null ? [] : [`Uid:\t${o.uid ?? '1000\t1000\t1000\t1000'}`]),
  ...(o.capEff === null ? [] : [`CapEff:\t${o.capEff ?? '0000000000000000'}`]),
  `NoNewPrivs:\t${o.nnp ?? 0}`,
  `Seccomp:\t${o.seccomp ?? 0}`,
  ...(o.filters === null ? [] : [`Seccomp_filters:\t${o.filters ?? 0}`]),
  ...(o.nspid === null ? [] : [`NSpid:\t${o.nspid ?? '100'}`]),
  '',
].join('\n');
const APP = '/tmp/.mount_RotariAB12/rotaris';
const entry = (pid: number, ppid: number, argv: string[] | null, text: string | null, pidNs: string | null = null): Entry =>
  ({ pid, ppid, argv, status: text === null ? null : rs.parseStatus(text), pidNs });
/** A launch as the sandbox leaves it: runtime → browser → zygote → renderer, beside a GPU process. */
const sandboxed = (): Entry[] => [
  entry(1, 0, ['/sbin/init'], status()),
  entry(100, 1, ['/home/u/Rotaris.AppImage', '--enable-logging=stderr', '/w'], status({ nspid: '100' })),
  entry(101, 100, [APP, '--enable-logging=stderr', '/w'], status({ nspid: '101' }), 'pid:[4026531836]'),
  entry(102, 101, [APP, '--type=zygote'], status({ nspid: '102 1' }), null),
  entry(103, 102, [APP, '--type=renderer', '--enable-sandbox'], status({ seccomp: 2, filters: 1, nnp: 1, nspid: '103 4' }), null),
  entry(104, 101, [APP, '--type=gpu-process'], status({ seccomp: 2, filters: 1, nnp: 1, nspid: '104' })),
];
const replace = (entries: Entry[], pid: number, change: Partial<Entry>) => entries.map((e) => (e.pid === pid ? { ...e, ...change } : e));
const evidenceOf = (entries: Entry[], root: number | null, unreadable: { pid: number | null; reason: string }[] = []) => rs.rendererSandboxEvidence({ entries, unreadable }, root);

describe('the parsers', () => {
  it('reads pid and ppid from a stat line whose command name holds spaces and parentheses, and refuses one it cannot read', () => {
    expect(rs.parseStat('123 (a (b) c) S 45 123 123 0 -1')).toEqual({ pid: 123, ppid: 45 });
    expect(rs.parseStat('1 (init) S 0 1 1')).toEqual({ pid: 1, ppid: 0 });
    for (const bad of ['', 'garbage', '12 (x) S', 'x (y) S 4']) expect(() => rs.parseStat(bad), bad).toThrow(/unreadable stat/);
  });
  it('reads the status fields, and leaves an absent or malformed one null', () => {
    expect(rs.parseStatus(status({ seccomp: 2, filters: 3, nnp: 1, nspid: '200 7 1' }))).toEqual({ seccomp: 2, seccompFilters: 3, noNewPrivs: 1, nspid: [200, 7, 1], uids: [1000, 1000, 1000, 1000], capEff: '0000000000000000' });
    expect(rs.parseStatus(status({ filters: null, nspid: null, uid: null, capEff: null }))).toMatchObject({ seccompFilters: null, nspid: null, uids: null, capEff: null });
    expect(rs.parseStatus('Seccomp:\ttwo\nNSpid:\t1 x\nUid:\t1000\t1000\nCapEff:\tzz\n')).toEqual({ seccomp: null, seccompFilters: null, noNewPrivs: null, nspid: null, uids: null, capEff: null });
    expect(rs.parseStatus(status({ uid: '0\t0\t0\t0', capEff: '000001FFFFFFFFFF' }))).toMatchObject({ uids: [0, 0, 0, 0], capEff: '000001ffffffffff' });
  });
  it.skipIf(process.platform !== 'linux')('reads this test process\'s own status as the kernel writes it', () => {
    const own = rs.parseStatus(readFileSync('/proc/self/status', 'utf8'));
    expect(own.seccomp).not.toBeNull();
    expect(own.noNewPrivs).not.toBeNull();
    expect(own.nspid?.length).toBeGreaterThan(0);
    expect(own.uids).toEqual(Array(4).fill(process.getuid?.()));
    expect(own.capEff).toMatch(/^[0-9a-f]+$/);
  });
  it('splits a command line on NUL and keeps an empty argument', () => {
    expect(rs.parseCmdline(Buffer.from(`${APP}\0--type=renderer\0\0x\0`))).toEqual([APP, '--type=renderer', '', 'x']);
    expect(rs.parseCmdline('')).toEqual([]);
  });
});

describe('readProcEntries over a written /proc', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  it('reads every numeric entry, passes over one gone mid-read, and leaves an unreadable field null', () => {
    const root = mkdtempSync(join(tmpdir(), 'rotaris-proc-test-'));
    dirs.push(root);
    const proc = (pid: number, files: Record<string, string>, ns?: string) => {
      const d = join(root, String(pid));
      mkdirSync(d);
      for (const [name, text] of Object.entries(files)) writeFileSync(join(d, name), text);
      if (ns !== undefined) { mkdirSync(join(d, 'ns')); symlinkSync(ns, join(d, 'ns', 'pid')); }
    };
    proc(7, { stat: '7 (rotaris) S 1 7 7', status: status({ nspid: '7' }), cmdline: `${APP}\0` }, 'pid:[42]');
    proc(8, { stat: '8 (rotaris) S 7 7 7' });
    proc(9, { status: status() });
    mkdirSync(join(root, 'self'));
    const reading = rs.readProcEntries(root);
    const entries = reading.entries.sort((a, b) => a.pid - b.pid);
    expect(reading.unreadable).toEqual([]);
    expect(entries.map((e) => e.pid)).toEqual([7, 8]);
    expect(entries[0]).toMatchObject({ ppid: 1, argv: [APP], pidNs: 'pid:[42]', status: { nspid: [7] } });
    expect(entries[1]).toMatchObject({ ppid: 7, argv: null, status: null, pidNs: null });
  });
  it('lists a stat it cannot parse or read, or that names another pid, as unreadable — never skipped — and an unlistable /proc too', () => {
    const root = mkdtempSync(join(tmpdir(), 'rotaris-proc-test-'));
    dirs.push(root);
    const proc = (pid: number, stat: string) => { mkdirSync(join(root, String(pid))); writeFileSync(join(root, String(pid), 'stat'), stat); };
    proc(7, '7 (rotaris) S 1 7 7');
    proc(20, 'garbage');
    proc(21, '');
    proc(22, '99 (other) S 1 1 1');
    mkdirSync(join(root, '23', 'stat'), { recursive: true });
    mkdirSync(join(root, '24'));
    const reading = rs.readProcEntries(root);
    expect(reading.entries.map((e) => e.pid)).toEqual([7]);
    expect(reading.unreadable.map((u) => u.pid).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([20, 21, 22, 23]);
    expect(reading.unreadable.find((u) => u.pid === 22)?.reason).toMatch(/names pid 99/);
    expect(reading.unreadable.find((u) => u.pid === 23)?.reason).toMatch(/stat cannot be read/);
    expect(rs.readProcEntries(join(root, 'absent'))).toMatchObject({ entries: [], unreadable: [{ pid: null, reason: expect.stringMatching(/cannot be listed/) }] });
  });
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('lists a stat the reader has no permission for as unreadable', () => {
    const root = mkdtempSync(join(tmpdir(), 'rotaris-proc-test-'));
    dirs.push(root);
    mkdirSync(join(root, '30'));
    writeFileSync(join(root, '30', 'stat'), '30 (x) S 1 30 30');
    chmodSync(join(root, '30', 'stat'), 0o000);
    expect(rs.readProcEntries(root).unreadable).toEqual([{ pid: 30, reason: expect.stringMatching(/stat cannot be read: EACCES/) }]);
  });
});

describe('the launched tree', () => {
  it('is the spawned process and its descendants, nothing beside them, and survives a parent loop', () => {
    const entries = [...sandboxed(), entry(200, 1, [APP, '--type=renderer'], status())];
    expect(rs.launchedTree(entries, 100).map((e) => e.pid).sort()).toEqual([100, 101, 102, 103, 104]);
    expect(rs.launchedTree(entries, 999)).toEqual([]);
    const loop = [entry(5, 6, ['a'], null), entry(6, 5, ['b'], null)];
    expect(rs.launchedTree(loop, 5).map((e) => e.pid)).toEqual([5, 6]);
  });
});

describe('the renderer-sandbox evidence', () => {
  it('reads Chromium’s single-field process titles without treating a workspace argument as a title', () => {
    const title = '/opt/Rotaris/rotaris --type=renderer --enable-sandbox --lang=en-US';
    const withTitle = (text: string) => replace(sandboxed(), 103, { argv: rs.parseCmdline(Buffer.from(text)) });
    expect(evidenceOf(withTitle(title + '\0'), 100)).toMatchObject({ held: true, renderers: [{ pid: 103 }] });
    expect(evidenceOf(withTitle(`${APP} --type=renderer --enable-sandbox`), 100).held).toBe(true);
    expect(evidenceOf(withTitle(title + ' --no-sandbox=1'), 100).problems.join()).toContain('--no-sandbox');
    expect(evidenceOf(withTitle(`${APP} --no-sandbox --type=renderer`), 100).problems.join()).toContain('--no-sandbox');
    expect(evidenceOf(withTitle(`${APP}\0${title}\0`), 100).held).toBe(false);
    expect(evidenceOf(withTitle('/tmp/notrotaris --type=renderer'), 100).held).toBe(false);
    expect(evidenceOf(replace(withTitle(title), 103, { status: rs.parseStatus(status()) }), 100).held).toBe(false);
  });
  it('holds for a renderer with a filter beyond the browser\'s, no_new_privs and a deeper PID namespace, and says what it does not show', () => {
    const evidence = evidenceOf(sandboxed(), 100);
    expect(evidence.problems).toEqual([]);
    expect(evidence).toMatchObject({ held: true, root: 100, processes: 5, browser: { pid: 101 }, renderers: [{ pid: 103, seccomp: 2, seccompFilters: 1, noNewPrivs: 1, nspid: [103, 4] }] });
    expect(evidence.limits).toMatch(/not a guarantee/);
  });
  it('fails when any process\'s stat could not be read, however complete the tree looks, and names it', () => {
    const evidence = evidenceOf(sandboxed(), 100, [{ pid: 555, reason: 'its stat cannot be read: EACCES' }]);
    expect(evidence.held).toBe(false);
    expect(evidence.problems).toEqual(['process 555: its stat cannot be read: EACCES; whether it belongs to the launch is unknown']);
    expect(evidenceOf(sandboxed(), 100, [{ pid: null, reason: '/proc cannot be listed: EACCES' }]).held).toBe(false);
  });
  it('ignores a process outside the tree: another program\'s unsandboxed renderer neither fails nor passes it', () => {
    const others = [...sandboxed(), entry(300, 1, [APP, '--type=renderer', '--no-sandbox'], status())];
    expect(evidenceOf(others, 100).held).toBe(true);
    const onlyOthers = [entry(1, 0, ['/sbin/init'], status()), entry(100, 1, ['/x.AppImage'], status()), entry(300, 1, [APP, '--type=renderer'], status({ seccomp: 2, filters: 1, nnp: 1, nspid: '300 2' }))];
    expect(evidenceOf(onlyOthers, 100).held).toBe(false);
  });
  it('fails on each missing layer of a renderer, each alone', () => {
    const cases: [string, Partial<Entry>, RegExp][] = [
      ['no seccomp', { status: rs.parseStatus(status({ seccomp: 0, filters: 0, nnp: 1, nspid: '103 4' })) }, /Seccomp 0, not 2/],
      ['a filter, but no more than the browser\'s', { status: rs.parseStatus(status({ seccomp: 2, filters: 0, nnp: 1, nspid: '103 4' })) }, /none beyond the browser's 0/],
      ['no no_new_privs', { status: rs.parseStatus(status({ seccomp: 2, filters: 1, nnp: 0, nspid: '103 4' })) }, /NoNewPrivs 0/],
      ['the browser\'s PID namespace depth', { status: rs.parseStatus(status({ seccomp: 2, filters: 1, nnp: 1, nspid: '103' })) }, /PID namespace depth/],
      ['the browser\'s PID namespace link', { pidNs: 'pid:[4026531836]' }, /the browser's PID namespace \(pid/],
      ['no Seccomp_filters line', { status: rs.parseStatus(status({ seccomp: 2, filters: null, nnp: 1, nspid: '103 4' })) }, /Seccomp_filters cannot be read/],
      ['no NSpid line', { status: rs.parseStatus(status({ seccomp: 2, filters: 1, nnp: 1, nspid: null })) }, /NSpid cannot be read/],
      ['an unreadable status', { status: null }, /status cannot be read/],
    ];
    for (const [name, change, problem] of cases) {
      const evidence = evidenceOf(replace(sandboxed(), 103, change), 100);
      expect(evidence.held, name).toBe(false);
      expect(evidence.problems.join('; '), name).toMatch(problem);
    }
  });
  it('a container\'s filter on every process does not count: the renderer needs one more than the browser has', () => {
    const contained = sandboxed().map((e) => ({ ...e, status: e.status && { ...e.status, seccomp: 2, seccompFilters: (e.status.seccompFilters ?? 0) + 1 } }));
    expect(evidenceOf(contained, 100).held).toBe(true);
    const flat = contained.map((e) => (e.pid === 103 && e.status ? { ...e, status: { ...e.status, seccompFilters: 1 } } : e));
    expect(evidenceOf(flat, 100).problems.join()).toMatch(/none beyond the browser's 1/);
  });
  it('fails on any sandbox-disabling switch anywhere in the tree, in every form', () => {
    for (const name of SANDBOX_DISABLING_SWITCHES) {
      for (const pid of [100, 101, 103, 104]) {
        for (const form of [`--${name}`, `-${name}=1`]) {
          const e = sandboxed().find((x) => x.pid === pid) as Entry;
          const evidence = evidenceOf(replace(sandboxed(), pid, { argv: [...(e.argv ?? []), form] }), 100);
          expect(evidence.held, `${pid} ${form}`).toBe(false);
          expect(evidence.problems.join(), `${pid} ${form}`).toContain(`carries ${form}`);
        }
      }
    }
    expect(evidenceOf(replace(sandboxed(), 101, { argv: [APP, '--enable-sandbox', '--no-sandboxes'] }), 100).held).toBe(true);
  });
  it('with the invoking uid: holds for an unprivileged tree, and fails on root anywhere, another user, capabilities or an unreadable field', () => {
    const asUser = (entries: Entry[]) => rs.rendererSandboxEvidence({ entries, unreadable: [] }, 100, { uid: 1000 });
    expect(asUser(sandboxed()).problems).toEqual([]);
    expect(evidenceOf(replace(sandboxed(), 103, { status: rs.parseStatus(status({ seccomp: 2, filters: 1, nnp: 1, nspid: '103 4', uid: '1000\t0\t1000\t1000' })) }), 100).held).toBe(true);
    const cases: [string, number, string, RegExp][] = [
      ['a renderer with a root effective uid', 103, status({ seccomp: 2, filters: 1, nnp: 1, nspid: '103 4', uid: '1000\t0\t1000\t1000' }), /process 103 \(renderer\) runs as root \(Uid 1000 0 1000 1000\)/],
      ['a set-uid helper left in the tree', 102, status({ nspid: '102 1', uid: '0\t0\t0\t0' }), /process 102 \(zygote\) runs as root/],
      ['the browser as another user', 101, status({ nspid: '101', uid: '1001\t1001\t1001\t1001' }), /browser 101 runs as Uid 1001 1001 1001 1001, not the invoking user's 1000/],
      ['the browser with capabilities', 101, status({ nspid: '101', capEff: '0000000000200000' }), /browser 101 holds effective capabilities \(CapEff 0000000000200000\)/],
      ['no CapEff line on the browser', 101, status({ nspid: '101', capEff: null }), /browser 101's CapEff cannot be read/],
      ['no Uid line', 104, status({ seccomp: 2, filters: 1, nnp: 1, nspid: '104', uid: null }), /process 104's Uid cannot be read/],
    ];
    for (const [name, pid, text, problem] of cases) {
      const evidence = asUser(replace(sandboxed(), pid, { status: rs.parseStatus(text) }));
      expect(evidence.held, name).toBe(false);
      expect(evidence.problems.join('; '), name).toMatch(problem);
    }
    expect(asUser(replace(sandboxed(), 102, { status: null })).problems.join()).toMatch(/process 102's Uid cannot be read/);
  });
  it('fails with no renderer, no browser, two browsers, an unreadable command line, no live process or no pid', () => {
    const noRenderer = sandboxed().filter((e) => e.pid !== 103);
    expect(evidenceOf(noRenderer, 100).problems.join()).toMatch(/no renderer/);
    expect(evidenceOf(replace(sandboxed(), 101, { argv: ['/usr/bin/other'] }), 100).problems.join()).toMatch(/0 browser processes/);
    const twice = [...sandboxed(), entry(105, 100, [APP], status({ nspid: '105' }))];
    expect(evidenceOf(twice, 100).problems.join()).toMatch(/2 browser processes/);
    expect(evidenceOf(replace(sandboxed(), 104, { argv: null }), 100).problems.join()).toMatch(/104's command line cannot be read/);
    expect(evidenceOf(replace(sandboxed(), 101, { status: null }), 100).problems.join()).toMatch(/browser 101's Seccomp_filters or NSpid cannot be read/);
    expect(evidenceOf(sandboxed(), 999).problems.join()).toMatch(/no process of the launch \(pid 999\)/);
    expect(evidenceOf(sandboxed(), null).problems.join()).toMatch(/pid was never known/);
  });
});
