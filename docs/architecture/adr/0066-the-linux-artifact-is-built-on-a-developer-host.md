# ADR-0066 — The Linux artifact is built on a developer host, and accepted against stated criteria

- **Status:** accepted (the owner, 2026-10-26); first executed 2026-11-17 — the note above "Consequences"; amended
  2026-12-16 (the owner): on Ubuntu 24.04 the criteria read the installed Debian package, and the AppImage is deferred
  on that target — the last note at the foot
- **Wiring note (2026-11-06):** implemented in source; no artifact built, still awaiting its first execution.
- **Date:** 2026-10-26
- **Origin:** [R-087](../../product/requests.md#r-087), the owner's ruling that no implementation condition may prevent a
  Linux build: "das IC, also Implementation Conditions sollten keine Linux-Builds verhindern, weil du, Philipp, willst
  ja Linux-Builds machen, danach auf deinem PC und die auch noch später publishen, heißt deine Arbeit darf nicht
  blockiert werden dadurch. … Müsste ein AC sein und eine Architekturentscheidung." It narrows
  [IC-3](../implementation-conditions/ic-3-the-build-host-obligations.md) to macOS and amends GD-5 and GD-6
  ([`owner-decisions.md`](../owner-decisions.md)) in place.
- **Depends on:** ADR-0054 (packaging, and its "Linux and macOS configuration prepared" section), ADR-0056 (the build
  toolchain and its load proof), ADR-0022 (OS-level confinement, which IC-8 binds).
- **Requirements:** `REQ-STARTUP-024`, `REQ-STARTUP-025` (the AppImage and its build base); `REQ-STARTUP-155` (first
  paint); `REQ-STARTUP-156` (release acceptance); `PD-STARTUP-001` governing what a release publishes. Since
  2026-12-16 [`PD-STARTUP-013`](../../product/directives/pd-startup-013.md#pd-startup-013) revision 2 narrows
  `REQ-STARTUP-024` on Ubuntu 24.04 to the installed Debian package.

## Context

GD-5 (2026-09-02) deferred four obligations to hardware the record did not have and bound them as IC-3: spike 12 (the
AppImage's runtime on a host that never had `libfuse.so.2`), spike 17's macOS and Linux first paint, ADR-0056's load
proof on the macOS and Linux runners, and the instance claim on both. GD-6 then read IC-3 as "no Linux or macOS
artifact before the build hosts do", and `CLAUDE.md` carried that as the one bound no agent may treat as advice. In
code, `build-hooks.cjs` refuses every platform but `win32` with an IC-3 message.

The obligations were right and stay right. What changed is the premise that a Linux build host does not exist: a
developer of this project has one and wants to build, and later publish, the Linux artifact. A deferral to hardware
that blocks the person who has the hardware has stopped being a scheduling fact. The owner set IC-3 and removes its
Linux half.

**Why an ADR and not a directive.** A product directive (`docs/product/README.md`) is for behaviour the owner wants
*instead of* what a live requirement states. Nothing here contradicts a requirement: `REQ-STARTUP-024` and
`REQ-STARTUP-025` already require the Linux artifact. What blocked it was a condition in the architecture record, set
by an owner ruling, so it is lifted where it was set — GD-5 and GD-6 amended in place, IC-3 narrowed — and what the
condition guarded is restated here, as acceptance criteria on the artifact, which is the form the owner named.
Publication is a different matter and does touch requirements: `PD-STARTUP-001` narrows `REQ-STARTUP-026`, `030`,
`035` and `156`, and changing what a release publishes stays a directive of its own.

## Decision

**1. A Linux x86_64 artifact may be built.** On any Linux host a developer has, from this repository, with the
configuration `apps/desktop/scripts/lib/platform-targets.mjs` prepares (`linux-x86_64`: an `x64` AppImage, the
static runtime `toolsets.appimage` "1.0.3", `REQ-STARTUP-024`'s desktop entry). No implementation condition binds
the act of building it. IC-3 binds macOS alone; IC-8 binds confinement claims, not builds.

**2. Building is not accepting, and accepting is not publishing.** Three states, each with its own gate:

| State | What it takes | Who decides |
| --- | --- | --- |
| **built** | the build completes on a Linux host | the developer |
| **accepted** | AC-1 to AC-4 below, each recorded whether it passed or not | the record — this ADR's notes |
| **published** | a directive withdrawing or narrowing `PD-STARTUP-001` for `linux-x86_64`, and `REQ-STARTUP-156`'s gate run for that key | the owner |

A built artifact that has not met AC-1 to AC-4 is an **untested artifact** and is described as one wherever it is
handed to anyone. GD-5's warning holds for it word for word: it is shipping on an untested platform.

**3. The acceptance criteria.** Each is IC-3's Linux half, moved here and not reduced. Each is discharged into a
dated spike report in `docs/architecture/spikes/`, a note on this ADR and on the ADR the obligation belongs to, and a
row in [`first-executions.md`](../first-executions.md) — pass or fail.

- **AC-1 — spike 12: the AppImage runs on a host that never had the legacy FUSE library** (was IC-3 item 1).
  Launch the built AppImage, unextracted, on an unmodified Ubuntu 24.04 installation that has **never** had
  `libfuse.so.2` installed — not one where it was removed. Shows whether ESC-11's decided option holds — the stable line
  with the static runtime pinned explicitly (ESC-11 option 2; "option (b)" in `platform-targets.mjs`); if it does
  not, ESC-11's fallback is option 1, the pre-release line. Counts as failing: the image
  not starting, or starting only once a FUSE 2 library is installed.
- **AC-2 — spike 17 for the Linux key: first paint within `REQ-STARTUP-155`'s bound** (was IC-3 item 2, Linux half).
  The main window painted within 5 seconds of launch on `REQ-STARTUP-024`'s baseline, measured as spike 17 measured
  the two Windows artifacts.
- **AC-3 — ADR-0056's load proof constructible on Linux** (was IC-3 item 3, Linux half, and "the store binding's
  acceptance" on Linux). Rule 1a finds a Linux binary newer than the rebuild marker, rule 4 loads the binding the
  packaged Electron's loader actually reaches, and **D10's counterfactual is refused**: a rebuild that exits 0 and
  compiles nothing fails the build, and so does a prebuild sitting in the loader's path. A rule that passes only when
  everything is already fine has not been shown (IC-6's own criterion, on this platform).
- **AC-4 — the instance claim on Linux** (was IC-3 item 4, Linux half). Launch the entry point twice on one user
  account and show the second launch is handed to the first (`REQ-STARTUP-164`) rather than opening a second
  instance against the same store.

**4. What this decision does not decide.**

- **Publication.** `PD-STARTUP-001` stands: `release.yml`'s matrix and `PUBLISHED_PLATFORMS` hold `windows-x64` alone,
  and nothing here adds a key. Its own text makes its withdrawal wait on "IC-3 and IC-8"; after the narrowing, IC-3
  no longer covers Linux, and IC-8 still requires a macOS host as well as a Linux one. Whether a Linux-only
  publication may proceed with the macOS halves of both open is the owner's, and is raised in R-087.
- **Confinement.** IC-8 is unchanged. Its Linux half held on 2026-09-29; a Linux artifact may not be described as
  having working confinement on the strength of that alone, because IC-8 is undischarged until macOS runs too.
- **macOS.** IC-3 binds it exactly as before.

**5. The wiring is owed, and is not done by this record.** `build-hooks.cjs` still refuses `linux` with an IC-3
message ([the defect note](../../defects/the-build-hooks-refuse-a-linux-artifact-in-the-name-of-ic-3.md)). Building
on Linux takes the first two of ADR-0054's three "wiring" changes, for the Linux key only: `package.mjs`'s platform
switch rendering the configuration through `preparedConfiguration`, and the hooks' rules 1a and 4 written for Linux
binaries and a Linux launch — written on the Linux host that can run them, which is AC-3. The third change, the
release matrix and `PUBLISHED_PLATFORMS`, is publication and waits on point 4.

*2026-11-06 — point 5 above is kept as written. The Linux wiring is now implemented: host selection and
`preparedConfiguration`, hooks' Linux rules 1a and 4, AppImage naming, ELF runtime validation and Linux fuse
readback. Windows-only steps are explicitly not applicable in the report and terminal; no Linux first-paint or
packaged-session claim is made. Scoped unit tests are wiring evidence only. AC-3's execution on the owner's Linux
host, including both D10 counterfactuals, remains owed, as do AC-1, AC-2 and AC-4. Nothing was built or accepted;
the status remains awaiting its first execution. Publication and macOS remain unchanged.*

*2026-11-17 — first execution ([R-104](../../product/requests.md#r-104); [the spike report](../spikes/linux-appimage-acceptance.md)). The artifact was built for the first time, on a developer's host and on a hosted Ubuntu 24.04 runner, and each criterion read:*

| Criterion | Reading | Where |
| --- | --- | --- |
| AC-1 | **held**, on a host that never had `libfuse.so.2` — the hosted image, which is Ubuntu 24.04 and is not an unmodified installation | hosted runner, four runs |
| AC-2 | **held on the median** (744 ms and 867 ms); **not held strictly on the hosted runner**, whose first launch of the file took 7.5 s, twice; held strictly on the developer host (1.37 s) | both |
| AC-3 | **held**: rules 1a and 4 passed, and both of D10's counterfactuals were refused, each by the rule that owns it | developer host |
| AC-4 | **held** | both |

*Status: built, and accepted. AC-1, AC-3 and AC-4 as read above. On AC-2 the owner ruled, 2026-11-18, shown both readings and the 7.5 s figure and asked whether it counts as passed for publishing: "Yes, publish" — the bound is held on physical hardware and on the median, and the slow reading is a first launch on a shared virtual machine under a virtual display; the figure stays in the record as measured. Publication is [`PD-STARTUP-013`](../../product/directives/pd-startup-013.md#pd-startup-013)'s.*

*2026-12-15 — the launcher changed, and the readings above do not carry over
([RQ-20261215-F05A3Q](../../product/request-records/rq-20261215-f05a3q.md); ADR-0054 part 6's note of this date).* The
images measured on 2026-11-17 carried the AppRun that added `--no-sandbox` where `unshare -Ur true` failed; an image
built since carries one that never disables Chromium's sandbox, and where no sandbox is usable Chromium refuses to
start. For such an image **AC-1, AC-2 and AC-4 are owed**: none has been measured, and the table above says nothing of
it. AC-3 is the build's own and does not turn on the launcher, but it too is read from the image it built. What was
shown on 2026-12-15, without a launch: the patched generator writes the approved launcher byte for byte; an inert
AppImage it built around a text payload with the pinned static runtime passes the build hook's check, and the
unpatched generator's is refused; the launcher, run under a POSIX shell against an inert double, refuses each
sandbox-disabling switch and otherwise hands its arguments on unchanged. None of that is evidence of a start, of first
paint or of a sandboxed renderer. The status line above describes the 2026-11-17 artifacts. The measurement is owed
in an isolated test machine on `REQ-STARTUP-024`'s unmodified baseline, never on a developer's host, and a red there is
read under "Revisit if" below — not answered by loosening the host, the guest or the launcher.

Beside AC-1, AC-2 and AC-4, `linux-acceptance-proof` now requires a **renderer-sandbox** reading of the first launch's
own process tree from `/proc`: every renderer with a seccomp filter beyond the browser's, no_new_privs and a PID
namespace below the browser's, and no process carrying a sandbox-disabling switch. It is evidence of those layers on
the renderers present at that moment, not a guarantee of the sandbox, and it too is owed. AC-3 stays `pnpm package`'s:
rules 1a and 4 run in every Linux package build, CI's dispatched `package (linux-x86_64, development)` among them, while
D10's two counterfactuals take two further builds under `ROTARIS_IC6_COUNTERFACTUAL=no-force` and `=keep-prebuild`, each
of which must fail at its rule; no CI step makes those, so they are owed on a Linux build host.

*2026-12-15, later — AC-3 on the Linux host OscarLinux: the straight `pnpm package` passed and `no-force` was refused by
rule 1a, but **`keep-prebuild` was not refused** ([the register's row](../first-executions/40-the-register-39.md)).* The
reading of 2026-11-17 above, "refused, each by the rule that owns it", was taken with better-sqlite3 13.0.3, whose loader
opened `prebuilds/<platform>-<arch>.node` first, so a prebuild packed beside the compiled binary was the file it opened.
Since `294c3f756` (2026-11-26) the lockfile pins 13.2.0, whose `lib/binding.js` opens `build/Debug`, then
`build/Release`, then `prebuilds/`. The prebuild the counterfactual packed was never opened, and rule 4 had nothing to
refuse. The rule held; the counterfactual had stopped constructing its condition, and a dependency update moved it. The
2026-11-17 reading stays as read for its artifacts. For the current lockfile **the `keep-prebuild` half of AC-3 is owed
again**. The repair puts the binding's own prebuild where its installed loader looks first (`build-hooks.cjs`: each
binding's `ahead`, `plantPrebuilds`, `keepPrebuildVariant`), stops a build whose planted copy
did not reach the artifact with a message that is not rule 4's (`checkPlanted`), and prints when a counterfactual build
passes every rule. `build-hooks.test.ts` holds `ahead` to the installed loader. It drives electron-builder's own
node-module collector over the variant, runs the installed loader under Node over what was collected, and applies rule 4's
own comparison, which refuses `build/Debug/better_sqlite3.node` by name. That is evidence the construction is sound under
Node, not a run of it under the packaged Electron. The run is owed on a Linux build host and must end with rule 4's
refusal naming that file.

## Consequences

1. `CLAUDE.md`'s bound, `docs/architecture/README.md`'s status line and every current-word statement that "no Linux
   artifact may be produced" are corrected in place in the change that records this decision, with their prior
   wording kept. History — the gate record, the fixed defect notes, first-execution reports — is not rewritten.
2. The power-loss test's Linux row (`implementation-conditions/decision-3-the-unstarted-spikes-and-first-executions.md`)
   is no longer "blocked while IC-3 stands"; it is owed, as Windows is.
3. `.github/workflows/ci.yml` says "no macOS or Linux job (IC-3)" and `release.yml` names IC-3 for the prepared
   matrix entries. Both comments are now partly stale. The workflows were not edited by the change that records this
   decision; correcting them is owed.
4. An obligation that moved can be forgotten in its new place. AC-1 to AC-4 are therefore indexed in
   [`implementation-conditions.md`](../implementation-conditions.md) beside IC-3, as owed, so a reader of the register
   still meets them.

## Revisit if

*2026-11-06: wiring is implemented; the next evidence owed is AC-3 on the owner's Linux host and AC-1, AC-2, AC-4.
The triggers below remain unchanged.*

- AC-1 fails: ESC-11's option 1 (the pre-release line) is taken and the configuration changes before anything is
  published.
- The owner directs a Linux-only publication: `PD-STARTUP-001` is revised or withdrawn for `linux-x86_64`, and this
  ADR's point 4 is amended to say under what IC-8 standing.
- *2026-12-15:* AC-1 fails for an image whose launcher never disables the sandbox, because Chromium finds no usable
  sandbox on the unmodified baseline and refuses to start: `REQ-STARTUP-024`'s baseline and ADR-0002's sandboxed
  renderer cannot both hold there, and which gives way is the owner's decision. Until it is made, neither the
  launcher nor the acceptance host is relaxed. *Met on 2026-12-16 in CI (the last note below), and decided: the
  AppImage gives way on that target, the sandbox stays.*
- *2026-12-16:* the installed Debian package fails a criterion on the hosted runner: a red to read, never a reason to
  change the host's policy, the launcher or the sandbox; whether that runner stands for the baseline is the owner's.
- *2026-12-16:* the owner lifts the AppImage's deferral: AC-1 to AC-4 are owed again for the AppImage, on the target
  named then.

*2026-12-16 — [Ubuntu VM diagnostic, edb344d54](../spikes/linux-appimage-acceptance.md).*
AC-1, AC-2 and AC-4 failed for the AppImage there; no renderer survived to measure. A separate
installed-package run exposed a process-title parsing defect in the renderer check, corrected
without changing the required kernel evidence. The Debian result cannot discharge the AppImage
criteria. The owner decision above remains open; no stock-desktop acceptance is claimed.

*2026-12-16, later — the AppImage failed on CI's Ubuntu 24.04 runner, and the owner decided
([RQ-20261216-K5ETNZ](../../product/request-records/rq-20261216-k5etnz.md); `PD-STARTUP-013` revision 2).* The
failure, kept as read: CI run `49795783363`, a dispatch at `2507e001d`, job `package (linux-x86_64, development)` on
the hosted Ubuntu 24.04.5 image (kernel 7.0.0-1018-aws), a runner whose FUSE reading discharges AC-1. `pnpm package`
passed, and the build hook read the approved launcher in `Rotaris-0.1.0rc14-linux-x86_64.AppImage` (sha256
`86451d5abd09f6ae70f91a69bb435ce294b0f56d3af2c9956af3134ecb74e05a`). `linux-acceptance-proof` then read **AC-1 not
held** (the image did not start), **AC-2 not held** (no first paint on any of five launches), **AC-4 not held** (no
first instance to hand over to) and **renderer-sandbox not held** (no process of the launch alive to read). Every
launch ended in Chromium's own refusal: "The SUID sandbox helper binary was found, but is not configured correctly.
Rather than run without sandboxing I'm aborting now." The release restricts unprivileged user namespaces, and the
helper inside the image's mount cannot be root-owned and set-uid. That is the 2026-12-15 trigger under "Revisit if",
met; nothing was relaxed to change it.

The owner kept the sandbox. On Ubuntu 24.04 x86_64 the supported route is the Debian package installed by the package
manager, and the **AppImage is deferred on that target**: built, its launcher still read as data by the build hook at
every build, and never accepted, offered, published or described as supported there. For that target, while the
deferral stands:

| Criterion | The installed Debian package (since 2026-12-16) | The AppImage |
| --- | --- | --- |
| AC-1 | the exact package the build produced (the declared version's name, newer than that build's start, its sha256 read before the install and again after the launches), installed by the package manager on Ubuntu 24.04 x86_64; its installed files match the package's own `md5sums`; its desktop entry's Exec is an absolute executable under `/opt/Rotaris`, root-owned, not writable by the user and not set-uid; started from that entry by an ordinary user, never root, with no sandbox-disabling switch | **failed** (run `49795783363`); deferred |
| AC-2 | five independent launches of that entry, each on a profile of its own, read as before (the median decides, the strict reading is reported); a launch without first paint leaves no median and fails | failed; deferred |
| AC-3 | unchanged: `pnpm package`'s own; D10's counterfactuals stay owed on a Linux build host | unchanged |
| AC-4 | a second launch of the entry on the first launch's profile, handed to the first | failed; deferred |
| renderer-sandbox | read from `/proc` on **every** one of the five launches while it is up: the reading of 2026-12-15, and beside it no process of the tree running as root and the browser holding no effective capability; a launch with nothing to read fails | failed; deferred |

The package is installed where a package manager may write: CI's dispatched `package (linux-x86_64, development)` job, a
hosted machine discarded after the job, and never a developer's host; the proof itself never installs. AC-1's caveat
holds for the package as it held for the image: the hosted runner is Ubuntu 24.04 and not an unmodified installation,
so a green there is evidence on the baseline's release, not on a stock desktop. **None of the installed-package
criteria has been measured**: the first dispatch that runs them is their first execution. The readings of 2026-11-17
and the failure above stay as read for their artifacts. Publication follows `PD-STARTUP-013` revision 2: the Debian
package once these criteria hold, no AppImage while it is deferred.

*2026-12-16, later still — the installed package's first execution, refused before any launch (CI run `49816803884`, a
dispatch at `824248848`, `package (linux-x86_64, development)` on hosted Ubuntu 24.04.5, kernel 7.0.0-1020-azure).*
The job built rc14, named its package (`Rotaris-0.1.0rc14-linux-x86_64.deb`, sha256
`70ccce62a9168e8fcebd97b63d2a3ff41be8c50a759bd356210279ae8b80d51a`), checked that digest and installed it with the package
manager; the package manager recorded `rotaris` `0.1.0~rc14` `amd64` installed, `chrome-sandbox` stayed `0755` and
root's, the package's AppArmor profile was present, and the kernel restricted unprivileged user namespaces (`1`). The
AppImage beside it carried the approved launcher, read as data. Then `linux-acceptance-proof` **refused to measure**, and
started nothing, on two findings:

- **A defect of the proof.** Its reads ran under `spawnSync`'s default 1 MiB output bound; the package's `md5sums`
  and `dpkg-query -L`'s list appeared truncated, so neither the installed
  files nor the desktop entry could be read. Repaired: the reads are bounded at 64 MiB, a cut-off or failed read is
  named with its error, and no partial list is read as an answer (`installed-package.mjs`, `hostRun`).
- **The hosted runner's `/opt`** was `0777`, writable by everyone, where a stock Ubuntu has `0755`; the unchanged path
  check refused it. The job now takes group and other write off `/opt` itself before the install — on a GitHub-hosted
  runner alone, where `/opt` is a real directory root owns, logged before and after, nothing recursive and nothing
  else — and the proof still reads `/opt` on its own.

No criterion was measured: AC-1, AC-2, AC-4 and the renderer-sandbox reading of the installed package stay owed, and
nothing here says they hold.
