# `linux-acceptance-proof`

What this proof measures and re-verifies. The [proof registry](README.md) carries its area, prerequisites,
platforms, flags and neighbours; the script is [`apps/desktop/scripts/linux-acceptance-proof.mjs`](../../apps/desktop/scripts/linux-acceptance-proof.mjs).

The Linux AppImage against three of the four acceptance criteria of
[ADR-0066](../architecture/adr/0066-the-linux-artifact-is-built-on-a-developer-host.md), on the host it runs on
([R-104](../product/requests.md#r-104)):

- **AC-1** — the image is launched unextracted, and the report carries a reading of the host beside the launch:
  whether the loader lists `libfuse.so.2` and whether `dpkg` has ever seen `libfuse2` or `libfuse2t64`. Only a host
  that reads "never had it" discharges AC-1; anywhere else the proof says the launch does not.
- **AC-2** — the time from the spawn to the application's own "main window 1 shown" line, against REQ-STARTUP-155's
  five seconds, over five launches, each reported with the load average at its spawn. Two readings: the strict one
  (every launch inside the bound) and the median, which the exit status follows.
- **AC-4** — a second launch on the same account exits 0 without claiming an instance, and the first logs the
  hand-over (REQ-STARTUP-164).

Every launch runs against a scratch profile under `.proof/linux-acceptance-proof/` and through `spawnBounded`. A
desktop's AppImage integrator is bypassed (`APPIMAGELAUNCHER_DISABLE=1`): behind one, a launch waits on a dialog. The
first instance is ended at its bound by design. AC-3 is `pnpm package`'s own and is not measured here.

Before the scratch profile and before the first launch, the image is read as data
(`apps/desktop/scripts/lib/appimage-launcher.mjs`, [RQ-20261215-F05A3Q](../product/request-records/rq-20261215-f05a3q.md)):
its runtime must be the pinned static runtime, its `AppRun` the approved launcher, which never disables Chromium's
sandbox, and its desktop entry's one Exec `AppRun %U`. Any other image is not measured and nothing is started. The
launches pass no sandbox switch, so on a host with no usable sandbox Chromium refuses to start and AC-1 reads as
failed. The report carries the launcher's verdict, and a run whose image changed while it was measured fails.

**renderer-sandbox** — while the first instance is up, just before the second launch, `/proc` is read for the process
the first launch spawned and every descendant of it (`apps/desktop/scripts/lib/renderer-sandbox.mjs`): exactly one
browser process, at least one renderer, and every renderer with a seccomp filter beyond the browser's
(`Seccomp: 2`, more `Seccomp_filters`), `NoNewPrivs: 1` and a PID namespace below the browser's (`NSpid`); no process
of the tree carries a sandbox-disabling switch. A field that cannot be read fails it. A pass is evidence of those
layers on the renderers present then, not a guarantee of the sandbox: the report's `limits` says what it does not show.

It needs a built AppImage: `pnpm package` on a Linux host writes one under `apps/desktop/release/`. CI's
`package (linux-x86_64, development)` job runs it on Ubuntu 24.04 and prints the report on the run's page.
