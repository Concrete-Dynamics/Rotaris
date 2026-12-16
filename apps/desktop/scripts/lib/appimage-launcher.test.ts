/**
 * RQ-20261215-F05A3Q — the AppImage launcher that never disables Chromium's sandbox (`appimage-launcher.AppRun`), the
 * patch of app-builder-lib 26.18.0's generator that writes it, the check that reads a packaged image as data
 * (`appimage-launcher.mjs`), and the two places the check stands: the build hook's `artifactBuildCompleted` and
 * linux-acceptance-proof before its scratch profile and its first launch.
 *
 * Nothing here runs an AppImage, its runtime, Electron or the product. The launcher runs under a POSIX shell against an
 * inert double standing in for the executable, which records its arguments and starts nothing; images are squashfs
 * files mksquashfs builds behind a synthetic prefix, read by the check and, where it exists, by unsquashfs.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { artifactName } from '../../../../tools/release-naming/src/index.js';
import * as check from './appimage-launcher.mjs';

const LIB = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(LIB, '..');
const APP = join(SCRIPTS, '..');
const FIXTURES = join(SCRIPTS, 'fixtures', 'appimage-launcher');
/** The AppRun the unpatched generator writes, byte-identical in Rotaris-0.1.0rc14-linux-x86_64.AppImage. */
const RC14_APPRUN = readFileSync(join(FIXTURES, 'rc14.AppRun'));
/** The desktop entry the rc14 build wrote, `Exec=AppRun %U`. */
const RC14_DESKTOP = readFileSync(join(FIXTURES, 'rc14.desktop'));
const appRequire = createRequire(join(APP, 'package.json'));
const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const has = (tool: string) => process.platform !== 'win32' && spawnSync('sh', ['-c', `command -v ${tool}`]).status === 0;

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const scratch = () => { const d = mkdtempSync(join(tmpdir(), 'rotaris-launcher-test-')); dirs.push(d); return d; };

describe('the approved launcher', () => {
  it('is the pinned file, and a file differing by one byte is refused', () => {
    const bytes = check.approvedLauncherBytes();
    expect(sha256(bytes)).toBe(check.APPROVED_LAUNCHER.sha256);
    const copy = join(scratch(), 'AppRun');
    const changed = Buffer.from(bytes);
    changed[changed.length - 2] = 0x20;
    writeFileSync(copy, changed);
    expect(() => check.approvedLauncherBytes(copy)).toThrow(/is not the approved launcher/);
  });
  it('probes nothing, sets no trap, and ends in one exec of the executable with the arguments it was given', () => {
    const text = check.approvedLauncherBytes().toString('utf8');
    expect(text.startsWith('#!/bin/sh\n')).toBe(true);
    expect(text).not.toMatch(/unshare|\btrap\b|ELECTRON_|chrome-sandbox/);
    const statements = text.split('\n').filter((l) => l.trim() !== '' && !l.trim().startsWith('#'));
    expect(statements.filter((l) => /\bexec\b/.test(l))).toEqual(['exec "$APPDIR/rotaris" "$@"']);
    expect(statements.at(-1)).toBe('exec "$APPDIR/rotaris" "$@"');
    // A sandbox switch is named only in the pattern that refuses it.
    expect(statements.filter((l) => l.includes('no-sandbox'))).toHaveLength(1);
  });
  it('refuses exactly the switches Chromium defines to disable a sandbox', () => {
    const pattern = check.approvedLauncherBytes().toString('utf8').split('\n').find((l) => l.includes('no-sandbox'));
    expect(pattern?.trim().replace(/\)$/, '').split(' | ')).toEqual([...check.SANDBOX_DISABLING_SWITCHES]);
  });
  it('is byte for byte what the installed, patched app-builder-lib 26.18.0 generator writes, which refuses an EULA', () => {
    const abl = createRequire(appRequire.resolve('app-builder-lib/package.json'));
    expect((abl('app-builder-lib/package.json') as { version: string }).version).toBe('26.18.0');
    const { generateAppRunScript } = abl('app-builder-lib/out/targets/appimage/appImageUtil.js') as { generateAppRunScript: (c: Record<string, unknown>) => string };
    const config = { DesktopFileName: 'rotaris.desktop', ExecutableName: 'rotaris', ProductName: 'Rotaris', ProductFilename: 'Rotaris', ResourceName: 'appimagekit-rotaris' };
    expect(Buffer.from(generateAppRunScript(config), 'utf8').equals(check.approvedLauncherBytes())).toBe(true);
    expect(generateAppRunScript({ ...config, ExecutableName: 'other' })).toBe(check.approvedLauncherBytes().toString('utf8').replace('"$APPDIR/rotaris"', '"$APPDIR/other"'));
    expect(() => generateAppRunScript({ ...config, EulaFile: 'eula.txt', IsHtmlEula: false })).toThrow(/shows no EULA/);
  });
  it('replaces the generated launcher of rc14, which probed `unshare -Ur true` and added --no-sandbox when it failed', () => {
    const text = RC14_APPRUN.toString('utf8');
    expect(text).toMatch(/! unshare -Ur true 2>\/dev\/null ; then\n {2}NO_SANDBOX=\(--no-sandbox\)/);
    expect(RC14_APPRUN.equals(check.approvedLauncherBytes())).toBe(false);
  });
});

