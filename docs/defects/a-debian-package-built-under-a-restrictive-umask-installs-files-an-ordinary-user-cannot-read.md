## A Debian package built under a restrictive umask installs files an ordinary user cannot read

Found 2026-12-16 while reading, as data and without installing it, `Rotaris-0.1.0rc14-linux-x86_64.deb` that a build on
a developer's host had left in a sibling worktree (`dpkg-deb -c`). The package carries `./opt/Rotaris/` with mode
`drwx------`, and `./usr/share/applications/rotaris.desktop` and `./opt/Rotaris/resources/apparmor-profile` with
`-rw-------`, all owned by root. Installed, that tree would let no ordinary user start `/opt/Rotaris/rotaris` and no
desktop read the entry. The build's own files beside it (`linux-unpacked/` `0700`, the `.deb` and `load-proof.json`
`0600`) show the build ran under a umask of `077`; the shell of that host reads `0002`, so the restrictive mask came from
the process that ran the build. A CI build (umask `022`) is not known to be affected: no CI-built package has been
listed. The modes a package installs follow the build host's umask, and nothing in the build normalises a mode that is
too narrow (the hook normalises the world-writable modes of 2026-11-17 only).

Not reproduced by a CI build and not repaired. `linux-acceptance-proof` (since RQ-20261216-K5ETNZ) reads the installed
desktop entry as the invoking user and launches the installed executable, so an affected package fails it rather than
passing.

## Specs

`PD-STARTUP-013` (revision 2): on Ubuntu 24.04 the supported route is the installed Debian package, started from its
entry by an ordinary user; `REQ-STARTUP-024`'s desktop entry, which the package installs. A package whose tree an
ordinary user cannot read meets neither.

## Relevant files

- `apps/desktop/scripts/lib/platform-targets.mjs` — the `linux-x86_64` configuration electron-builder builds the package
  from.
- `apps/desktop/scripts/build-hooks.cjs` — the hooks that read and normalise the packed tree.
- `apps/desktop/scripts/lib/installed-package.mjs` — the acceptance's reading of the installed entry, which an affected
  package fails.
