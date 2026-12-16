// @ts-check
/**
 * `pnpm linux-acceptance-proof [--deb=<path>] [--deb-sha256=<hex>] [--appimage=<path>] [--out=<report.json>]` —
 * ADR-0066's acceptance criteria for the Linux artifact, measured on the host this runs on (R-104).
 *
 * Since 2026-12-16 (PD-STARTUP-013 revision 2, RQ-20261216-K5ETNZ) the subject on Ubuntu 24.04 x86_64 is the INSTALLED
 * DEBIAN PACKAGE, and that is what this measures unless `--appimage` is named. The AppImage is deferred on that target:
 * CI's run 49795783363 found that, with a launcher that never disables Chromium's sandbox, it starts on no launch there.
 * `--appimage=<path>` measures an AppImage as before, for a target where it is not deferred; on Ubuntu 24.04 x86_64 it
 * is refused before the image is read or anything is started.
 *
 * The installed package (`lib/installed-package.mjs`), read before any scratch profile and any launch:
 *   the package `pnpm package` just built beside its own report (`--deb`, or the one `.deb` under apps/desktop/release),
 *   its sha256 (equal to `--deb-sha256` where named: the digest CI read before installing it), the package manager's
 *   record of exactly that package with every installed file matching its md5sums, its desktop entry's Exec exactly
 *   `/opt/Rotaris/rotaris %U`, and that executable and every directory above it root-owned and unwritable by anyone else,
 *   the executable neither set-uid nor set-gid. An AppImage the same build left beside it is still read as data
 *   (`lib/appimage-launcher.mjs`) and must carry the approved launcher, though it is never launched in this mode. This
 *   proof never installs anything: the package is installed by the package manager in an isolated machine (CI's
 *   dispatched `package (linux-x86_64, development)` job) before it runs. It refuses to run as root.
 *
 * Then, for either subject (`lib/linux-acceptance.mjs`): five independent launches, each on a scratch profile of its own
 * under `.proof/linux-acceptance-proof/`, through `spawnBounded`, passing no sandbox switch — so on a host with no usable
 * sandbox Chromium refuses to start and the criteria read as failed; nothing retries without the sandbox:
 *
 *   AC-1  installed package: the installation above held, on Ubuntu 24.04 x86_64, and every launch reached first paint.
 *         AppImage: launched unextracted, beside a reading of whether this host has or ever had `libfuse.so.2`
 *         (`ldconfig -p`, `dpkg-query`); only a host that never had it discharges AC-1.
 *   AC-2  first paint inside REQ-STARTUP-155's 5 s: spawn to the application's own "main window 1 shown", over the five
 *         launches with the load average at each spawn. The STRICT reading (every launch inside the bound) is reported;
 *         the exit status follows the MEDIAN, as spike 17 read the Windows artifacts; a launch with no first paint
 *         leaves no median.
 *   AC-4  on the first launch, a second on the same profile exits 0 without claiming an instance, and the first logs the
 *         hand-over (REQ-STARTUP-164).
 *   renderer-sandbox  (RQ-20261215-F05A3Q) on EVERY launch, `/proc` read for its own process tree while it is up
 *         (`lib/renderer-sandbox.mjs`): one browser, at least one renderer, every renderer with a seccomp filter beyond
 *         the browser's, no_new_privs and a PID namespace below the browser's, no sandbox-disabling switch anywhere, no
 *         process running as root and the browser holding no effective capability. A reading that is missing fails it.
 *         Evidence rather than a guarantee: the report carries what it does not show (`limits`).
 *
 * AC-3, the load proof and D10's two counterfactuals, is `pnpm package`'s own and is not measured here. Each first launch
 * is ended at its bound by design. The measured file's digest is read again after the last launch: bytes that changed
 * in between are not what was checked, and fail the run. Exit 0 when every criterion held, 1 otherwise; the report is
 * written either way, a refusal before any launch included. Nothing here is product code.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyAppImageLauncher } from './lib/appimage-launcher.mjs';
import { freshDeb, installedPackageEvidence, sha256File } from './lib/installed-package.mjs';
import { FIRST_INSTANCE_MS, LAUNCHES, SOLO_LAUNCH_MS, criteriaOf, launch, painted, ubuntu2404x64 } from './lib/linux-acceptance.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, '..');
const release = join(app, 'release');
const arg = (/** @type {string} */ name) => process.argv.slice(2).find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

if (process.platform !== 'linux') {
  process.stderr.write('linux-acceptance-proof measures a Linux artifact on a Linux host; this host is not one\n');
  process.exit(1);
}