describe.skipIf(process.platform === 'win32')('the launcher under a POSIX shell, starting an inert double', () => {
  /** An AppDir holding the approved launcher and a double named like the executable; a PATH whose `unshare` records a call. */
  const appDir = () => {
    const root = scratch();
    const dir = join(root, 'AppDir');
    const bin = join(root, 'bin');
    const record = join(root, 'record');
    for (const d of [dir, bin, record]) mkdirSync(d);
    writeFileSync(join(dir, 'AppRun'), check.approvedLauncherBytes(), { mode: 0o755 });
    // The double starts nothing: it records that it was called, its arguments (NUL-separated) and two variables.
    writeFileSync(join(dir, 'rotaris'), '#!/bin/sh\nprintf x >> "$RECORD/calls"\nfor a do printf \'%s\\0\' "$a"; done > "$RECORD/argv"\nprintf \'%s\\n%s\\n\' "$PATH" "${LD_LIBRARY_PATH-}" > "$RECORD/env"\nexit "${DOUBLE_EXIT:-0}"\n', { mode: 0o755 });
    writeFileSync(join(bin, 'unshare'), '#!/bin/sh\nprintf x >> "$RECORD/unshare"\nexit 0\n', { mode: 0o755 });
    return { dir, bin, record };
  };
  type Run = { status: number | null; stderr: string; calls: number; argv: string[] | null; env: string[]; unshare: boolean };
  const run = (args: string[], { shell = 'sh', env = {}, appdir = true }: { shell?: string | null; env?: Record<string, string>; appdir?: boolean } = {}): Run => {
    const { dir, bin, record } = appDir();
    const launcher = join(dir, 'AppRun');
    const vars = { PATH: `${bin}:/usr/bin:/bin`, RECORD: record, ...(appdir ? { APPDIR: dir } : {}), ...env };
    const r = shell === null ? spawnSync(launcher, args, { env: vars, encoding: 'utf8' }) : spawnSync(shell, [launcher, ...args], { env: vars, encoding: 'utf8' });
    const at = (f: string) => join(record, f);
    const argv = existsSync(at('argv')) ? readFileSync(at('argv'), 'utf8') : null;
    return {
      status: r.status,
      stderr: r.stderr,
      calls: existsSync(at('calls')) ? readFileSync(at('calls'), 'utf8').length : 0,
      argv: argv === null ? null : argv === '' ? [] : argv.slice(0, -1).split('\0'),
      env: existsSync(at('env')) ? readFileSync(at('env'), 'utf8').split('\n') : [],
      unshare: existsSync(at('unshare')),
    };
  };
  const shells = ['sh', ...['dash', 'bash'].filter(has), null];

  it('starts the executable once with its arguments unchanged — none, a folder with spaces and a line break, the proof\'s own', () => {
    for (const shell of shells) {
      for (const args of [[], ['/home/u/my project'], ['/tmp/a\nb', ''], ['--enable-logging=stderr', '/tmp/workspace'], ['file:///home/u/x']]) {
        const r = run(args, { shell });
        expect(r, `${shell} ${JSON.stringify(args)}`).toMatchObject({ status: 0, calls: 1, argv: args, unshare: false });
      }
    }
  });
  it('sets the AppDir\'s paths in front of the environment\'s, as the generated launcher did', () => {
    const r = run([], { env: { LD_LIBRARY_PATH: '/opt/lib' } });
    expect(r.env[0]?.split(':').slice(0, 2)).toEqual([expect.stringMatching(/AppDir$/), expect.stringMatching(/AppDir\/usr\/sbin$/)]);
    expect(r.env[1]).toMatch(/AppDir\/usr\/lib:\/opt\/lib$/);
  });
  it('refuses every sandbox-disabling switch in every form Chromium reads, anywhere in the arguments, and starts nothing', () => {
    for (const name of check.SANDBOX_DISABLING_SWITCHES) {
      for (const form of [`--${name}`, `-${name}`, `--${name}=1`, `-${name}=`]) {
        for (const args of [[form], ['/tmp/folder', form], ['--', form]]) {
          const r = run(args);
          expect(r, JSON.stringify(args)).toMatchObject({ status: 64, calls: 0, unshare: false });
          expect(r.stderr).toContain(`start refused: ${form} would disable a Chromium sandbox`);
        }
      }
    }
    for (const shell of shells) expect(run(['--no-sandbox'], { shell })).toMatchObject({ status: 64, calls: 0 });
  });
  it('reads as Chromium does: a different name, case or prefix is not the switch and is passed on unchanged', () => {
    for (const arg of ['--no-sandboxes', '---no-sandbox', 'no-sandbox', '--NO-SANDBOX', '/no-sandbox', '--enable-sandbox', '--disable-gpu']) {
      expect(run([arg]), arg).toMatchObject({ status: 0, calls: 1, argv: [arg] });
      expect(check.disablingSwitches([arg]), arg).toEqual([]);
    }
  });
  it('disablingSwitches, which the renderer-sandbox reading uses, refuses exactly what the launcher refuses', () => {
    for (const name of check.SANDBOX_DISABLING_SWITCHES) {
      for (const form of [`--${name}`, `-${name}`, `--${name}=1`, `-${name}=`]) {
        expect(check.disablingSwitches(['/tmp/x', form, '--']), form).toEqual([form]);
        expect(run([form]).status, form).toBe(64);
      }
    }
  });
  it('finds its AppDir from its own path when the runtime set none', () => {
    expect(run(['/tmp/x'], { appdir: false })).toMatchObject({ status: 0, calls: 1, argv: ['/tmp/x'] });
    expect(run(['/tmp/x'], { appdir: false, shell: null })).toMatchObject({ status: 0, calls: 1 });
  });
  it('hands on the executable\'s own exit and never retries', () => {
    expect(run([], { env: { DOUBLE_EXIT: '7' } })).toMatchObject({ status: 7, calls: 1, argv: [] });
  });
  it('prepares and starts nothing under APPIMAGE_EXIT_AFTER_INSTALL, and still refuses a sandbox switch first', () => {
    expect(run(['/tmp/x'], { env: { APPIMAGE_EXIT_AFTER_INSTALL: '1' } })).toMatchObject({ status: 0, calls: 0 });
    expect(run(['--no-sandbox'], { env: { APPIMAGE_EXIT_AFTER_INSTALL: '1' } })).toMatchObject({ status: 64, calls: 0 });
  });
});

