// @ts-check
/**
 * The installed Debian package, read for linux-acceptance-proof (PD-STARTUP-013 revision 2, RQ-20261216-K5ETNZ;
 * ADR-0066's note of 2026-12-16): on Ubuntu 24.04 x86_64 the supported route is the package the build produced,
 * installed by the package manager and started from the entry it installs by an ordinary user. Nothing here installs,
 * removes or changes anything: it reads the package file, the package manager's database, the installed files' metadata
 * and the kernel's policy switches. The install is CI's step, on a hosted machine discarded after the job, never a
 * developer's host (`.github/workflows/ci.yml`, `package (linux-x86_64, development)`).
 *
 * Two readings, each of them a list of problems where an empty list is the only pass and a read that failed is a problem:
 *
 *   freshDeb                the package `pnpm package` just built: exactly one `Rotaris-*-linux-x86_64.deb` beside the
 *                           build's own report (`load-proof.json`), named for the version that build declared and among
 *                           the names it rendered, written after that build started, and — where the commit under test is
 *                           named — built from it (`assets.buildId`, which carries `-dirty` for a changed tree).
 *   installedPackageEvidence  that file, by its digest, is what the package manager installed: its control fields and
 *                           the installed record agree, the database's `md5sums` is the package's own and `dpkg --verify`
 *                           finds every installed file matching it; the one desktop entry it installs is REQ-STARTUP-024's
 *                           and its Exec is exactly `/opt/Rotaris/rotaris %U`; that executable is a regular file, root-owned,
 *                           writable by no group or other and not set-uid or set-gid, and so is every directory above it —
 *                           the AppArmor profile the package's `postinst` installs grants user namespaces by that path, so
 *                           a path the user could replace would hand the grant to anything; and the reader is not root.
 *                           What the installation did for the sandbox — `chrome-sandbox`'s mode, the profile, the kernel's
 *                           `apparmor_restrict_unprivileged_userns` — is reported beside it and decides nothing.
 *
 * `node apps/desktop/scripts/lib/installed-package.mjs identify <release-dir>` is CI's step: `freshDeb` against `git
 * rev-parse HEAD`, then the file's sha256, printed and written to GITHUB_OUTPUT (`deb`, `sha256`) and the run's page.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, lstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { EXECUTABLE, disablingSwitches } from './appimage-launcher.mjs';

/** The package's file name, as REQ-STARTUP-031's authority renders it (PD-STARTUP-013). */
export const DEB_FILE = /^Rotaris-.+-linux-x86_64\.deb$/;
/** Where the package installs (PD-STARTUP-013), and the entry's one accepted Exec. */
export const INSTALL_ROOT = '/opt/Rotaris';
export const ENTRY_EXEC = `${INSTALL_ROOT}/${EXECUTABLE} %U`;
/** REQ-STARTUP-024's desktop entry, as the installed file must carry it. */
const ENTRY_KEYS = Object.freeze({ Type: 'Application', Name: 'Rotaris', Terminal: 'false', Categories: 'Development;IDE;' });

/** A file's sha256, read in chunks. @param {string} file */
export function sha256File(file) {
  const hash = createHash('sha256');
  const fd = openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(1 << 20);
    for (let n = readSync(fd, buffer); n > 0; n = readSync(fd, buffer)) hash.update(buffer.subarray(0, n));
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex');
}

/** `dpkg-deb -f`'s output: `Name: value` lines, a continuation starting with a space. @param {string} text */
export function parseControl(text) {
  /** @type {Record<string, string>} */
  const fields = {};
  let last = '';
  for (const line of text.split('\n')) {
    if (/^\s/.test(line) && last !== '') { fields[last] = `${fields[last]}\n${line.trim()}`; continue; }
    const at = line.indexOf(':');
    if (at <= 0) continue;
    last = line.slice(0, at);
    fields[last] = line.slice(at + 1).trim();
  }
  return fields;
}