const scratch = join(app, '..', '..', '.proof', 'linux-acceptance-proof');
const out = resolve(arg('out') ?? join(scratch, 'report.json'));
const uid = /** @type {number} */ (process.getuid?.());
const read = (/** @type {string} */ command, /** @type {string[]} */ args) => {
  const r = spawnSync(command, args, { encoding: 'utf8' });
  return { status: r.status, text: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() };
};
const osRelease = Object.fromEntries(readFileSync('/etc/os-release', 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => { const at = l.indexOf('='); return [l.slice(0, at), l.slice(at + 1).replace(/^"|"$/g, '')]; }));
const host = { os: `${osRelease['PRETTY_NAME'] ?? 'unknown'}`, id: osRelease['ID'] ?? null, versionId: osRelease['VERSION_ID'] ?? null, arch: process.arch, display: process.env['DISPLAY'] ?? null, kernel: read('uname', ['-r']).text, uid };
const report = (/** @type {Record<string, unknown>} */ body) => {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify({ at: new Date().toISOString(), host, ...body }, null, 2)}\n`);
};
/** @type {(body: Record<string, unknown>, why: string) => never} */
const refuse = (body, why) => {
  report({ ...body, refused: why });
  process.stderr.write(`${why}. Nothing was started; report at ${out}\n`);
  process.exit(1);
};

// ── What is measured, read as data before the scratch profile and before any launch ──────────────────────────────────
const appImageArg = arg('appimage');
/** @type {{ subject: string, file: string, sha256: string, command: string, env: NodeJS.ProcessEnv, ac1: (launches: import('./lib/linux-acceptance.mjs').Launch[]) => Record<string, unknown> & { held: boolean }, facts: Record<string, unknown> }} */
let measured;
if (appImageArg === undefined) {
  // The installed Debian package (PD-STARTUP-013 revision 2).
  const debArg = arg('deb');
  const dir = debArg === undefined ? release : dirname(resolve(debArg));
  const files = existsSync(dir) ? readdirSync(dir) : [];
  let loadProof = null;
  try { loadProof = JSON.parse(readFileSync(join(dir, 'load-proof.json'), 'utf8')); } catch { loadProof = null; }
  const head = read('git', ['-C', app, 'rev-parse', 'HEAD']);
  const fresh = freshDeb({ dir, files, loadProof, mtimeMs: (path) => { try { return statSync(path).mtimeMs; } catch { return null; } }, head: head.status === 0 ? head.text : null });
  if (head.status !== 0) fresh.problems.push(`the commit under test cannot be named: ${head.text}`);
  if (debArg !== undefined && fresh.path !== null && resolve(debArg) !== fresh.path) fresh.problems.push(`--deb names ${resolve(debArg)}, not the package this build made (${fresh.path})`);
  if (fresh.path === null || fresh.problems.length > 0) refuse({ subject: 'installed Debian package', fresh }, `no package to measure: ${fresh.problems.join('; ')}`);
  const deb = /** @type {string} */ (fresh.path);
  const sha256 = sha256File(deb);
  const installed = installedPackageEvidence({ deb, sha256, expectedSha256: arg('deb-sha256') ?? null, uid });
  // The AppImage the same build made is deferred on this target and never launched here, but its launcher is still read.
  const images = files.filter((f) => /^Rotaris-.*-linux-x86_64\.AppImage$/.test(f));
  const image = images.length === 1 ? verifyAppImageLauncher(join(dir, /** @type {string} */ (images[0]))) : null;
  const appImage = image === null
    ? { found: images.length, deferred: true }
    : { file: images[0], ok: image.ok, problems: image.problems, sha256: image.sha256, deferred: true, note: 'read as data only: deferred on Ubuntu 24.04, never accepted, offered or published there (PD-STARTUP-013 revision 2)' };
  /** @type {string[]} */
  const problems = [...installed.problems];
  if (images.length > 1) problems.push(`${images.length} AppImages beside the package, not one`);
  if (image !== null && !image.ok) problems.push(`the AppImage beside the package does not carry the approved launcher: ${image.problems.join('; ')}`);
  const facts = { deb, bytes: statSync(deb).size, sha256, expectedSha256: arg('deb-sha256') ?? null, installed, appImage };
  if (problems.length > 0) refuse({ subject: 'installed Debian package', ...facts }, `${deb} (sha256 ${sha256}) is not measured: ${problems.join('; ')}`);
  const onTarget = ubuntu2404x64(host);
  measured = {
    subject: 'installed Debian package',
    file: deb,
    sha256,
    command: /** @type {string} */ (installed.executable),
    // A packaged build with no APPIMAGE is the Debian package (PD-STARTUP-013): nothing inherited may say otherwise.
    env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ROTARIS_') && !['APPIMAGE', 'APPDIR', 'ARGV0'].includes(k))),
    ac1: (launches) => ({
      held: installed.held && onTarget && painted(launches) === LAUNCHES,
      target: onTarget ? 'Ubuntu 24.04 x86_64, REQ-STARTUP-024\'s baseline release (a hosted runner is not an unmodified installation)' : `${host.os} ${host.arch} is not Ubuntu 24.04 x86_64: the launches do not discharge AC-1`,
      installedAndVerified: installed.held,
      startedFrom: installed.desktopEntry,
      launchesPainted: painted(launches),
    }),
    facts,
  };
} else {
  // An AppImage, on a target where it is not deferred (ADR-0066's AC-1 as first written).
  const appImage = resolve(appImageArg);
  // PD-STARTUP-013 revision 2: deferred on Ubuntu 24.04 x86_64, so never measured, and never reported as passing, there.
  if (ubuntu2404x64(host)) refuse({ subject: 'AppImage', appImage, deferred: true }, `the AppImage is deferred on Ubuntu 24.04 x86_64 (PD-STARTUP-013 revision 2) and is not measured there; the installed Debian package is (omit --appimage)`);
  if (!existsSync(appImage)) refuse({ subject: 'AppImage', appImage }, `no AppImage at ${appImage}`);
  const launcher = verifyAppImageLauncher(appImage);
  if (!launcher.ok) refuse({ subject: 'AppImage', appImage, launcher }, `${appImage} (sha256 ${launcher.sha256 ?? 'unread'}) is not measured, its launcher is not the approved one: ${launcher.problems.join('; ')}`);
  const ldconfig = read('ldconfig', ['-p']);
  const loaderHasFuse2 = /libfuse\.so\.2\b/.test(ldconfig.text);
  // `dpkg-query` prints `<status-abbreviation> <package>`: `ii` installed, `rc` removed with its configuration kept — a
  // host that had it. A package dpkg has never seen is not listed at all.
  const dpkg = read('dpkg-query', ['-W', '-f', '${db:Status-Abbrev} ${Package}\\n', 'libfuse2', 'libfuse2t64']);
  const dpkgKnown = dpkg.text.split('\n').map((l) => l.trim()).filter((l) => /^(ii|rc|hi|pi|un)\s/.test(l) && !/^un\s/.test(l));
  const neverHadFuse2 = !loaderHasFuse2 && dpkgKnown.length === 0;
  measured = {
    subject: 'AppImage',
    file: appImage,
    sha256: /** @type {string} */ (launcher.sha256),
    command: appImage,
    // A desktop's AppImage integrator holds a launch behind a dialog (measured 2026-11-17: 14 s behind one, 0.7 s without).
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ROTARIS_'))), APPIMAGELAUNCHER_DISABLE: '1' },
    ac1: (launches) => ({
      held: launches[0] !== undefined && launches[0].firstPaintMs !== null,
      discharges: neverHadFuse2,
      reading: neverHadFuse2
        ? 'this host never had libfuse.so.2: the loader does not list it and dpkg has never seen libfuse2 or libfuse2t64'
        : `this host has or had libfuse.so.2 (loader lists it: ${loaderHasFuse2}; dpkg: ${dpkgKnown.join(', ') || 'none'}), so the launch does not discharge AC-1`,
      launchedUnextracted: launches[0] !== undefined && launches[0].firstPaintMs !== null,
    }),
    facts: { appImage, bytes: statSync(appImage).size, launcher: { sha256: launcher.sha256, appRun: launcher.appRunSha256, desktopEntry: launcher.desktopSha256, compressor: launcher.compressor }, fuse2: { loaderLists: loaderHasFuse2, dpkgKnows: dpkgKnown, neverHad: neverHadFuse2 } },
  };
}

// ── Five independent launches, each on its own scratch profile ──────────────────────────────────────────────────────
rmSync(scratch, { recursive: true, force: true });
/** @type {import('./lib/linux-acceptance.mjs').Launch[]} */
const launches = [];
for (let n = 1; n <= LAUNCHES; n += 1) {
  const profile = join(scratch, `launch-${n}`);
  for (const d of ['config', 'data', 'cache', 'workspace']) mkdirSync(join(profile, d), { recursive: true });
  const env = { ...measured.env, XDG_CONFIG_HOME: join(profile, 'config'), XDG_DATA_HOME: join(profile, 'data'), XDG_CACHE_HOME: join(profile, 'cache') };
  launches.push(await launch({ command: measured.command, args: ['--enable-logging=stderr', join(profile, 'workspace')], env, timeoutMs: n === 1 ? FIRST_INSTANCE_MS : SOLO_LAUNCH_MS, uid, handOver: n === 1 }));
}

const unchanged = sha256File(measured.file) === measured.sha256;
const criteria = { 'AC-1': measured.ac1(launches), ...criteriaOf(launches) };
const [first] = launches;
report({
  subject: measured.subject,
  ...measured.facts,
  unchangedAfterLaunches: unchanged,
  criteria,
  firstInstance: { endedAtItsBound: first?.endedAtItsBound ?? null, status: first?.status ?? null, signal: first?.signal ?? null },
  logs: { firstTail: (first?.log ?? '').split('\n').slice(0, 12), second: (first?.second?.log ?? '').split('\n').slice(0, 8) },
});

for (const [id, c] of Object.entries(criteria)) process.stdout.write(`${c.held ? 'PASS' : 'FAIL'}  ${id}  ${JSON.stringify(c)}\n`);
if (!unchanged) process.stdout.write(`FAIL  digest  ${basename(measured.file)} changed while it was measured: the file measured is not the file checked (sha256 ${measured.sha256})\n`);
process.stdout.write(`${measured.subject} ${basename(measured.file)} — report at ${out}\n`);
process.exit(unchanged && Object.values(criteria).every((c) => c.held) ? 0 : 1);