describe('the desktop entry', () => {
  it('accepts the entry the rc14 build wrote', () => {
    expect(check.desktopProblems(RC14_DESKTOP)).toEqual([]);
  });
  it('refuses a sandbox switch in Exec, no Exec, a second or localised Exec, an action group, a group first missing, CRLF, empty', () => {
    const text = RC14_DESKTOP.toString('utf8');
    const variants = [
      text.replace('Exec=AppRun %U', 'Exec=AppRun --no-sandbox %U'),
      text.replace('Exec=AppRun %U\n', ''),
      text.replace('Exec=AppRun %U\n', 'Exec=AppRun %U\nExec=AppRun --no-sandbox %U\n'),
      text.replace('Exec=AppRun %U\n', 'Exec=AppRun %U\nExec[de]=AppRun --no-sandbox %U\n'),
      text.replace('Exec=AppRun %U', 'Exec = AppRun %U'),
      `${text}\n[Desktop Action unsafe]\nName=x\n`,
      text.replace('[Desktop Entry]\n', ''),
      text.replace(/\n/g, '\r\n'),
      '',
    ];
    for (const v of variants) expect(check.desktopProblems(Buffer.from(v, 'utf8')), JSON.stringify(v.slice(0, 80))).not.toEqual([]);
  });
});

