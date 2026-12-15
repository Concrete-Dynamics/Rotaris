## The generated AppRun disables the Chromium sandbox on an `unshare` probe

The AppRun that electron-builder's `app-builder-lib` 26.18.0 writes into the Linux AppImage (`generateAppRunScript` in
`out/targets/appimage/appImageUtil.js`; byte-identical in `Rotaris-0.1.0rc14-linux-x86_64.AppImage`, sha256
`c50351f9…`, lines 56–57 of its AppRun) runs `unshare -Ur true` and, when that fails or `unshare` is missing, starts the
application with `--no-sandbox`. The probe exercises neither the application's executable nor its sandbox: on a host
that restricts unprivileged user namespaces per executable (Ubuntu's `kernel.apparmor_restrict_unprivileged_userns`,
`1` on the lab host of 2026-12-15) the answer of `unshare` says nothing about the Chromium binary, and a failure turns
into an unsandboxed renderer instead of a refused start. Chromium itself refuses to start when it has no usable sandbox
and no `--no-sandbox`; the generated AppRun removes that refusal. An explicit `--no-sandbox` was passed on as well.
`packages/platform/src/chromium-switches.ts` then hands the switch on to every launch of the product's own executable
(OQ-82's reading), so the child processes inherit it.

Noticed by the AppRun lab of 7caa83da (2026-12-15), which read RC14's image as data and built inert images with the
unpatched and a patched generator; it started nothing.

## Specs

- [ADR-0054, part 6](../../architecture/adr/0054-packaging-artifacts-and-self-update/06-ruled-the-linux-artifacts-runtime-and-the.md)
  rules the static runtime on the premise that it "disables it only when the namespaces are genuinely unavailable", and
  `platform-targets.mjs` recorded the AppRun's `unshare -Ur true` fallback as "the behaviour ESC-11 chose". The record
  equated "genuinely unavailable" with a generic probe that does not exercise the product's executable — the inference
  `REQ-SANDBOX-067` refuses for the tool sandbox ("demonstrated rather than inferred") — and its consequence on failure
  is an unsandboxed renderer, not a refused start.
- [ADR-0002's decision](../../architecture/adr/0002-process-topology/03-decision.md), renderers: `sandbox: true` is
  load-bearing, so a renderer without the OS sandbox is another product (ADR-0054 part 6: "not a build flag").
- No requirement names the OS-level renderer sandbox on Linux, and no proof measures it: `driver-proof` reads the
  window's web preferences back (`sandbox: true`), which is Electron's setting, not the kernel's state of the renderer.

## Relevant files

- `patches/app-builder-lib@26.18.0.patch` — the generator's template replaced; registered in `pnpm-workspace.yaml`.
- `apps/desktop/scripts/lib/appimage-launcher.AppRun` — the approved launcher; `appimage-launcher.mjs` — the check.
- `apps/desktop/scripts/build-hooks.cjs` (`artifactBuildCompleted`, `checkLauncher`) and
  `apps/desktop/scripts/linux-acceptance-proof.mjs` — where the check stands.
- `apps/desktop/scripts/lib/platform-targets.mjs` — the AppImage target, `toolsets: { appimage: '1.0.3' }`.
- `packages/platform/src/chromium-switches.ts` — `inheritedChromiumSwitches`, unchanged.

## Repaired — 2026-12-15 (RQ-20261215-F05A3Q)

A version-bound pnpm patch makes the generator write the approved launcher instead: it probes nothing and adds no
switch, refuses a start carrying a switch Chromium's `sandbox/policy/switches.cc` defines to disable a sandbox (exit 64,
nothing started), keeps the generated launcher's AppDir, paths and `APPIMAGE_EXIT_AFTER_INSTALL`, and otherwise `exec`s
the executable with its arguments unchanged — so where no sandbox is usable Chromium refuses to start, and nothing
retries without it. A licence file (an EULA) is refused at build time. The build hook reads every produced AppImage as
data and refuses the build unless its runtime is the pinned static runtime, its `AppRun` the approved bytes and its
desktop entry's one Exec `AppRun %U`; linux-acceptance-proof makes the same check before its scratch profile and its
first launch, and fails a run whose image changed while it was measured. An app-builder-lib other than 26.18.0
installs unpatched and is refused by that check rather than trusted.

What the repair does not do, and what is not shown:

- **No launch was made.** The tests run the launcher under a POSIX shell against an inert double, and the check over
  squashfs images and over an inert AppImage the patched generator built with the pinned runtime (accepted; the
  unpatched generator's, refused). Whether the product starts with its sandbox on an unmodified Ubuntu 24.04, or is
  refused by Chromium there, is ADR-0066 AC-1, unmeasured under this launcher.
- **Outside the launcher.** Starting the executable directly (an extracted image's `rotaris`, the Debian package's
  `/opt/Rotaris/rotaris`) does not pass through the AppRun; an explicit `--no-sandbox` there is the
  operator's, and OQ-82's inheritance in `chromium-switches.ts` is unchanged. An operator running the AppImage as root
  is refused by Chromium, which requires `--no-sandbox` as root, and the launcher refuses that switch.
- **The renderer's OS sandbox has a criterion, not yet a reading.** `linux-acceptance-proof` now requires
  `renderer-sandbox`: the first launch's renderers read from `/proc` (a seccomp filter beyond the browser's,
  no_new_privs, a PID namespace below the browser's, no disabling switch), as evidence and not a guarantee. It has not
  run: the real evidence is owed from an isolated test machine. The static check shows what the image will start, not
  the kernel's state of a renderer.
