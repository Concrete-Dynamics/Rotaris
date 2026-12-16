## A proof host that refuses Electron's namespace sandbox passes preflight, and then no proof can launch the app

Found 2026-12-16 while building `acp-proof` (issue #193) on the Linux development host. The host's kernel restricts
unprivileged user namespaces (`/proc/sys/kernel/apparmor_restrict_unprivileged_userns` is `1`, Ubuntu 24.04's AppArmor
default) and has no AppArmor profile for `node_modules/electron/dist/electron`, so Chromium cannot use its namespace
sandbox; it falls back to the SUID helper, which a fresh worktree installs as an ordinary file, and every launch of the
built application aborts before any JavaScript runs:

`FATAL:sandbox/linux/suid/client/setuid_sandbox_host.cc:172] The SUID sandbox helper binary was found, but is not
configured correctly … chrome-sandbox is owned by root and has mode 4755.` (exit 133, `SIGTRAP`).

`pnpm preflight` reports the machine green all the same (node, git, Electron present, the build, `.proof/`, the display),
so a proof is launched and fails with that line in its log, read as a red of the product. The harness's `hostSwitches`
adds `--no-sandbox` only for root. CI is unaffected: its proof job runs on `ubuntu-22.04`, whose namespace sandbox works
(`.github/workflows/ci.yml`). `acp-proof`'s first runs on this host disabled Chromium's sandbox to get past it (a
`--no-chromium-sandbox` flag and `ELECTRON_DISABLE_SANDBOX=1`); they are diagnostics only, and the flag was removed the
same day: no proof disables the sandbox beyond the harness's rule for root.

## Specs

None contradicted. It is a gap in the verification tooling's machine check: `AGENTS.md` says a red from `pnpm preflight`
is the machine, not a proof result, and this machine's red is not reported there. Unrelated to the packaged application's
own sandbox on Ubuntu 24.04, which is other work (pull request #202).

## Relevant files

- `apps/desktop/scripts/preflight.mjs` — the machine check that does not test the sandbox.
- `apps/desktop/scripts/lib/harness.mjs` — `hostSwitches`, which adds `--no-sandbox` for root only.
- `apps/desktop/scripts/acp-proof.mjs` — its first runs here, diagnostics with the sandbox disabled.