/** The `[Desktop Entry]` group's keys; a key repeated in it is listed in `repeated`. @param {string} text */
export function parseDesktopEntry(text) {
  /** @type {Record<string, string>} */
  const keys = {};
  /** @type {string[]} */
  const repeated = [];
  let inGroup = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('[')) { inGroup = line === '[Desktop Entry]'; continue; }
    if (!inGroup || line === '' || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    if (at <= 0) continue;
    const key = line.slice(0, at).trim();
    if (key in keys) repeated.push(key);
    keys[key] = line.slice(at + 1).trim();
  }
  return { keys, repeated };
}

/**
 * The installed desktop entry's problems against REQ-STARTUP-024 and the one Exec accepted: the installed executable,
 * then `%U` and nothing else — no switch, sandbox-disabling or otherwise.
 * @param {string} text
 */
export function entryProblems(text) {
  const { keys, repeated } = parseDesktopEntry(text);
  /** @type {string[]} */
  const problems = repeated.map((k) => `the desktop entry repeats ${k}`);
  const exec = keys['Exec'];
  if (exec !== ENTRY_EXEC) problems.push(`the desktop entry's Exec is ${exec === undefined ? 'missing' : JSON.stringify(exec)}, not ${JSON.stringify(ENTRY_EXEC)}`);
  if (exec !== undefined) {
    const found = disablingSwitches(exec.split(/\s+/));
    if (found.length > 0) problems.push(`the desktop entry's Exec carries ${found.join(' ')}`);
  }
  for (const [key, value] of Object.entries(ENTRY_KEYS)) {
    if (keys[key] !== value) problems.push(`the desktop entry's ${key} is ${JSON.stringify(keys[key] ?? null)}, not ${JSON.stringify(value)} (REQ-STARTUP-024)`);
  }
  return problems;
}

/**
 * @typedef {{ uid: number, mode: number, file: boolean, directory: boolean, symlink: boolean }} Meta
 * @param {string} path
 * @param {Meta | null} meta
 * @param {'file' | 'executable' | 'directory'} kind
 */
export function trustProblems(path, meta, kind) {
  if (meta === null) return [`${path} cannot be read`];
  /** @type {string[]} */
  const problems = [];
  if (meta.symlink) problems.push(`${path} is a symbolic link`);
  else if (kind === 'directory' ? !meta.directory : !meta.file) problems.push(`${path} is not a ${kind === 'directory' ? 'directory' : 'regular file'}`);
  if (meta.uid !== 0) problems.push(`${path} is owned by uid ${meta.uid}, not root`);
  if ((meta.mode & 0o022) !== 0) problems.push(`${path} is writable by its group or by others (mode ${(meta.mode & 0o7777).toString(8)})`);
  if (kind === 'executable' && (meta.mode & 0o6000) !== 0) problems.push(`${path} is set-uid or set-gid (mode ${(meta.mode & 0o7777).toString(8)})`);
  return problems;
}

/**
 * Every directory above `path`, nearest first, `/` last. The installed paths are the Linux host's, so they are read as
 * POSIX paths on every host, the tests' Windows gate among them.
 * @param {string} path
 */
export function directoriesAbove(path) {
  const out = [];
  for (let dir = posix.dirname(path); ; dir = posix.dirname(dir)) {
    out.push(dir);
    if (dir === posix.dirname(dir)) return out;
  }
}

/**
 * @typedef {{ ok: boolean, problems: string[], path: string | null, name: string | null }} Fresh
 * @param {{ dir: string, files: readonly string[], loadProof: any, mtimeMs: (path: string) => number | null, head?: string | null }} input
 * @returns {Fresh}
 */
