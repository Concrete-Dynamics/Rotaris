## A proof launch dies on a Wayland shell, because the harness moves XDG_RUNTIME_DIR and keeps WAYLAND_DISPLAY

`proofIsolationEnv` (`apps/desktop/scripts/lib/harness.mjs:364`) sets `XDG_RUNTIME_DIR` to a short directory under the
system temporary directory — its docstring says why: the single-instance claim's unix socket path is capped at 108 bytes
(`apps/desktop/scripts/lib/harness.mjs:307`) — and inherits the operator's other variables. On a Wayland desktop session,
which exports `WAYLAND_DISPLAY`, the launched Electron resolves the compositor socket as
`$XDG_RUNTIME_DIR/<WAYLAND_DISPLAY>` — now that scratch directory, where no such socket exists — selects the Wayland ozone
backend and exits before any JavaScript runs:

```
[111858:1108/142118.421752:ERROR:ui/ozone/platform/wayland/host/wayland_connection.cc:210] Failed to connect to Wayland display: No such file or directory (2)
[111858:1108/142118.421799:ERROR:ui/ozone/platform/wayland/ozone_platform_wayland.cc:288] Failed to initialize Wayland platform
[111858:1108/142118.421831:ERROR:ui/aura/env.cc:253] The platform failed to initialize.  Exiting.
```

The proof then reports a red that reads as a product defect — `pnpm init-proof` said
`Error: background exited 1; see background.log` at the first launch, at 2026-11-08T13:21:18Z. Measured 2026-11-08 on the Linux host (GNOME/Wayland, `WAYLAND_DISPLAY=wayland-0`,
`XDG_SESSION_TYPE=wayland`, socket at `/run/user/1000/wayland-0` present and readable): `pnpm init-proof` died that way,
and the same command with `env -u WAYLAND_DISPLAY -u XDG_SESSION_TYPE pnpm init-proof` painted its windows and wrote its
scenario screenshots. The owner's own `pnpm app:drive start` at 2026-11-08T13:18:12Z launched from a shell without those
variables and painted, so the trap is the shell's variables, not the machine or the application.

`pnpm preflight` does not see it: its display check probes the X11 `DISPLAY=:0` and passes while every window the proof
would launch dies. `pnpm app:drive` shares the environment through `apps/desktop/scripts/lib/driver.mjs:163`.

## Specs

None: a proof-harness defect. Its consequence is the rule the proof registry states — a red is read as the product's until
the harness is shown to be wrong ([the registry](../proofs/README.md)) — and here the harness is what is wrong.

## Relevant files

- `apps/desktop/scripts/lib/harness.mjs`: `proofIsolationEnv`, the `XDG_RUNTIME_DIR` entry and its docstring.
- `apps/desktop/scripts/lib/driver.mjs:163`: the same environment for `pnpm app:drive`.
- `apps/desktop/scripts/lib/proof-isolation.test.ts`: the cases that pin that object.
- `.proof/init-proof/background.log`: the crash as the proof recorded it (2026-11-08T13:21:18Z).
