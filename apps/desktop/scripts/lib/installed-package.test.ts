/**
 * RQ-20261216-K5ETNZ (PD-STARTUP-013 revision 2; ADR-0066's note of 2026-12-16) — the installed Debian package as
 * linux-acceptance-proof reads it (`installed-package.mjs`): the package the build just made, and that exactly it is what
 * the package manager installed, with an entry an ordinary user starts and nobody but root can replace. Every reading is
 * held to a passing host and then to each counterfactual alone. Nothing here installs a package or runs `dpkg`: the host
 * is a scripted double (`Io`), and the CLI runs against a temporary repository and release directory.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as ip from './installed-package.mjs';

const HERE = import.meta.dirname;
const DEB = '/r/Rotaris-0.1.0rc15-linux-x86_64.deb';
const SHA = 'a'.repeat(64);
/** The desktop entry rc14's package installs, as read from it (2026-12-16). */
const ENTRY = [
  '[Desktop Entry]', 'Name=Rotaris', 'Exec=/opt/Rotaris/rotaris %U', 'Terminal=false', 'Type=Application', 'Icon=rotaris',
  'StartupWMClass=Rotaris', 'Categories=Development;IDE;', 'MimeType=inode/directory;', 'Comment=A desktop application', '',
].join('\n');
const MD5 = '4d42118d35941e0f664dddbd83f633c5  opt/Rotaris/LICENSE.electron.txt\n710b06d305401537a5cbb19793d3416c  opt/Rotaris/chrome-sandbox\n';

type Meta = { uid: number; mode: number; file: boolean; directory: boolean; symlink: boolean };
const file = (mode = 0o100755, uid = 0): Meta => ({ uid, mode, file: true, directory: false, symlink: false });
const dir = (mode = 0o40755, uid = 0): Meta => ({ uid, mode, file: false, directory: true, symlink: false });

/** A host where exactly this package is installed as it should be; `over` changes one answer. */
type Answer = { status: number | null; stdout: string; stderr?: string; error?: string };
function host(over: { run?: Record<string, Answer>; text?: Record<string, string | null>; meta?: Record<string, Meta | null> } = {}) {
  const run: Record<string, Answer> = {
    'dpkg-deb -f': { status: 0, stdout: 'Package: rotaris\nVersion: 0.1.0~rc15\nArchitecture: amd64\n' },
    'dpkg-query -W': { status: 0, stdout: 'ii \t0.1.0~rc15\tamd64' },
    'dpkg-deb -I': { status: 0, stdout: MD5 },
    'dpkg-query --control-path': { status: 0, stdout: '/var/lib/dpkg/info/rotaris.md5sums\n' },
    'dpkg --verify': { status: 0, stdout: '' },
    'dpkg-query -L': { status: 0, stdout: '/.\n/opt\n/opt/Rotaris\n/opt/Rotaris/rotaris\n/opt/Rotaris/chrome-sandbox\n/usr/share/applications/rotaris.desktop\n' },
    ...over.run,
  };
  const text: Record<string, string | null> = {
    '/var/lib/dpkg/info/rotaris.md5sums': MD5,
    '/usr/share/applications/rotaris.desktop': ENTRY,
    '/etc/apparmor.d/rotaris': 'profile "rotaris" "/opt/Rotaris/rotaris" flags=(unconfined) { userns, }',
    '/proc/sys/kernel/apparmor_restrict_unprivileged_userns': '1\n',
    ...over.text,
  };
  const meta: Record<string, Meta | null> = {
    '/opt/Rotaris/rotaris': file(), '/opt/Rotaris': dir(), '/opt': dir(), '/': dir(),
    '/usr/share/applications/rotaris.desktop': file(0o100644), '/opt/Rotaris/chrome-sandbox': file(0o100755),
    ...over.meta,
  };
  const calls: string[][] = [];
  const io = {
    run: (command: string, args: string[]) => {
      calls.push([command, ...args]);
      const key = `${command} ${args[0]}`;
      const answer = run[key];
      if (answer === undefined) throw new Error(`the double was asked an unscripted ${key}`);
      return { status: answer.status, stdout: answer.stdout, stderr: answer.stderr ?? '', error: answer.error ?? null };
    },
    readText: (path: string) => (path in text ? (text[path] ?? null) : null),
    meta: (path: string) => (path in meta ? (meta[path] ?? null) : null),
  };
  return { io, calls };
}
const evidence = (over: Parameters<typeof host>[0] = {}, input: { sha256?: string; expectedSha256?: string | null; uid?: number } = {}) =>
  ip.installedPackageEvidence({ deb: DEB, sha256: input.sha256 ?? SHA, expectedSha256: input.expectedSha256 ?? SHA, uid: input.uid ?? 1001, io: host(over).io });

