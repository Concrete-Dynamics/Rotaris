# ADR-0056 — The build toolchain

- **Status:** proposed
- **Date:** 2026-08-31
- **Revised:** 2026-09-01. *History: [the revision of 2026-09-01](../../archive/architecture/adr/0056-history.md#revision-2026-09-01).*
- **Revised:** 2026-09-02. *History: [the revision of 2026-09-02](../../archive/architecture/adr/0056-history.md#revision-2026-09-02).*
- **Revised:** 2026-09-02, second time, against defect **D10**. *History: [the revision of 2026-09-02](../../archive/architecture/adr/0056-history.md#revision-2026-09-02-2).*
- **Origin:** UI (ADR-UI-15)
- **Depends on:** ADR-0001, ADR-0002, ADR-0020, ADR-0044, ADR-0053, ADR-0054, ADR-0058
- **Governed by:** `owner-decisions.md` SR-7, and the consequence for ADR-0058 recorded with ESC-21
- **Evidence:** `../spikes/packaged-first-paint.md` §1 for the two runtimes' versions

## Parts

Since 2026-10-26 the rest of this document is in [`0056-the-build-toolchain/`](0056-the-build-toolchain/), moved verbatim and in order so that one
part loads without the rest ([the document budget](../../README.md#the-document-budget)). Every anchor kept its text; a link to
one now names its part.

| Part | What it holds |
|---|---|
| [01](0056-the-build-toolchain/01-context.md) | Context |
| [02](0056-the-build-toolchain/02-alternatives-considered.md) | Alternatives considered; For the native modules — how the Electron interface is guaranteed rather than hoped for |
| [03](0056-the-build-toolchain/03-decision.md) | Decision; The native-module obligation — alternative N3, stated as five rules |
| [04](0056-the-build-toolchain/04-consequences-accepted.md) | Consequences accepted |
| [05](0056-the-build-toolchain/05-revisit-if.md) | Revisit if |
| [06](0056-the-build-toolchain/06-first-execution-2026-09-03-the-walking-skeleton.md) | First execution — 2026-09-03, the walking skeleton |
| [07](0056-the-build-toolchain/07-second-execution-2026-09-04-the-first-packaging.md) | Second execution — 2026-09-04, the first packaging, and IC-6 |
| [08](0056-the-build-toolchain/08-third-execution-2026-09-05-the-toolchains.md) | Third execution — 2026-09-05, the toolchain's fourth defect: the collector's `EMFILE` |
| [09](0056-the-build-toolchain/09-fourth-execution-2026-09-11-the-seams-stop.md) | Fourth execution — 2026-09-11, the seams stop shipping, and the build is made to say so |
| [10](0056-the-build-toolchain/10-the-electron-pin-moves-to-4430-2026-10-22-r-081.md) | The Electron pin moves to 44.3.0 — 2026-10-22 (R-081) |
| [11](0056-the-build-toolchain/11-the-electron-pin-moves-to-44100-2026-11-04-r-091.md) | The Electron pin moves to 44.10.0 — 2026-11-04 (R-091) |

*2026-11-17 — the load proof's Linux half (ADR-0066 AC-3) was executed on a Linux host: rules 1a and 4 passed on Linux binaries, and both of D10's counterfactuals were refused, `no-force` by rule 1a and `keep-prebuild` by rule 4 ([the spike report](../spikes/linux-appimage-acceptance.md)).*

*2026-12-15 — `keep-prebuild` was no longer refused: better-sqlite3 13.2.0's loader opens `build/Debug`, then `build/Release`, before `prebuilds/` (13.0.3 opened `prebuilds/` first), so a prebuild kept in `prebuilds/` is never the file rule 4 sees. Rule 4 is unchanged; the counterfactual now also puts the prebuild where the installed loader looks first, and the run is owed again ([ADR-0066's note of this date](0066-the-linux-artifact-is-built-on-a-developer-host.md)).*
