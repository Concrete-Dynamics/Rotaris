## `platform-targets.mjs` still calls the AppRun's `--no-sandbox` fallback "the behaviour ESC-11 chose"

The comment above `toolsets: { appimage: '1.0.3' }` in the `linux-x86_64` target says the image's AppRun "adds the
switch only where `unshare -Ur true` fails — the behaviour ESC-11 chose". Since 2026-12-15 neither half holds: the
patched generator writes a launcher that never adds `--no-sandbox`, and ADR-0054 part 6's note of that date records
that the fallback was not what ESC-11 chose. The comment was left as it stands by the change that repaired the launcher
(RQ-20261215-F05A3Q) because a change to that file takes every packaging suite it configures, Windows and macOS
included, and a comment alone is not worth that run; it is owed by the next change that touches the file for a reason
of its own.

## Specs

- [ADR-0054, part 6](../architecture/adr/0054-packaging-artifacts-and-self-update/06-ruled-the-linux-artifacts-runtime-and-the.md),
  its note of 2026-12-15: the premise the comment repeats no longer holds.
- No requirement; a stale comment in packaging configuration.

## Relevant files

- `apps/desktop/scripts/lib/platform-targets.mjs` — the comment above `toolsets`.
- `docs/archive/defects/the-generated-apprun-disables-the-chromium-sandbox-on-an-unshare-probe.md` — the repaired
  note it should point at.