describe('the runtime', () => {
  it('holds the prefix to the pinned static runtime of toolset 1.0.3 by length and digest', () => {
    expect(check.APPROVED_RUNTIME).toMatchObject({ toolset: '1.0.3', bytes: 944632, sha256: '2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d' });
    const prefix = Buffer.alloc(4096, 0x52);
    const image = Buffer.concat([prefix, Buffer.from('hsqs')]);
    expect(check.runtimeProblems(image, { bytes: 4096, sha256: sha256(prefix) })).toEqual([]);
    expect(check.runtimeProblems(image)).not.toEqual([]);
    expect(check.runtimeProblems(image, { bytes: 4096, sha256: '0'.repeat(64) })).not.toEqual([]);
    expect(check.runtimeProblems(prefix, { bytes: 4096, sha256: sha256(prefix) })).not.toEqual([]);
  });
  it('wants one regular AppRun, one regular rotaris and exactly one desktop entry, a regular rotaris.desktop', () => {
    const e = (type: string, name: string) => ({ type, name });
    const good = [e('file', 'AppRun'), e('file', 'rotaris'), e('file', 'rotaris.desktop'), e('symlink', '.DirIcon'), e('directory', 'usr')];
    expect(check.entryProblems(good)).toEqual([]);
    for (const bad of [
      good.filter((x) => x.name !== 'AppRun'),
      good.filter((x) => x.name !== 'rotaris'),
      good.filter((x) => x.name !== 'rotaris.desktop'),
      [...good.filter((x) => x.name !== 'AppRun'), e('symlink', 'AppRun')],
      [...good.filter((x) => x.name !== 'rotaris'), e('symlink', 'rotaris')],
      [...good.filter((x) => x.name !== 'rotaris.desktop'), e('symlink', 'rotaris.desktop')],
      [...good, e('file', 'other.desktop')],
      [...good.filter((x) => x.name !== 'rotaris.desktop'), e('file', 'other.desktop')],
    ]) expect(check.entryProblems(bad)).not.toEqual([]);
  });
});

