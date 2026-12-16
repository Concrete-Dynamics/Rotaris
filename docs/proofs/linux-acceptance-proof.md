# `linux-acceptance-proof`

What this proof measures and re-verifies. The [proof registry](README.md) carries its area, prerequisites,
platforms, flags and neighbours; the script is [`apps/desktop/scripts/linux-acceptance-proof.mjs`](../../apps/desktop/scripts/linux-acceptance-proof.mjs).

The Linux artifact against three of the four acceptance criteria of
[ADR-0066](../architecture/adr/0066-the-linux-artifact-is-built-on-a-developer-host.md), on the host it runs on
([R-104](../product/requests.md#r-104)). Since 2026-12-16 ([`PD-STARTUP-013`](../product/directives/pd-startup-013.md#pd-startup-013)
revision 2, [RQ-20261216-K5ETNZ](../product/request-records/rq-20261216-k5etnz.md)) the subject on Ubuntu 24.04 x86_64
is the **installed Debian package**, and that is what it measures unless `--appimage` is named. The AppImage is deferred
on that target: CI's run `49795783363` found that, with a launcher that never disables Chromium's sandbox, it started on
no launch there. Until 2026-12-16 this proof measured the AppImage alone.

## The installed Debian package (the default)

Before any scratch profile and any launch, read as data (`apps/desktop/scripts/lib/installed-package.mjs`):

- **the package the build just made** — the one `Rotaris-*-linux-x86_64.deb` beside the build's own `load-proof.json`
  (or `--deb=<path>`, which must be that file), named for the declared version, among the names the build rendered,
  written after the build started, built from the commit under test; its sha256, equal to `--deb-sha256` where named;
- **what the package manager installed** — exactly that package (`dpkg-query`), its recorded `md5sums` the package's own
  and every installed file matching it (`dpkg --verify`); its one desktop entry REQ-STARTUP-024's, with the Exec
  `/opt/Rotaris/rotaris %U`; that executable a regular file, root-owned, writable by no group or other and neither set-uid
  nor set-gid, and every directory above it root-owned and unwritable by others;
- **the AppImage beside it**, if the same build left one, read for its launcher as before and never launched.

Any problem refuses the run: nothing is started and the report says why. **The proof installs nothing** and refuses to
run as root. The package is installed by the package manager in an isolated machine first: CI's dispatched
`package (linux-x86_64, development)` job, on its hosted Ubuntu 24.04 runner, never a developer's host. That job first
takes group and other write off `/opt` itself, which the hosted image leaves 0777 (CI run `49816803884`), on a
GitHub-hosted runner alone and where `/opt` is a real directory root owns; the proof's own reading of `/opt` is unchanged. What the
installation did for the sandbox — `chrome-sandbox`'s mode, the AppArmor profile the package's `postinst` installs, the
kernel's `apparmor_restrict_unprivileged_userns` — is in the report and decides nothing.

Then five **independent launches** of the installed executable, each on a scratch profile of its own under
`.proof/linux-acceptance-proof/launch-<n>/`, through `spawnBounded`, with no sandbox switch:

- **AC-1** — the installation above held, the host is Ubuntu 24.04 x86_64, and every launch reached first paint. The
  hosted runner is the baseline's release and not an unmodified installation, and the report says so.
- **AC-2** — spawn to the application's own "main window 1 shown", against REQ-STARTUP-155's five seconds, each launch
  with the load average at its spawn. The strict reading (every launch inside the bound) is reported; the exit status
  follows the median, and a launch with no first paint leaves no median.
- **AC-4** — on the first launch, a second on the same profile exits 0 without claiming an instance, and the first logs
  the hand-over (REQ-STARTUP-164).
- **renderer-sandbox** — on **every** launch, six seconds after its spawn, `/proc` is read for its own process tree
  (`apps/desktop/scripts/lib/renderer-sandbox.mjs`): exactly one browser, at least one renderer, every renderer with a
  seccomp filter beyond the browser's (`Seccomp: 2`, more `Seccomp_filters`), `NoNewPrivs: 1` and a PID namespace below
  the browser's (`NSpid`); no process carrying a sandbox-disabling switch; no process running as root by any of its four
  uids, and the browser running as the invoking user with no effective capability. A field that cannot be read, or a
  launch with nothing to read, fails it. A pass is evidence of those layers on the renderers present then, not a guarantee
  of the sandbox: the report's `limits` says what it does not show.

The package's digest is read again after the last launch; a file that changed in between fails the run.

## An AppImage (`--appimage=<path>`)

For a target where the AppImage is not deferred. On Ubuntu 24.04 x86_64 the proof refuses `--appimage` before the image
is read or anything is started. The image is read as data
first (`apps/desktop/scripts/lib/appimage-launcher.mjs`, [RQ-20261215-F05A3Q](../product/request-records/rq-20261215-f05a3q.md)):
its runtime the pinned static runtime, its `AppRun` the approved launcher, which never disables Chromium's sandbox, and
its desktop entry's one Exec `AppRun %U`. Any other image is not measured. The same five launches follow, with a
desktop's AppImage integrator bypassed (`APPIMAGELAUNCHER_DISABLE=1`), and AC-1 beside a reading of whether the host has
or ever had `libfuse.so.2`: only a host that reads "never had it" discharges it.

AC-3 is `pnpm package`'s own and is not measured here. The report is written either way, a refusal included, to
`--out` or `.proof/linux-acceptance-proof/report.json`; CI prints it on the run's page and keeps it in the run's
`linux-x86_64-package-evidence`.