export function freshDeb({ dir, files, loadProof, mtimeMs, head = null }) {
  /** @type {string[]} */
  const problems = [];
  const debs = files.filter((f) => DEB_FILE.test(f));
  if (debs.length !== 1) problems.push(`expected exactly one Rotaris-*-linux-x86_64.deb in ${dir}, found ${debs.length}${debs.length > 0 ? ` (${debs.join(', ')})` : ''}`);
  if (loadProof === null || typeof loadProof !== 'object') {
    problems.push(`${join(dir, 'load-proof.json')}, the build's own report, cannot be read`);
    return { ok: false, problems, path: null, name: debs.length === 1 ? (debs[0] ?? null) : null };
  }
  if (loadProof.ok !== true) problems.push('the build\'s report does not say it passed (ok is not true)');
  if (loadProof.platform !== 'linux-x86_64') problems.push(`the build's report is for ${JSON.stringify(loadProof.platform ?? null)}, not linux-x86_64`);
  const declared = loadProof.afterPack?.naming?.declared;
  const rendered = Array.isArray(loadProof.afterPack?.naming?.rendered) ? loadProof.afterPack.naming.rendered : [];
  const name = debs.length === 1 ? /** @type {string} */ (debs[0]) : null;
  if (typeof declared !== 'string') problems.push('the build\'s report names no declared version');
  else if (name !== null && name !== `Rotaris-${declared}-linux-x86_64.deb`) problems.push(`${name} is not the name of the declared version ${declared}`);
  if (name !== null && !rendered.includes(name)) problems.push(`${name} is not among the names the build rendered (${rendered.join(', ') || 'none'})`);
  const started = Date.parse(String(loadProof.startedAt ?? ''));
  if (!Number.isFinite(started)) problems.push('the build\'s report has no start time');
  else if (name !== null) {
    const at = mtimeMs(join(dir, name));
    if (at === null) problems.push(`${name} cannot be read`);
    else if (at < started) problems.push(`${name} was written ${new Date(at).toISOString()}, before this build started (${loadProof.startedAt}): it is not this build's`);
  }
  if (head !== null && loadProof.assets?.buildId !== head) problems.push(`the build's id is ${JSON.stringify(loadProof.assets?.buildId ?? null)}, not the commit under test ${head}`);
  return { ok: problems.length === 0, problems, path: name === null ? null : join(dir, name), name };
}

/**
 * @typedef {{ status: number | null, stdout: string, stderr: string, error?: string | null }} Ran
 * @typedef {{ run: (command: string, args: string[]) => Ran, readText: (path: string) => string | null, meta: (path: string) => Meta | null }} Io
 */

/**
 * How much a read command may print before it is ended: the package's `md5sums` and `dpkg-query -L`'s list run past
 * `spawnSync`'s default of 1 MiB (the failure mode seen in CI run 49816803884),
 * and 64 MiB bounds them with room to spare. A command that passes it ends with ENOBUFS, and its output is not read.
 */
export const OUTPUT_LIMIT = 64 * 1024 * 1024;

/**
 * One read command on this host, its output bounded by `limit`. A command that could not run or was ended (ENOBUFS among
 * them) answers `error`, whatever it printed before: a partial list is never an answer.
 * @param {string} command @param {string[]} args @param {number} [limit]
 * @returns {Ran}
 */
export function hostRun(command, args, limit = OUTPUT_LIMIT) {
  const r = spawnSync(command, args, { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, maxBuffer: limit });
  const code = /** @type {NodeJS.ErrnoException | undefined} */ (r.error)?.code;
  const error = r.error ? `${r.error.message}${code === 'ENOBUFS' ? ` (its output passed the ${limit}-byte bound)` : ''}` : null;
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error };
}

/** What a real host answers. @type {Io} */
export const hostIo = {
  run: (command, args) => hostRun(command, args),
  readText: (path) => { try { return readFileSync(path, 'utf8'); } catch { return null; } },
  meta: (path) => {
    try {
      const s = lstatSync(path);
      return { uid: s.uid, mode: s.mode, file: s.isFile(), directory: s.isDirectory(), symlink: s.isSymbolicLink() };
    } catch { return null; }
  },
};

/**
 * That `deb`, whose digest is `sha256`, is what the package manager installed, and that its entry is one an ordinary user
 * may start and nobody but root may replace (the header). `expectedSha256` is the digest the job read before installing.
 * @param {{ deb: string, sha256: string, expectedSha256?: string | null, uid: number, io?: Io }} input
 */