describe.skipIf(!has('mksquashfs'))('verifyAppImageLauncher over real squashfs images behind a synthetic runtime', () => {
  const PREFIX = Buffer.alloc(8192, 0x52);
  const RUNTIME = { bytes: PREFIX.length, sha256: sha256(PREFIX) };
  /** Builds an image as the generator does: mksquashfs at an offset, then the prefix over the first bytes. */
  const build = (stage: (root: string) => void, { comp = 'zstd', fragments = false }: { comp?: string; fragments?: boolean } = {}) => {
    const dir = scratch();
    const root = join(dir, 'stage');
    mkdirSync(root);
    stage(root);
    const out = join(dir, 'image.AppImage');
    const args = [root, out, '-offset', String(PREFIX.length), '-all-root', '-noappend', '-no-progress', '-quiet', '-no-xattrs', '-comp', comp, ...(fragments ? [] : ['-no-fragments'])];
    const r = spawnSync('mksquashfs', args, { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const bytes = readFileSync(out);
    PREFIX.copy(bytes, 0);
    writeFileSync(out, bytes);
    return out;
  };
  const write = (root: string, name: string, bytes: Buffer | string, mode = 0o644) => { writeFileSync(join(root, name), bytes); chmodSync(join(root, name), mode); };
  const standard = (root: string, appRun: Buffer = check.approvedLauncherBytes(), desktop: Buffer = RC14_DESKTOP) => {
    write(root, 'AppRun', appRun, 0o755);
    write(root, 'rotaris.desktop', desktop);
    write(root, 'rotaris', 'inert test payload, not the product\n', 0o755);
    mkdirSync(join(root, 'usr', 'lib'), { recursive: true });
    symlinkSync('usr/lib', join(root, '.DirIcon'));
  };
  const verify = (file: string) => check.verifyAppImageLauncher(file, { runtime: RUNTIME });
  /** Pseudo-random bytes, seeded, so a block does not compress away. */
  const noise = (n: number, seed = 7) => { const b = Buffer.alloc(n); let x = seed; for (let i = 0; i < n; i += 1) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; } return b; };

  it('accepts the approved launcher and entry under zstd and gzip, with and without fragments, naming the bytes it read', () => {
    for (const comp of ['zstd', 'gzip']) {
      for (const fragments of [false, true]) {
        const file = build((r) => standard(r), { comp, fragments });
        const verdict = verify(file);
        expect(verdict.problems, `${comp} fragments=${fragments}`).toEqual([]);
        expect(verdict).toMatchObject({ ok: true, compressor: comp, sha256: sha256(readFileSync(file)), appRunSha256: check.APPROVED_LAUNCHER.sha256, desktopSha256: sha256(RC14_DESKTOP) });
      }
    }
  });
  it('reads files of several blocks, a sparse block, a fragment tail, a hard link and a root of 300 entries as unsquashfs does', () => {
    const blob = noise(300_000);
    const sparse = Buffer.concat([Buffer.alloc(131072), noise(5000, 3)]);
    const names = Array.from({ length: 300 }, (_, i) => `entry-with-a-long-name-to-fill-the-directory-${String(i).padStart(3, '0')}`);
    for (const fragments of [false, true]) {
      const file = build((r) => {
        standard(r);
        write(r, 'blob.bin', blob);
        write(r, 'sparse.bin', sparse);
        linkSync(join(r, 'AppRun'), join(r, 'AppRun.link'));
        for (const n of names) write(r, n, n);
      }, { fragments });
      const root = check.readSquashfsRoot(readFileSync(file).subarray(PREFIX.length));
      expect(root.read('blob.bin').equals(blob)).toBe(true);
      expect(root.read('sparse.bin').equals(sparse)).toBe(true);
      expect(root.read('AppRun.link').equals(check.approvedLauncherBytes())).toBe(true);
      expect(root.read(names[299] as string).toString()).toBe(names[299]);
      expect(root.entries.filter((e) => e.name.startsWith('entry-'))).toHaveLength(300);
      expect(verify(file).ok).toBe(true);
      if (has('unsquashfs')) {
        for (const name of ['AppRun', 'rotaris.desktop', 'blob.bin', 'sparse.bin']) {
          const cat = spawnSync('unsquashfs', ['-o', String(PREFIX.length), '-cat', file, name], { maxBuffer: 4 << 20 });
          expect(cat.status).toBe(0);
          expect(root.read(name).equals(cat.stdout), name).toBe(true);
        }
      }
    }
  });
  it('refuses the rc14 launcher, a sandbox switch in Exec, an action group, a missing, a second or a linked entry, a linked or a directory AppRun, no executable', () => {
    const cases: [string, (root: string) => void, RegExp][] = [
      ['rc14 AppRun', (r) => standard(r, RC14_APPRUN), /AppRun is not the approved launcher \(sha256 c50351f9f11b/],
      ['Exec with --no-sandbox', (r) => standard(r, undefined, Buffer.from(RC14_DESKTOP.toString('utf8').replace('Exec=AppRun %U', 'Exec=AppRun --no-sandbox %U'))), /Exec lines/],
      ['an action group', (r) => standard(r, undefined, Buffer.from(`${RC14_DESKTOP.toString('utf8')}[Desktop Action x]\nExec=AppRun --no-sandbox\n`)), /groups|Exec lines/],
      ['no desktop entry', (r) => { standard(r); rmSync(join(r, 'rotaris.desktop')); }, /no desktop entry/],
      ['a second desktop entry', (r) => { standard(r); write(r, 'other.desktop', RC14_DESKTOP); }, /exactly one regular rotaris\.desktop/],
      ['a linked desktop entry', (r) => { standard(r); rmSync(join(r, 'rotaris.desktop')); write(r, 'entry', RC14_DESKTOP); symlinkSync('entry', join(r, 'rotaris.desktop')); }, /rotaris\.desktop \(symlink\)/],
      ['a linked AppRun', (r) => { standard(r); rmSync(join(r, 'AppRun')); write(r, 'launcher', check.approvedLauncherBytes(), 0o755); symlinkSync('launcher', join(r, 'AppRun')); }, /AppRun \(symlink\)/],
      ['a directory AppRun', (r) => { standard(r); rmSync(join(r, 'AppRun')); mkdirSync(join(r, 'AppRun')); }, /AppRun \(directory\)/],
      ['no executable', (r) => { standard(r); rmSync(join(r, 'rotaris')); }, /no rotaris/],
    ];
    for (const [name, stage, problem] of cases) {
      const verdict = verify(build(stage));
      expect(verdict.ok, name).toBe(false);
      expect(verdict.problems.join('; '), name).toMatch(problem);
    }
  });
  it('refuses an image cut short, an unknown compressor, a broken magic, another runtime, a link to the image and no file', () => {
    const file = build((r) => standard(r));
    const bytes = readFileSync(file);
    const variant = (change: (b: Buffer) => Buffer) => { const f = join(scratch(), 'v.AppImage'); writeFileSync(f, change(Buffer.from(bytes))); return verify(f); };
    // mksquashfs pads the image to 4 KiB, so the cut is made inside the bytes its superblock says it uses.
    const used = Number(bytes.readBigUInt64LE(PREFIX.length + 40));
    for (const keep of [used - 1, Math.floor(used / 2), 50]) {
      expect(variant((b) => b.subarray(0, PREFIX.length + keep)).problems.join(), String(keep)).toMatch(/cannot be read/);
    }
    expect(variant((b) => { b.writeUInt16LE(4, PREFIX.length + 20); return b; }).problems.join()).toMatch(/compressor 4/);
    expect(variant((b) => { b[PREFIX.length] = 0; return b; }).problems.join()).toMatch(/magic/);
    expect(variant((b) => { b.writeUInt8(b.readUInt8(100) ^ 1, 100); return b; }).problems.join()).toMatch(/not the approved static runtime/);
    expect(variant((b) => b.subarray(0, PREFIX.length)).problems.join()).toMatch(/no longer than/);
    const link = join(scratch(), 'link.AppImage');
    symlinkSync(file, link);
    expect(verify(link).problems.join()).toMatch(/not a regular file \(a symbolic link/);
    expect(verify(join(scratch(), 'absent.AppImage')).problems.join()).toMatch(/not a regular file the check can read/);
    expect(check.verifyAppImageLauncher(file).problems.join()).toMatch(/approved static runtime/);
  });
});

describe('verifyAppImageLauncher reads the image through one descriptor it opened (CodeQL file race; RQ-20261215-F05A3Q)', () => {
  const POSIX = process.platform !== 'win32';
  const openFds = () => (process.platform === 'linux' ? readdirSync('/proc/self/fd').length : 0);
  const prefix = Buffer.alloc(4096, 0x52);
  const RUNTIME = { bytes: prefix.length, sha256: sha256(prefix) };

  it('names the bytes of a regular file and leaves no descriptor open, refused or not', () => {
    const file = join(scratch(), 'image.AppImage');
    writeFileSync(file, Buffer.concat([prefix, Buffer.from('not a squashfs')]));
    const before = openFds();
    const verdict = check.verifyAppImageLauncher(file, { runtime: RUNTIME });
    expect(verdict).toMatchObject({ ok: false, sha256: sha256(readFileSync(file)), bytes: prefix.length + 14 });
    expect(check.verifyAppImageLauncher(join(scratch(), 'absent.AppImage')).ok).toBe(false);
    expect(openFds()).toBe(before);
  });
  it('refuses a directory, reading nothing', () => {
    const verdict = check.verifyAppImageLauncher(scratch(), { runtime: RUNTIME });
    expect(verdict).toMatchObject({ ok: false, sha256: null });
    expect(verdict.problems.join()).toMatch(/not a regular file/);
  });
  it.skipIf(!POSIX)('refuses a symbolic link to a regular image, and a dangling one, never following it', () => {
    const d = scratch();
    const target = join(d, 'image.AppImage');
    writeFileSync(target, Buffer.concat([prefix, Buffer.from('hsqs')]));
    symlinkSync(target, join(d, 'link.AppImage'));
    symlinkSync(join(d, 'missing.AppImage'), join(d, 'dangling.AppImage'));
    for (const name of ['link.AppImage', 'dangling.AppImage']) {
      const verdict = check.verifyAppImageLauncher(join(d, name), { runtime: RUNTIME });
      expect(verdict, name).toMatchObject({ ok: false, sha256: null });
      expect(verdict.problems.join(), name).toMatch(/not a regular file \(a symbolic link/);
    }
  });
  it.skipIf(!POSIX || !has('mkfifo'))('refuses a FIFO without waiting for a writer (in a bounded child)', () => {
    const fifo = join(scratch(), 'image.AppImage');
    expect(spawnSync('mkfifo', [fifo]).status).toBe(0);
    const modulePath = join(LIB, 'appimage-launcher.mjs');
    const script = `import(${JSON.stringify(pathToFileURL(modulePath).href)}).then((m) => console.log(JSON.stringify(m.verifyAppImageLauncher(${JSON.stringify(fifo)}))))`;
    const child = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 10_000 });
    expect(child.signal, 'the check waited on the FIFO until it was killed').toBeNull();
    const verdict = JSON.parse(child.stdout) as check.Verdict;
    expect(verdict).toMatchObject({ ok: false, sha256: null });
    expect(verdict.problems.join()).toMatch(/not a regular file/);
  });
});

describe('where the check stands', () => {
  const hooks = appRequire('./scripts/build-hooks.cjs') as {
    artifactBuildCompleted: (ctx: unknown) => Promise<void>;
    checkLauncher: (file: string, verify?: (file: string) => Partial<check.Verdict>) => Promise<unknown>;
  };
  const declared = (appRequire('./package.json') as { version: string }).version;
  const linux = (file: string) => ({ file, packager: { platform: { nodeName: 'linux' } } });

  it('build hook: an AppImage by the declared name is checked and refused when its launcher cannot be read; the Debian package is not', async () => {
    const produced = join(scratch(), artifactName(declared, 'appimage'));
    await expect(hooks.artifactBuildCompleted(linux(produced))).rejects.toThrow(/^launcher: .*not a regular file the check can read/);
    writeFileSync(produced, Buffer.alloc(2048, 1));
    await expect(hooks.artifactBuildCompleted(linux(produced))).rejects.toThrow(/^launcher: .*no longer than the approved static runtime/);
    await expect(hooks.artifactBuildCompleted(linux(join(scratch(), artifactName(declared, 'deb'))))).resolves.toBeUndefined();
  });
  it('build hook: checkLauncher throws on a refused verdict and returns an accepted one', async () => {
    const accepted = { ok: true, problems: [], sha256: 'a'.repeat(64), compressor: 'zstd' };
    await expect(hooks.checkLauncher('/x.AppImage', () => accepted)).resolves.toBe(accepted);
    await expect(hooks.checkLauncher('/x.AppImage', () => ({ ok: false, problems: ['AppRun is not the approved launcher'], sha256: 'b'.repeat(64) }))).rejects.toThrow(/^launcher: x\.AppImage .*not the approved launcher/);
  });
  it('proof: each subject is read as data and refused before the scratch profile and before any launch', () => {
    const text = readFileSync(join(SCRIPTS, 'linux-acceptance-proof.mjs'), 'utf8');
    const scratch = text.search(/^rmSync\(scratch/m);
    expect(scratch).toBeGreaterThan(0);
    expect(text.slice(scratch + 1).search(/rmSync\(scratch/)).toBe(-1);
    // The AppImage named by --appimage: its launcher verdict, then the refusal, both before the scratch profile.
    const call = text.search(/^ {2}const launcher = verifyAppImageLauncher\(appImage\);$/m);
    expect(call).toBeGreaterThan(text.search(/^ {2}const appImage = resolve\(appImageArg\);$/m));
    expect(text.slice(call).split('\n')[1]).toMatch(/^ {2}if \(!launcher\.ok\) refuse\(/);
    // The installed package: its evidence and the AppImage beside it read, any problem refused, before the scratch profile.
    const installed = text.search(/^ {2}const installed = installedPackageEvidence\(/m);
    const beside = text.search(/^ {2}const image = images\.length === 1 \? verifyAppImageLauncher\(/m);
    const refused = text.search(/^ {2}if \(problems\.length > 0\) refuse\(/m);
    for (const at of [call, installed, beside, refused]) expect(at).toBeGreaterThan(0);
    expect(refused).toBeGreaterThan(Math.max(installed, beside));
    expect(scratch).toBeGreaterThan(Math.max(call, refused));
    // PD-STARTUP-013 revision 2: on Ubuntu 24.04 x86_64 an AppImage is refused before it is read, before any launch.
    const deferred = text.search(/^ {2}if \(ubuntu2404x64\(host\)\) refuse\(\{ subject: 'AppImage', appImage, deferred: true \}, `the AppImage is deferred on Ubuntu 24\.04 x86_64/m);
    expect(deferred).toBeGreaterThan(text.search(/^ {2}const appImage = resolve\(appImageArg\);$/m));
    expect(deferred).toBeLessThan(call);
    expect(text.slice(text.search(/^ {2}const appImage = resolve\(appImageArg\);$/m), deferred)).not.toMatch(/existsSync|readFileSync|verifyAppImageLauncher|statSync/);
    expect(text).toMatch(/^ {2}const onTarget = ubuntu2404x64\(host\);$/m);
    // A refusal exits before anything is started, and nothing launches before the scratch profile.
    expect(text).toMatch(/^const refuse = \(body, why\) => \{\n {2}report\(\{ \.\.\.body, refused: why \}\);\n.*\n {2}process\.exit\(1\);\n\};$/m);
    expect(text.slice(0, scratch)).not.toMatch(/spawnBounded\(|await launch\(|rmSync\(/);
    expect(text).toMatch(/process\.exit\(unchanged && Object\.values\(criteria\)\.every/);
  });
  it('proof: every launch is read for its sandbox as the invoking user, the first handed over, and both readings are criteria', () => {
    const text = readFileSync(join(SCRIPTS, 'linux-acceptance-proof.mjs'), 'utf8');
    expect(text).toMatch(/^ {2}launches\.push\(await launch\(\{ command: measured\.command, args: .*, uid, handOver: n === 1 \}\)\);$/m);
    expect(text).toMatch(/^const criteria = \{ 'AC-1': measured\.ac1\(launches\), \.\.\.criteriaOf\(launches\) \};$/m);
    expect(text).not.toMatch(/--no-sandbox|disable-setuid-sandbox/);
  });
});
