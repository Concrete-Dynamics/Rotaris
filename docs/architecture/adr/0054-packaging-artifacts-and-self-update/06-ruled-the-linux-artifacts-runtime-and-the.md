# ADR-0054 — Packaging, the four artifacts, and self-update — Ruled — the Linux artifact's runtime, and the sandbox that comes with it (was an escalation; ESC-11)

Part 6 of 23 of [ADR-0054](../0054-packaging-artifacts-and-self-update.md), which indexes every part.

## Ruled — the Linux artifact's runtime, and the sandbox that comes with it (was an escalation; ESC-11)

`REQ-STARTUP-024` requires the application image to run **unextracted on an unmodified Ubuntu 24.04
installation**, and `REQ-STARTUP-159` requires first paint on that baseline with nothing else installed.
The packaging tool's two runtime options do not both satisfy that, and the difference is user-visible in
two ways:

- **The legacy runtime dynamically loads `libfuse.so.2`.** Ubuntu 24.04 ships FUSE 3 and does not
  install that library; the user's first double-click produces a dynamic-loader failure, or from a file
  manager, nothing at all. That is `REQ-STARTUP-024` failing on the exact machine it names.
- **The legacy runtime also disables the shell's own process sandbox unconditionally** on that path,
  because the distribution restricts unprivileged user namespaces. The static runtime instead detects
  the condition and disables it only when the namespaces are genuinely unavailable. ADR-0002 makes the
  sandboxed renderer load-bearing — the transcript renders Markdown a model wrote and the terminal grid
  renders bytes an arbitrary process wrote — so "Linux users get that surface unsandboxed" is a
  different product, not a build flag.

At the time of writing the static runtime is the default of the tool's **pre-release** line and the
legacy runtime is what the current stable line produces. The options were: **(a)** ship on the
pre-release line; **(b)** ship on the stable line and pin the runtime explicitly if that line permits it;
**(c)** ship on the stable line and disclose the library prerequisite; **(d)** change the Linux artifact
form.

**Ruled (ESC-11): (b) if the stable line permits explicit pinning, otherwise (a).** Options (c) and (d)
are refused — (c) contradicts `REQ-STARTUP-024` as written, and (d) is forbidden by
`REQ-STARTUP-031`'s closed four-artifact set. Whether pinning is possible on the stable line is a
measurement (open spike 12); **it decides between (b) and (a) and does not reopen the question.**

The deciding argument recorded with the ruling is not packaging convenience: the legacy runtime
**disables the shell's own process sandbox unconditionally** on a distribution that restricts
unprivileged user namespaces, where the static runtime disables it only where namespaces are genuinely
unavailable. ADR-0002 makes the sandboxed renderer load-bearing, so "Linux users get that surface
unsandboxed" is a different product rather than a build flag.

**The gate defect this record raised alongside it has been fixed in the specification.**
`REQ-STARTUP-156` no longer says only "a machine the release owner controls": it now requires, on Linux,
**the unmodified baseline `REQ-STARTUP-024` names**, explicitly excludes a machine configured for
building, testing or development, requires no separately installed component of the product and blocked
outbound network, and requires a check whose conditions cannot be established to be **recorded as not
performed and to fail the gate**. The complaint is discharged; what remains is consequence 4's
operational form of it — the gate machine must never have had the legacy library installed.

*2026-12-15 — the premise above, read against the built artifact
([RQ-20261215-F05A3Q](../../../product/request-records/rq-20261215-f05a3q.md);
[the defect note](../../../archive/defects/the-generated-apprun-disables-the-chromium-sandbox-on-an-unshare-probe.md)).*
The two sentences that say the static runtime "disables it only when the namespaces are genuinely unavailable" are kept
as written and **no longer hold**. The runtime does not decide the sandbox; the AppRun app-builder-lib 26.18.0 writes
into the image does, and it added `--no-sandbox` whenever `unshare -Ur true` failed or `unshare` was missing — a
generic probe that does not exercise the product's executable, so on a host restricting unprivileged user namespaces
per executable its failure says nothing of Chromium. The launcher then starts the executable with the switch Electron
documents as running renderer and helper processes unsandboxed: by its arguments, the "different product" this ruling
refused. That is read from the launcher's text — rc14's image read as data, and inert images built with the unpatched
generator — and not observed: nothing was started, and no renderer's sandbox state was measured.

ESC-11's choice of runtime stands: the static runtime, which needs no `libfuse.so.2`. What changes is the launcher.
Since this date a version-bound patch (`patches/app-builder-lib@26.18.0.patch`) makes the generator write one that
never disables the sandbox: no probe, no added switch, a start carrying a switch Chromium defines to disable a sandbox
refused, any other start made with its arguments unchanged — so where no sandbox is usable Chromium refuses to start,
and nothing retries without it. The build hook and `linux-acceptance-proof` read the packaged image and refuse any
other launcher. Whether `REQ-STARTUP-024` holds on its unmodified baseline under that launcher is ADR-0066's AC-1,
owed: the readings of 2026-11-17 were taken with the old one.

*2026-12-16 — [first launch with the patched generator](../../spikes/linux-appimage-acceptance.md).*
Chromium refused the AppImage in an Ubuntu 24.04.5 VM under the default user-namespace restriction.
The installed Debian package started there. Its per-executable profile does not cover the portable
image. Changing the FUSE runtime would not address the observed refusal. ADR-0066's owner decision
remains open.
