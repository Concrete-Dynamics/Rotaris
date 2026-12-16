[Product directives](../directives.md) › PD-STARTUP-013

<a id="pd-startup-013"></a>

### PD-STARTUP-013 — a release publishes for Linux x86_64 beside Windows: the Debian package, with the AppImage deferred on Ubuntu 24.04

*Revision 2 (2026-12-16, [RQ-20261216-K5ETNZ](../request-records/rq-20261216-k5etnz.md)) — **on Ubuntu 24.04 the
installed Debian package is the supported route, and the AppImage is deferred there**: the clauses marked
"revision 2" below, and REQ-STARTUP-024 added to the dispositions. Revision 1 (2026-11-17, [R-104](../requests.md#r-104))
is quoted where it is replaced, never deleted. Until revision 2 the heading read "an AppImage and a Debian package".*

**The platform set.** A release SHALL publish for two platform keys, `windows-x64` and `linux-x86_64`, and the build matrix SHALL build both. For `linux-x86_64` this takes the place of [`PD-STARTUP-001`](pd-startup-001.md#pd-startup-001)'s platform set, which published `windows-x64` alone; that directive stands as written for `macos-arm64`, which is still neither built nor published, and in every clause that names no platform.

**The Linux artifacts (revision 2).** The `linux-x86_64` build SHALL make two artifacts, both rendered by REQ-STARTUP-031's one authority: the AppImage of REQ-STARTUP-024, `Rotaris-{v}-linux-x86_64.AppImage`, and a Debian package, `Rotaris-{v}-linux-x86_64.deb`. The package carries the platform key in its name, not Debian's architecture word, so that one release's assets name their platform one way; its control file names the architecture `amd64`, as the package manager requires. It installs under `/opt/Rotaris`, with the desktop entry of REQ-STARTUP-024 and the application icon. **On Ubuntu 24.04 x86_64, REQ-STARTUP-024's baseline, the supported way to run Rotaris is the Debian package**: installed by the system's package manager, started from the entry it installs, by an ordinary user, with Chromium's sandbox engaged. **The AppImage is deferred on that target**: it is built and its launcher read as data at every build, and it SHALL NOT be accepted, offered, published or described as supported for Ubuntu 24.04 until a later directive lifts the deferral. While the deferral stands, REQ-STARTUP-024's first sentence (an AppImage that runs unextracted on an unmodified Ubuntu 24.04 installation) does not govern; its desktop-entry clauses govern the package's entry as written. Nothing in this clause disables, bypasses or loosens Chromium's sandbox, the launcher, or the host's policy, and the application is never run with privileges.

> *Revision 1 said, and no longer governs:* "`linux-x86_64` SHALL carry two artifacts, both rendered by
> REQ-STARTUP-031's one authority: the AppImage of REQ-STARTUP-024, `Rotaris-{v}-linux-x86_64.AppImage`, and a Debian
> package, `Rotaris-{v}-linux-x86_64.deb`."

**Updates.** An AppImage is the AppImage flavour of REQ-STARTUP-106 and is offered and applied as REQ-STARTUP-107 and REQ-STARTUP-125 state. A build installed from the Debian package is **not updatable** in the sense of REQ-STARTUP-106: it performs no check and issues no request, because replacing files a package manager owns is not the application's to do. Its user takes a new version by installing a newer package. *(Revision 2.)* While the AppImage is deferred no release carries one, so an AppImage installed from an earlier release is offered nothing (REQ-STARTUP-107: a release lacking the flavour's file offers nothing); its user moves to the Debian package by hand.

**When it may be published (revision 2).** The Debian package SHALL be published only once [ADR-0066](../../architecture/adr/0066-the-linux-artifact-is-built-on-a-developer-host.md) records each criterion it states for the installed package as held, with where and how it was measured: the exact package the build produced, identified by its digest, installed by the package manager on Ubuntu 24.04 x86_64 and started from its installed entry as an ordinary user, over five independent launches, a second launch handed to the first, the renderer sandbox read on every launch, and AC-3. A criterion that was not performed, or whose evidence is missing, does not hold. The AppImage is not published while it is deferred; lifting the deferral takes AC-1 to AC-4 recorded as held for the AppImage on its target, and a directive. The clean-machine launch of REQ-STARTUP-156 is the owner's for this key as for `windows-x64`.

> *Revision 1 said, and no longer governs:* "A `linux-x86_64` artifact SHALL be published only once each of AC-1 to
> AC-4 of ADR-0066 is recorded as held on that ADR, with where and how it was measured. A criterion that was not
> performed does not hold."

**The release body, the gate and the download surfaces (revision 2).** The line PD-STARTUP-001 puts in the body in place of REQ-STARTUP-035's element (4) SHALL say what is published: Windows and Linux x86_64 builds, and no macOS build. The gate of REQ-STARTUP-156 exercises both published keys; for `linux-x86_64` that is the Debian package. A download surface reached from Linux on x86_64 offers the Debian package, and no AppImage while it is deferred; one reached from macOS, or from Linux on another architecture, states that this release publishes no build for it.

> *Revision 1 said, and no longer governs:* "The gate of REQ-STARTUP-156 exercises both published keys. A download
> surface reached from Linux on x86_64 offers the two Linux artifacts".

**What is not published, and why.** No 32-bit Linux build, x86 or ARM: the Electron the product ships on (45.2.1 on the day of this directive) publishes Linux builds for `x64` and `arm64` alone, so there is no runtime to package. A `linux-arm64` key is the owner's stated next step and is not decided here: REQ-STARTUP-026 names the platform keys, a fourth is a directive of its own, and its artifacts, its runner and its acceptance are that directive's.

**Why, and what it costs.** The owner, 2026-11-17, once `v0.1.0rc2` was public: "where is the linux artifact? its not attached to the release. please also make sure that users get a linux debian and appimage for both 64 and 32 bit and arm if possible." ([R-104](../requests.md#r-104)). REQ-STARTUP-024 and REQ-STARTUP-025 have required the AppImage since the specification was written; PD-STARTUP-001 held it back for want of a build host, and ADR-0066 lifted that for Linux on 2026-10-26. The Debian package is new: no requirement names it, and it is what a Debian or Ubuntu user installs without learning what an AppImage is. What it costs:

- **A second way to be installed, with a second answer to "how do I update".** The package does not update itself, and nothing in the application says so yet beyond the log.
- **The AppImage's apply strategy takes its first execution with this release.** It was specified and unbuilt while no AppImage was published; it is built now, tested over fakes, and has replaced no real AppImage.
- **A release is as large as its platforms.** Two more assets of about 216 MB and 176 MB, one more matrix job, and a release that is partial when the Linux job fails (REQ-STARTUP-030).
- **Confinement is unproven for publication.** IC-8 is undischarged while macOS has not run; the Linux half held on 2026-09-29, and a Linux artifact is not described as having proven confinement on that alone.

*Revision 2, 2026-12-16 ([RQ-20261216-K5ETNZ](../request-records/rq-20261216-k5etnz.md)).* Once the AppImage's launcher stopped disabling Chromium's sandbox ([RQ-20261215-F05A3Q](../request-records/rq-20261215-f05a3q.md)), the image no longer started on Ubuntu 24.04: that release restricts unprivileged user namespaces through AppArmor, the SUID helper inside the image's mount cannot be root-owned, and Chromium, finding no usable sandbox, refuses to start rather than run without one (a disposable Ubuntu 24.04.5 guest, and CI's run 49795783363 at `2507e001d`: no launch of five painted). ADR-0066 left which of REQ-STARTUP-024's baseline and the sandboxed renderer gives way to the owner. The owner kept the sandbox and moved the supported route: the Debian package's installation supplies an AppArmor profile for its own executable, and started in the same guest. What revision 2 costs:

- **No portable build for Ubuntu 24.04.** Installing takes an administrator (the package manager), and nothing runs from a user's own directory.
- **AppImage users of earlier releases are offered nothing** and are not told why.
- **The package's installation changes the host's policy for one path**: electron-builder's `postinst` copies a profile to `/etc/apparmor.d/rotaris` that grants user namespaces to `/opt/Rotaris/rotaris`, and makes `chrome-sandbox` set-uid only where the installation cannot create a user namespace at all. That is the package manager's act, not the application's, and it is only as safe as that path is unwritable by the user; the acceptance reads both.
- **The acceptance host is not a stock desktop.** CI's Ubuntu 24.04 runner is the baseline's release with the image's additions, and reads as such in ADR-0066.

> **Narrows:** REQ-STARTUP-024, REQ-STARTUP-026, REQ-STARTUP-030, REQ-STARTUP-035, REQ-STARTUP-156
> **Extends:** REQ-STARTUP-031

Its case on REQ-STARTUP-026, REQ-STARTUP-030, REQ-STARTUP-035 and REQ-STARTUP-156 is the `linux-x86_64` key: published, built, named in the body and gated. [`PD-STARTUP-001`](pd-startup-001.md#pd-startup-001)'s case on the same four is `macos-arm64` since this directive, and `windows-x64`'s artifacts throughout; the two are disjoint by platform key. Its case on REQ-STARTUP-024 (revision 2) is the Ubuntu 24.04 x86_64 target while the AppImage is deferred there: the AppImage is not required to run on it, and the installed Debian package is what runs; the desktop entry and everything else the requirement states govern as written. No other directive reaches REQ-STARTUP-024.

*Proposed and decided by the model (`claude-fable-5-2`) under the owner's request [R-104](../requests.md#r-104) and the standing delegation [R-098](../requests.md#r-098), 2026-11-17. The owner chose the order (x64 first, arm64 after), the condition (after the acceptance checks pass) and the release (`v0.1.0rc3`); the owner did not word this directive. Revision 2 records the owner's decision of 2026-12-16 as the orchestrator relayed it ([RQ-20261216-K5ETNZ](../request-records/rq-20261216-k5etnz.md)), worded by the model (`claude-opus-5-5`).*