export function installedPackageEvidence({ deb, sha256, expectedSha256 = null, uid, io = hostIo }) {
  /** @type {string[]} */
  const problems = [];
  /** A command that did not run to a clean exit: whatever it printed, whole or partial, is not read as an answer. */
  const failed = (/** @type {Ran} */ r) => r.status !== 0 || (r.error ?? null) !== null;
  const say = (/** @type {Ran} */ r) => ((r.error ?? null) !== null
    ? `${r.error}; the ${r.stdout.length} characters it printed are not read as an answer`
    : `${r.stdout}${r.stderr}`.trim().split('\n').slice(0, 4).join(' | '));
  if (uid === 0) problems.push('the proof runs as root: the installed entry is measured as an ordinary user, never with privileges');
  if (expectedSha256 !== null && expectedSha256 !== sha256) problems.push(`${deb} has sha256 ${sha256}, not the ${expectedSha256} read before it was installed`);

  const control = io.run('dpkg-deb', ['-f', deb, 'Package', 'Version', 'Architecture']);
  const fields = failed(control) ? {} : parseControl(control.stdout);
  if (failed(control)) problems.push(`dpkg-deb cannot read ${deb}'s control fields: ${say(control)}`);
  const pkg = fields['Package'] ?? null;
  const version = fields['Version'] ?? null;
  const architecture = fields['Architecture'] ?? null;
  if (!failed(control) && (pkg === null || version === null)) problems.push(`${deb} names no Package or Version`);
  if (!failed(control) && architecture !== 'amd64') problems.push(`${deb}'s Architecture is ${JSON.stringify(architecture)}, not amd64 (PD-STARTUP-013)`);
  const base = { package: pkg, version, architecture, sha256 };
  if (pkg === null) return { held: false, problems, ...base, installed: null, desktopEntry: null, executable: null, sandboxSetup: null };

  const query = io.run('dpkg-query', ['-W', '-f', '${db:Status-Abbrev}\t${Version}\t${Architecture}', pkg]);
  const [state = '', installedVersion = '', installedArch = ''] = query.stdout.split('\t').map((s) => s.trim());
  const installed = { state, version: installedVersion, architecture: installedArch };
  if (failed(query)) problems.push(`the package manager has no record of ${pkg}: ${say(query)} — install the package in an isolated machine first; this proof never installs`);
  else {
    if (state !== 'ii') problems.push(`${pkg} is "${state}" in the package manager, not installed (ii)`);
    if (installedVersion !== version || installedArch !== architecture) problems.push(`the installed ${pkg} is ${installedVersion} ${installedArch}, not ${deb}'s ${version} ${architecture}`);
  }

  // The database's md5sums is the package's own, and every installed file still matches it.
  const own = io.run('dpkg-deb', ['-I', deb, 'md5sums']);
  const where = io.run('dpkg-query', ['--control-path', pkg, 'md5sums']);
  const recorded = failed(where) ? null : io.readText(where.stdout.trim());
  const lines = (/** @type {string} */ t) => t.split('\n').map((l) => l.trim()).filter((l) => l !== '');
  if (failed(own)) problems.push(`the md5sums of ${deb} cannot be read whole: ${say(own)}`);
  else if (lines(own.stdout).length === 0) problems.push(`${deb} carries no md5sums to compare the installed files with`);
  else if (recorded === null) problems.push(`the package manager's md5sums for ${pkg} cannot be read: ${say(where)}`);
  else if (lines(recorded).join('\n') !== lines(own.stdout).join('\n')) problems.push(`the installed ${pkg}'s md5sums is not ${deb}'s: another build of the package is installed`);
  const verify = io.run('dpkg', ['--verify', pkg]);
  if (failed(verify) || say(verify) !== '') problems.push(`dpkg --verify ${pkg} finds installed files that differ from the package: ${say(verify) || `exit ${verify.status}`}`);

  // The one desktop entry the package installs, its Exec, and the executable and directories it trusts.
  const listed = io.run('dpkg-query', ['-L', pkg]);
  const files = failed(listed) ? [] : lines(listed.stdout);
  if (failed(listed)) problems.push(`the package manager cannot list ${pkg}'s files whole: ${say(listed)}`);
  const entries = files.filter((f) => /^\/usr\/share\/applications\/[^/]+\.desktop$/.test(f));
  /** @type {string | null} */
  let desktopEntry = null;
  // Without the whole list there is no count of its entries: the failure above is the problem.
  if (!failed(listed) && entries.length !== 1) problems.push(`${pkg} installs ${entries.length} desktop entries, not one`);
  else if (!failed(listed)) {
    desktopEntry = /** @type {string} */ (entries[0]);
    const text = io.readText(desktopEntry);
    if (text === null) problems.push(`${desktopEntry} cannot be read`);
    else problems.push(...entryProblems(text));
    problems.push(...trustProblems(desktopEntry, io.meta(desktopEntry), 'file'));
  }
  const executable = `${INSTALL_ROOT}/${EXECUTABLE}`;
  if (!failed(listed) && !files.includes(executable)) problems.push(`${pkg} does not install ${executable}`);
  problems.push(...trustProblems(executable, io.meta(executable), 'executable'));
  for (const dir of directoriesAbove(executable)) problems.push(...trustProblems(dir, io.meta(dir), 'directory'));

  // Reported, deciding nothing: what the installation did for the sandbox, and the kernel's policy as found.
  const helper = io.meta(`${INSTALL_ROOT}/chrome-sandbox`);
  const restrict = io.readText('/proc/sys/kernel/apparmor_restrict_unprivileged_userns');
  const sandboxSetup = {
    chromeSandbox: helper === null ? null : { uid: helper.uid, mode: (helper.mode & 0o7777).toString(8), setuid: (helper.mode & 0o4000) !== 0 },
    apparmorProfile: io.readText(`/etc/apparmor.d/${EXECUTABLE}`) !== null,
    restrictUnprivilegedUserns: restrict === null ? null : restrict.trim(),
  };
  return { held: problems.length === 0, problems, ...base, installed, desktopEntry, executable, sandboxSetup };
}