describe('the installed package', () => {
  it('holds where exactly this package is installed, its entry REQ-STARTUP-024\'s, and reports the sandbox setup without deciding on it', () => {
    const e = evidence();
    expect(e.problems).toEqual([]);
    expect(e).toMatchObject({
      held: true, package: 'rotaris', version: '0.1.0~rc15', architecture: 'amd64', sha256: SHA,
      installed: { state: 'ii', version: '0.1.0~rc15', architecture: 'amd64' },
      desktopEntry: '/usr/share/applications/rotaris.desktop', executable: '/opt/Rotaris/rotaris',
      sandboxSetup: { chromeSandbox: { uid: 0, mode: '755', setuid: false }, apparmorProfile: true, restrictUnprivilegedUserns: '1' },
    });
    const setuidHelper = evidence({ meta: { '/opt/Rotaris/chrome-sandbox': file(0o104755) }, text: { '/etc/apparmor.d/rotaris': null } });
    expect(setuidHelper).toMatchObject({ held: true, sandboxSetup: { chromeSandbox: { setuid: true }, apparmorProfile: false } });
  });
  it('reads, and never installs: every command it runs is a read of the package or the database', () => {
    const { io, calls } = host();
    ip.installedPackageEvidence({ deb: DEB, sha256: SHA, uid: 1001, io });
    expect(calls.map((c) => c.slice(0, 2).join(' ')).sort()).toEqual(['dpkg --verify', 'dpkg-deb -I', 'dpkg-deb -f', 'dpkg-query --control-path', 'dpkg-query -L', 'dpkg-query -W']);
    expect(JSON.stringify(calls)).not.toMatch(/apt|--install|-i"|sudo|--remove|--purge|--configure|chmod|apparmor_parser|sysctl/);
  });
  it('reads no partial answer: output cut off at the bound (ENOBUFS) is named and refused, never compared or searched (CI run 49816803884)', () => {
    const cut = 'spawnSync dpkg-deb ENOBUFS (its output passed the 67108864-byte bound)';
    const md5 = evidence({ run: { 'dpkg-deb -I': { status: null, stdout: MD5.slice(0, 40), error: cut } } });
    expect(md5.held).toBe(false);
    expect(md5.problems).toEqual([`the md5sums of ${DEB} cannot be read whole: ${cut}; the 40 characters it printed are not read as an answer`]);
    const listing = 'spawnSync dpkg-query ENOBUFS (its output passed the 67108864-byte bound)';
    const list = evidence({ run: { 'dpkg-query -L': { status: null, stdout: '/opt/Rotaris/rotaris\n/usr/share/applications/rotaris.desktop\n', error: listing } } });
    expect(list).toMatchObject({ held: false, desktopEntry: null });
    expect(list.problems).toEqual([`the package manager cannot list rotaris's files whole: ${listing}; the 61 characters it printed are not read as an answer`]);
    // An error is a failure even beside a clean exit status.
    const odd = evidence({ run: { 'dpkg --verify': { status: 0, stdout: '', error: 'spawnSync dpkg ETIMEDOUT' } } });
    expect(odd.problems.join()).toMatch(/dpkg --verify rotaris finds .*spawnSync dpkg ETIMEDOUT/);
  });
  it('the host runner reads past spawnSync\'s 1 MiB default, and ends a command past its bound with ENOBUFS and no answer', () => {
    const print = (bytes: number) => ['-e', `process.stdout.write('x'.repeat(${bytes}))`];
    const whole = ip.hostRun(process.execPath, print(3 * 1024 * 1024));
    expect(whole).toMatchObject({ status: 0, error: null });
    expect(whole.stdout).toHaveLength(3 * 1024 * 1024);
    expect(ip.OUTPUT_LIMIT).toBe(64 * 1024 * 1024);
    const over = ip.hostRun(process.execPath, print(64 * 1024), 1024);
    expect(over.status).toBeNull();
    expect(over.error).toMatch(/ENOBUFS \(its output passed the 1024-byte bound\)$/);
  });
  it('fails on each counterfactual alone, and names it', () => {
    const cases: [string, Parameters<typeof host>[0], Parameters<typeof evidence>[1], RegExp][] = [
      ['run as root', {}, { uid: 0 }, /runs as root/],
      ['another file than the one read before the install', {}, { sha256: 'b'.repeat(64) }, /not the a{64} read before it was installed/],
      ['an unreadable package', { run: { 'dpkg-deb -f': { status: 2, stdout: '', stderr: 'not a Debian format archive' } } }, {}, /cannot read .*control fields: not a Debian format archive/],
      ['another architecture', { run: { 'dpkg-deb -f': { status: 0, stdout: 'Package: rotaris\nVersion: 1\nArchitecture: i386\n' } } }, {}, /Architecture is "i386", not amd64/],
      ['not installed', { run: { 'dpkg-query -W': { status: 1, stdout: '', stderr: 'dpkg-query: no packages found matching rotaris' } } }, {}, /no record of rotaris.*this proof never installs/],
      ['removed, its configuration kept', { run: { 'dpkg-query -W': { status: 0, stdout: 'rc \t0.1.0~rc15\tamd64' } } }, {}, /"rc" in the package manager, not installed/],
      ['another version installed', { run: { 'dpkg-query -W': { status: 0, stdout: 'ii \t0.1.0~rc14\tamd64' } } }, {}, /installed rotaris is 0\.1\.0~rc14 amd64, not .*0\.1\.0~rc15/],
      ['another build installed', { text: { '/var/lib/dpkg/info/rotaris.md5sums': MD5.replace('4d42', '0000') } }, {}, /md5sums is not .*another build/],
      ['a package whose md5sums cannot be read', { run: { 'dpkg-deb -I': { status: 2, stdout: '', stderr: 'no md5sums' } } }, {}, /the md5sums of .* cannot be read whole: no md5sums/],
      ['a package with empty md5sums', { run: { 'dpkg-deb -I': { status: 0, stdout: '' } } }, {}, /carries no md5sums/],
      ['an unreadable database record', { text: { '/var/lib/dpkg/info/rotaris.md5sums': null } }, {}, /md5sums for rotaris cannot be read/],
      ['an installed file changed', { run: { 'dpkg --verify': { status: 1, stdout: '??5??????   /opt/Rotaris/rotaris\n' } } }, {}, /dpkg --verify rotaris finds .*\?\?5\?\?\?\?\?\?/],
      ['verify printing but exiting 0', { run: { 'dpkg --verify': { status: 0, stdout: 'missing     /opt/Rotaris/resources.pak\n' } } }, {}, /finds installed files that differ from the package: missing/],
      ['two desktop entries', { run: { 'dpkg-query -L': { status: 0, stdout: '/opt/Rotaris/rotaris\n/usr/share/applications/a.desktop\n/usr/share/applications/b.desktop\n' } } }, {}, /installs 2 desktop entries, not one/],
      ['an unreadable desktop entry', { text: { '/usr/share/applications/rotaris.desktop': null } }, {}, /rotaris\.desktop cannot be read/],
      ['a switch in the entry', { text: { '/usr/share/applications/rotaris.desktop': ENTRY.replace('rotaris %U', 'rotaris --no-sandbox %U') } }, {}, /Exec carries --no-sandbox/],
      ['an entry starting something else', { text: { '/usr/share/applications/rotaris.desktop': ENTRY.replace('/opt/Rotaris/rotaris', '/usr/bin/rotaris') } }, {}, /Exec is "\/usr\/bin\/rotaris %U", not "\/opt\/Rotaris\/rotaris %U"/],
      ['the executable not the package\'s', { run: { 'dpkg-query -L': { status: 0, stdout: '/usr/share/applications/rotaris.desktop\n' } } }, {}, /does not install \/opt\/Rotaris\/rotaris/],
      ['an executable the user owns', { meta: { '/opt/Rotaris/rotaris': file(0o100755, 1001) } }, {}, /rotaris is owned by uid 1001, not root/],
      ['a group-writable install directory', { meta: { '/opt/Rotaris': dir(0o40775) } }, {}, /\/opt\/Rotaris is writable by its group or by others \(mode 775\)/],
      ['a world-writable /opt', { meta: { '/opt': dir(0o40777) } }, {}, /\/opt is writable/],
      ['a set-uid executable', { meta: { '/opt/Rotaris/rotaris': file(0o104755) } }, {}, /rotaris is set-uid or set-gid \(mode 4755\)/],
      ['a set-gid executable', { meta: { '/opt/Rotaris/rotaris': file(0o102755) } }, {}, /set-uid or set-gid \(mode 2755\)/],
      ['an executable that is a link', { meta: { '/opt/Rotaris/rotaris': { ...file(), file: false, symlink: true } } }, {}, /rotaris is a symbolic link/],
      ['an unreadable executable', { meta: { '/opt/Rotaris/rotaris': null } }, {}, /\/opt\/Rotaris\/rotaris cannot be read/],
      ['a world-writable desktop entry', { meta: { '/usr/share/applications/rotaris.desktop': file(0o100666) } }, {}, /rotaris\.desktop is writable/],
    ];
    for (const [name, over, input, problem] of cases) {
      const e = evidence(over, input);
      expect(e.held, name).toBe(false);
      expect(e.problems.join('; '), name).toMatch(problem);
    }
  });
});

describe('the desktop entry, the control fields and the trusted path', () => {
  it('accepts REQ-STARTUP-024\'s entry and refuses each departure, reading the [Desktop Entry] group alone', () => {
    expect(ip.entryProblems(ENTRY)).toEqual([]);
    expect(ip.entryProblems(`${ENTRY}\n[Desktop Action New]\nExec=/opt/Rotaris/rotaris --no-sandbox\n`)).toEqual([]);
    expect(ip.entryProblems(ENTRY.replace('Exec=/opt/Rotaris/rotaris %U\n', ''))).toContain('the desktop entry\'s Exec is missing, not "/opt/Rotaris/rotaris %U"');
    expect(ip.entryProblems(ENTRY.replace('Exec=/opt/Rotaris/rotaris %U', 'Exec=AppRun %U')).join()).toMatch(/Exec is "AppRun %U"/);
    expect(ip.entryProblems(ENTRY.replace('rotaris %U', 'rotaris --disable-setuid-sandbox %U')).join()).toMatch(/carries --disable-setuid-sandbox/);
    expect(ip.entryProblems(ENTRY.replace('Categories=Development;IDE;', 'Categories=Development;')).join()).toMatch(/Categories is "Development;", not "Development;IDE;" \(REQ-STARTUP-024\)/);
    expect(ip.entryProblems(ENTRY.replace('Terminal=false', 'Terminal=true')).join()).toMatch(/Terminal is "true"/);
    expect(ip.entryProblems(`${ENTRY}Exec=/opt/Rotaris/rotaris %U\n`)).toContain('the desktop entry repeats Exec');
  });
  it('reads control fields with continuation lines', () => {
    expect(ip.parseControl('Package: rotaris\nDescription: one\n two\nArchitecture: amd64\n')).toEqual({ Package: 'rotaris', Description: 'one\ntwo', Architecture: 'amd64' });
  });
  it('names every directory above a path, nearest first, the root last', () => {
    expect(ip.directoriesAbove('/opt/Rotaris/rotaris')).toEqual(['/opt/Rotaris', '/opt', '/']);
    // POSIX on every host: the installed tree is Linux's, so no Windows separator or drive may enter the chain.
    expect(ip.directoriesAbove('/opt/Rotaris/rotaris').some((d) => d.includes('\\') || /^[A-Za-z]:/.test(d))).toBe(false);
  });
  it('trusts a root-owned path nobody else can write, and refuses each other shape', () => {
    expect(ip.trustProblems('/x', file(), 'executable')).toEqual([]);
    expect(ip.trustProblems('/d', dir(), 'directory')).toEqual([]);
    expect(ip.trustProblems('/d', file(), 'directory')).toEqual(['/d is not a directory']);
    expect(ip.trustProblems('/x', dir(), 'file')).toEqual(['/x is not a regular file']);
    expect(ip.trustProblems('/x', file(0o104755), 'file')).toEqual([]);
    expect(ip.trustProblems('/x', null, 'file')).toEqual(['/x cannot be read']);
  });
});

describe('the package the build just made', () => {
  const report = (over: Record<string, unknown> = {}) => ({
    ok: true, platform: 'linux-x86_64', startedAt: '2026-12-16T12:24:32.982Z', assets: { buildId: 'c'.repeat(40) },
    afterPack: { naming: { declared: '0.1.0rc15', rendered: ['Rotaris-0.1.0rc15-linux-x86_64.AppImage', 'Rotaris-0.1.0rc15-linux-x86_64.deb'] } }, ...over,
  });
  const NAME = 'Rotaris-0.1.0rc15-linux-x86_64.deb';
  const after = Date.parse('2026-12-16T12:27:50.000Z');
  const fresh = (over: Partial<Parameters<typeof ip.freshDeb>[0]> = {}) =>
    ip.freshDeb({ dir: '/r', files: [NAME, 'Rotaris-0.1.0rc15-linux-x86_64.AppImage', 'load-proof.json'], loadProof: report(), mtimeMs: () => after, head: 'c'.repeat(40), ...over });
  it('is the one package named for the declared version, rendered by the build, written after it started, from the commit under test', () => {
    // The release directory is the build host's, joined natively: backslashes on the Windows gate.
    expect(fresh()).toEqual({ ok: true, problems: [], path: join('/r', NAME), name: NAME });
    expect(fresh({ head: null }).ok).toBe(true);
  });
  it('refuses each other package', () => {
    const cases: [string, Partial<Parameters<typeof ip.freshDeb>[0]>, RegExp][] = [
      ['none', { files: ['load-proof.json'] }, /exactly one .* found 0/],
      ['two', { files: [NAME, 'Rotaris-0.1.0rc14-linux-x86_64.deb'] }, /found 2/],
      ['no report', { loadProof: null }, /load-proof\.json, the build's own report, cannot be read/],
      ['a failed build', { loadProof: report({ ok: false }) }, /does not say it passed/],
      ['another platform', { loadProof: report({ platform: 'windows-x64' }) }, /"windows-x64", not linux-x86_64/],
      ['another version', { loadProof: report({ afterPack: { naming: { declared: '0.1.0rc14', rendered: [NAME] } } }) }, /not the name of the declared version 0\.1\.0rc14/],
      ['not rendered', { loadProof: report({ afterPack: { naming: { declared: '0.1.0rc15', rendered: [] } } }) }, /not among the names the build rendered/],
      ['older than the build', { mtimeMs: () => Date.parse('2026-12-15T10:17:00.000Z') }, /before this build started.*not this build's/],
      ['unreadable', { mtimeMs: () => null }, /cannot be read/],
      ['no start time', { loadProof: report({ startedAt: undefined }) }, /no start time/],
      ['another commit', { head: 'd'.repeat(40) }, /not the commit under test d{40}/],
      ['a changed tree', { loadProof: report({ assets: { buildId: `${'c'.repeat(40)}-dirty` } }) }, /-dirty", not the commit under test/],
    ];
    for (const [name, over, problem] of cases) {
      const r = fresh(over);
      expect(r.ok, name).toBe(false);
      expect(r.problems.join('; '), name).toMatch(problem);
    }
  });
});

describe('the CI step: identify <release-dir>', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const git = (cwd: string, ...args: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args], { cwd, encoding: 'utf8' });
  function repo() {
    const root = mkdtempSync(join(tmpdir(), 'rotaris-identify-'));
    dirs.push(root);
    git(root, 'init', '-q');
    git(root, 'commit', '-q', '--allow-empty', '-m', 'x');
    const head = git(root, 'rev-parse', 'HEAD').stdout.trim();
    const release = join(root, 'release');
    mkdirSync(release);
    writeFileSync(join(release, 'load-proof.json'), JSON.stringify({ ok: true, platform: 'linux-x86_64', startedAt: new Date(Date.now() - 60_000).toISOString(), assets: { buildId: head }, afterPack: { naming: { declared: '0.1.0rc15', rendered: ['Rotaris-0.1.0rc15-linux-x86_64.deb'] } } }));
    writeFileSync(join(release, 'Rotaris-0.1.0rc15-linux-x86_64.deb'), 'not really a package');
    return { root, release };
  }
  const identify = (cwd: string, release: string, output: string) =>
    spawnSync(process.execPath, [join(HERE, 'installed-package.mjs'), 'identify', release], { cwd, encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: join(cwd, 'summary.md') } });
  it('names the fresh package and its sha256 on stdout, in GITHUB_OUTPUT and on the run\'s page', () => {
    const { root, release } = repo();
    const r = identify(root, release, join(root, 'out.txt'));
    const sha = createHash('sha256').update('not really a package').digest('hex');
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe(`deb=${join(release, 'Rotaris-0.1.0rc15-linux-x86_64.deb')}\nsha256=${sha}\n`);
    expect(readFileSync(join(root, 'out.txt'), 'utf8')).toBe(r.stdout);
    expect(ip.sha256File(join(release, 'Rotaris-0.1.0rc15-linux-x86_64.deb'))).toBe(sha);
    expect(readFileSync(join(root, 'summary.md'), 'utf8')).toMatch(/The Debian package under test[\s\S]*Rotaris-0\.1\.0rc15-linux-x86_64\.deb/);
  });
  it('refuses a package older than the build, and writes no output', () => {
    const { root, release } = repo();
    const old = new Date(Date.now() - 3_600_000);
    utimesSync(join(release, 'Rotaris-0.1.0rc15-linux-x86_64.deb'), old, old);
    const r = identify(root, release, join(root, 'out.txt'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/refused — .*before this build started/);
    expect(() => readFileSync(join(root, 'out.txt'), 'utf8')).toThrow();
  });
});