/** `node …/installed-package.mjs identify <release-dir>`: CI's step (the header). */
function identify(/** @type {string} */ dir) {
  const files = existsSync(dir) ? readdirSync(dir) : [];
  const read = hostIo.readText(join(dir, 'load-proof.json'));
  let loadProof = null;
  try { loadProof = read === null ? null : JSON.parse(read); } catch { loadProof = null; }
  const head = hostIo.run('git', ['rev-parse', 'HEAD']);
  const fresh = freshDeb({
    dir,
    files,
    loadProof,
    mtimeMs: (path) => { try { return statSync(path).mtimeMs; } catch { return null; } },
    head: head.status === 0 ? head.stdout.trim() : null,
  });
  if (head.status !== 0) fresh.problems.push(`the commit under test cannot be named: ${head.stderr.trim()}`);
  if (fresh.problems.length > 0 || fresh.path === null) {
    process.stderr.write(`installed-package identify: refused — ${fresh.problems.join('; ')}\n`);
    return 1;
  }
  const sha256 = sha256File(fresh.path);
  const bytes = statSync(fresh.path).size;
  process.stdout.write(`deb=${fresh.path}\nsha256=${sha256}\n`);
  if (process.env['GITHUB_OUTPUT']) appendFileSync(process.env['GITHUB_OUTPUT'], `deb=${fresh.path}\nsha256=${sha256}\n`);
  if (process.env['GITHUB_STEP_SUMMARY']) {
    appendFileSync(process.env['GITHUB_STEP_SUMMARY'], [
      '### The Debian package under test', '', '| file | bytes | sha256 | built from |', '|---|---|---|---|',
      `| \`${fresh.name}\` | ${bytes} | \`${sha256}\` | \`${head.stdout.trim()}\` |`, '',
      'This exact file is installed by the next step, on this runner alone, and measured by linux-acceptance-proof (PD-STARTUP-013 revision 2).', '',
    ].join('\n'));
  }
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, dir] = process.argv.slice(2);
  if (command !== 'identify' || dir === undefined) {
    process.stderr.write('usage: node apps/desktop/scripts/lib/installed-package.mjs identify <release-dir>\n');
    process.exit(2);
  }
  process.exit(identify(resolve(dir)));
}
