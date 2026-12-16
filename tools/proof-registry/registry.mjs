/**
 * The proof registry — one machine-readable record per proof entry, and the source of the human index.
 *
 * `AGENTS.md` keeps the proof *rules*: a proof launches the **built** application against a scratch profile and
 * measures a mechanism in the product; run the whole suite a part touches, not the one script named after it; and a
 * red is a defect of the product until the harness is shown to be wrong. This registry answers *which* proof covers
 * what, so an agent can plan verification without reading forty script headers: the area an entry belongs to, the
 * neighbouring proofs that share a mechanism with it, what it needs beyond the standard harness (a built
 * application, a scratch profile and a display), the hosts it runs to its end on with the per-host clauses
 * beside them, and the flags a runner passes it.
 *
 * It renders `docs/proofs/README.md` — the human index — through `node tools/proof-registry/generate.mjs --write`,
 * which `pnpm proofs:index` runs and `pnpm lint` re-checks. The full record of what an entry measures, the part
 * that grows as the work lands, is the document its id names under `docs/proofs/`; a summary here is one line and
 * never the whole story.
 *
 * The guard beside this file (`registry.test.ts`) holds the registry to the tree: every `*-proof.mjs`,
 * `live-run`, `ui-audit` and `ui-review` script has exactly one record and no record names a script that is not
 * there; every id is the pnpm script that runs it; every record opens with its id; every neighbour resolves and
 * the relation is symmetric; every recorded flag is one the script reads, and every flag the script reads from
 * its own argv (`flags.mjs`) is recorded, so a flag cannot hide in the script or dangle in the column. The
 * rendered index's freshness is `pnpm lint`'s check (`generate.mjs --check`), not the guard's.
 *
 * Entry fields:
 *   id             the pnpm script name, the script's basename and the record's basename
 *   area           one of `AREAS`, the grouping the index renders
 *   summary        one line: what the proof measures
 *   neighbours     ids of the proofs sharing a mechanism with this one, and therefore most likely to break with it
 *   requires       what it needs beyond the standard harness (usually nothing)
 *   platforms      the hosts it runs to its end on
 *   platformNotes  per-host clauses: a check asserted on one host, a reading cold on one platform only
 *   flags          the flags a runner may pass it, in the shell-shaped form the index prints
 *   manual         optional: why the entry is never scheduled or run by a plan or by `pnpm proofs:run` (it spends
 *                  money or needs an owner's decision); the planner's `NEVER_AUTOMATIC` and the runner's refusal both
 *                  read this one field
 *   smoke          optional: the scenarios of this entry `pnpm proofs:run --smoke` runs as the fast readiness check
 *                  of the built desktop app; the entry's script must read `--only` and name each one
 *   exclusive      optional: why the entry rewrites the tree it runs in, so `pnpm proofs:run` never runs it beside
 *                  another proof: it runs last, alone, once (`EXCLUSIVE` below)
 *
 * The planner's grouping of proofs into the suites a path takes whole (`PLAN_GROUPS` below) lives here too, beside the
 * records it groups, so `tools/verify-plan/map.mjs` holds paths and titles only and no proof id is written twice.
 */

export const AREAS = [
  'The run',
  'Tools',
  'Configuration and startup',
  'Surfaces',
  'Requirements',
  'The record itself',
  'Whole product',
];

/** The hosts a proof runs on: the three `process.platform` identifiers the suite recognises. */
export const HOSTS = ['win32', 'linux', 'darwin'];
const ALL_HOSTS = Object.freeze([...HOSTS]);

/**
 * @typedef {{
 *   id: string, area: string, summary: string, neighbours: string[], requires: string[],
 *   platforms: readonly string[], platformNotes: string[], flags: string[], manual?: string, smoke?: string[],
 *   exclusive?: string,
 * }} Proof
 */

/** @type {Proof[]} */
export const PROOFS = [
  // --- The run -------------------------------------------------------------------------------------------------
  {
    id: 'part-h-proof',
    area: 'The run',
    summary: 'the loop supervisor and `continue` (ADR-0059), and the plan correction around a plan left open',
    neighbours: ['part-j-proof', 'continuation-proof', 'plan-gate-proof', 'resilience-proof', 'compression-proof', 'mission-proof', 'todo-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'part-j-proof',
    area: 'The run',
    summary: 'the control channel: queued messages, steering, pause and resume, the message-limit pause, a close during a run, and two windows at once (PD-SHELL-009)',
    neighbours: ['part-h-proof', 'driver-proof', 'exit-trace-proof', 'notice-proof', 'approvals-proof', 'updater-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'continuation-proof',
    area: 'The run',
    summary: 'PD-ORCH-004 revisions 3 and 4: a child cut off while making progress leaves a continuation offer a later root takes up',
    neighbours: ['part-h-proof', 'resilience-proof', 'mission-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--only=<scenario>[,…]', '--skip-build'],
  },
  {
    id: 'plan-gate-proof',
    area: 'The run',
    summary: 'the plan gate held, edited and answered (ADR-0062)',
    neighbours: ['part-h-proof', 'mission-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'resilience-proof',
    area: 'The run',
    summary: 'the model ladder, the waits and the fallbacks, against scripted faults, and the recovery surfaces they raise',
    neighbours: ['part-h-proof', 'continuation-proof', 'compression-proof', 'mission-proof', 'notice-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--only=<scenario>[,…]', '--skip-build'],
  },
  {
    id: 'compression-proof',
    area: 'The run',
    summary: 'context compression and its timeline entries (ADR-0060), and the counts it reports',
    neighbours: ['part-h-proof', 'resilience-proof', 'mission-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'checkpoint-proof',
    area: 'The run',
    summary: 'the capture at iteration close through to the desktop restore (ADR-0039)',
    neighbours: ['sessions-proof', 'restore-kill-proof', 'git-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: ['its `hook-capture` launch reads a hook-written file on POSIX hosts (REQ-HOOKS-082)'],
    flags: ['--skip-build'],
  },
  {
    id: 'sessions-proof',
    area: 'The run',
    summary: 'the session browser\'s actions: repair, delete with ref cleanup, the exports',
    neighbours: ['checkpoint-proof', 'store-resolution-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'restore-kill-proof',
    area: 'The run',
    summary: 'ADR-0058\'s restore killed between its two renames, and the next open putting the displaced store back (OQ-266)',
    neighbours: ['checkpoint-proof', 'store-resolution-proof', 'workspace-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--trials=<n>'],
  },
  {
    id: 'store-resolution-proof',
    area: 'The run',
    summary: 'a store\'s place holding no store, and a store that fails its integrity check, resolved in Settings › Project — the refusal, the restore, the new store, the set-aside (OQ-281, OQ-477)',
    neighbours: ['sessions-proof', 'restore-kill-proof', 'workspace-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },

  // --- Tools ---------------------------------------------------------------------------------------------------
  {
    id: 'fetch-proof',
    area: 'Tools',
    summary: '`fetch` and its egress policy, read from saved configuration at every call',
    neighbours: ['terminal-stream-proof', 'mcp-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'edits-proof',
    area: 'Tools',
    summary: 'the edit directives PD-TOOLS-014 to PD-TOOLS-020, on a CRLF, tab-indented fixture',
    neighbours: ['tool-shapes-proof', 'live-run'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'questions-proof',
    area: 'Tools',
    summary: '`ask_questions`, the trailer row, the stepper, the two control operations',
    neighbours: ['approvals-proof', 'transcript-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'approvals-proof',
    area: 'Tools',
    summary: 'approval waits through real dialogs under `ask`, the away and session rules included (PD-TOOLS-004/005/011)',
    neighbours: ['questions-proof', 'part-j-proof', 'acp-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--only=<launch>[,…]', '--skip-build'],
  },
  {
    id: 'todo-proof',
    area: 'Tools',
    summary: 'the todo source priority, write-through edits, the pane',
    neighbours: ['mission-proof', 'delegation-proof', 'part-h-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: [],
  },
  {
    id: 'attachments-proof',
    area: 'Tools',
    summary: 'content validation, ceilings, the capability gate, durable metadata',
    neighbours: ['artifacts-proof', 'transcript-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: [],
  },
  {
    id: 'artifacts-proof',
    area: 'Tools',
    summary: 'the session artifact store, the Artifacts tab, the inspector',
    neighbours: ['library-proof', 'retrospective-proof', 'attachments-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'mcp-proof',
    area: 'Tools',
    summary: 'MCP declared three ways, against a real fixture server (ADR-0033/0034)',
    neighbours: ['fetch-proof', 'injection-proof', 'code-intel-proof', 'skills-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: ['its `.cmd`-runner check (REQ-MCP-113) is asserted on win32 only and stated not applicable elsewhere; the rest of the launch is measured on every platform'],
    flags: ['--skip-build'],
  },
  {
    id: 'code-intel-proof',
    area: 'Tools',
    summary: 'the bundled code-intelligence runtime and its manifest (ADR-0035)',
    neighbours: ['mcp-proof', 'injection-proof', 'init-proof', 'live-run'],
    requires: ['code-intelligence bundle'],
    platforms: ALL_HOSTS,
    platformNotes: ['its window sampler is Windows-only; elsewhere section 1 records the no-window check **not measured** with its reason (the instrument is missing, not the requirement)'],
    flags: ['--steps=<launch numbers or ranges>', '--keep', '--skip-build'],
  },
  {
    id: 'skills-proof',
    area: 'Tools',
    summary: 'portable skill discovery, with a scratch home and a scratch machine-wide root (ADR-0063)',
    neighbours: ['injection-proof', 'mcp-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: ['its scratch machine-wide root is exercised off Windows only (`ROTARIS_CAPTURE_SKILLS_MACHINE`)'],
    flags: ['--skip-build'],
  },
  {
    id: 'injection-proof',
    area: 'Tools',
    summary: 'workspace-context injection as the model port received it — order, the per-file switches, a worktree\'s execution root — and REQ-WORKSPACE-049\'s cold-cache p95',
    neighbours: ['mcp-proof', 'code-intel-proof', 'skills-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: ['the cold-cache latency reading is cold only on Linux; elsewhere it is labelled WARM and is not assessed against the bound'],
    flags: ['--skip-latency', '--latency-runs=<n>', '--skip-build'],
  },
  {
    id: 'sandbox-proof',
    area: 'Tools',
    summary: 'OS-level confinement (ADR-0022): the host\'s own verdict, the refusal path where no backend exists, and REQ-SANDBOX-127\'s effects where one does',
    neighbours: ['terminal-proof', 'terminal-stream-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: ['its effects (REQ-SANDBOX-127) run only where a backend exists — bwrap on Linux, Seatbelt on macOS; on win32 and on Linux without bwrap it proves the refusal path'],
    flags: ['--skip-build'],
  },
  {
    id: 'terminal-stream-proof',
    area: 'Tools',
    summary: 'the stream in the run host against a real PTY (ADR-0021), each command spelled in the host\'s shell',
    neighbours: ['terminal-proof', 'sandbox-proof', 'tool-shapes-proof', 'fetch-proof'],
    requires: ['a packaged build for `--packaged`'],
    platforms: ALL_HOSTS,
    platformNotes: ['its real-PTY section spells each command in the host\'s shell: PowerShell on Windows, the POSIX shell elsewhere (REQ-TOOLS-104)'],
    flags: ['--packaged'],
  },
  {
    id: 'tool-shapes-proof',
    area: 'Tools',
    summary: 'two shapes of a tool call the live run could not be sure to ask: a terminal call\'s hard cap, and `write_file` with no operation',
    neighbours: ['edits-proof', 'terminal-stream-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'delegation-proof',
    area: 'Tools',
    summary: 'three delegation features no built-app run had driven: follow-up, `delegates_to`, and swarm',
    neighbours: ['mission-proof', 'todo-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },

  // --- Configuration and startup -------------------------------------------------------------------------------
  {
    id: 'config-proof',
    area: 'Configuration and startup',
    summary: 'hand-authored, commented files surviving every write (ADR-0036/0037)',
    neighbours: ['settings-proof', 'notice-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'init-proof',
    area: 'Configuration and startup',
    summary: 'project initialization resolved once per workspace open (ADR-0064)',
    neighbours: ['workspace-proof', 'notice-proof', 'code-intel-proof'],
    requires: ['code-intelligence bundle'],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'workspace-proof',
    area: 'Configuration and startup',
    summary: 'reaching a project folder from inside the application: resolution, gates, switch, and the initialization run\'s lifecycle',
    neighbours: ['init-proof', 'notice-proof', 'store-resolution-proof', 'restore-kill-proof', 'exit-trace-proof', 'onboarding-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: ['scenario 8d kills the run host through `/proc` (Linux); scenarios 13b and 13c exercise the data and config directories off Windows and on Linux (REQ-STARTUP-145)'],
    flags: ['--skip-build'],
  },
  {
    id: 'settings-proof',
    area: 'Configuration and startup',
    summary: 'the Settings categories and the save bar, and the forms\' Unset and announcement behaviour',
    neighbours: ['config-proof', 'updater-proof', 'palette-proof', 'mode-reset-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'updater-proof',
    area: 'Configuration and startup',
    summary: 'the updater on the one path a development host can execute, a planted pending update left byte-for-byte, and the two artifact variables\' isolation',
    neighbours: ['settings-proof', 'part-j-proof', 'portable-proof', 'linux-acceptance-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: ['the check, download, apply and restart against a real artifact are owed to the next Windows package (a Windows x64 host, deferred with the pipeline under R-071; IC-3 binds Linux and macOS artifacts), so the unsaved-settings guard is unit-tested over fakes and no development-host launch reaches it'],
    flags: ['--skip-build'],
  },
  {
    id: 'linux-acceptance-proof',
    area: 'Configuration and startup',
    summary: 'the Linux artifact held to ADR-0066\'s acceptance criteria on the host it runs on — since PD-STARTUP-013 revision 2 the installed Debian package: the exact package the build made, installed by the package manager and verified against it, its entry started by an ordinary user over five independent launches (AC-1), first paint inside five seconds (AC-2), a second launch handed to the first (AC-4), and every launch\'s renderers sandboxed as /proc shows them with nothing running as root (a seccomp filter beyond the browser\'s, no_new_privs, a deeper PID namespace, no disabling switch; evidence, not a guarantee); the AppImage beside it read as data only, deferred on Ubuntu 24.04 and measured by `--appimage` elsewhere',
    neighbours: ['updater-proof', 'portable-proof'],
    requires: ['an installed Debian package `pnpm package` built on Linux, its `.deb` beside the build\'s `load-proof.json` under `apps/desktop/release/` (or `--deb=<path>`), installed by the package manager in an isolated machine first'],
    platforms: Object.freeze(['linux']),
    platformNotes: ['it installs nothing and refuses to run as root: CI\'s dispatched `package (linux-x86_64, development)` job installs the package on its hosted Ubuntu 24.04 runner first, never a developer\'s host', 'only Ubuntu 24.04 x86_64 discharges AC-1 for the installed package; with `--appimage`, only a host that never had the legacy FUSE library discharges it', 'AC-3 (the load proof and D10\'s counterfactuals) is `pnpm package`\'s own'],
    flags: ['--deb=<path>', '--deb-sha256=<hex>', '--appimage=<path>', '--out=<report.json>'],
  },
  {
    id: 'portable-proof',
    area: 'Configuration and startup',
    summary: 'the portable\'s launcher stub and its assembly (ADR-0054 P4, REQ-STARTUP-165): preparing, reusing, every damage redone, a new artifact, a race, a root that accepts no write, the built app painted through it twice, and its could-not-prepare warning on screen through the real stub',
    neighbours: ['updater-proof', 'linux-acceptance-proof'],
    requires: ['a Rust toolchain (`cargo`)'],
    platforms: Object.freeze(['linux', 'darwin']),
    platformNotes: ['Windows is not a host of this proof: there the artifact itself is assembled from win-unpacked and launched twice by `pnpm package` (step 3′, `release/load-proof.json`), and the stub exits after starting the application where on a POSIX host it waits for it'],
    flags: ['--only=mechanism|app', '--skip-build'],
  },
  {
    id: 'exit-trace-proof',
    area: 'Configuration and startup',
    summary: 'the exit trace\'s crash handlers in the built app (PD-MONITOR-002), the quit paths beside them, how a utility process ends on its own (R-091), a child lost or never ready (OQ-462), and a window that throws while it is drawn (R-091)',
    neighbours: ['part-j-proof', 'workspace-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },

  // --- Surfaces ------------------------------------------------------------------------------------------------
  {
    id: 'overview-proof',
    area: 'Surfaces',
    summary: 'the Overview painted from the run and the store',
    neighbours: ['transcript-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'transcript-proof',
    area: 'Surfaces',
    summary: 'the projection, the caches, the empty state (ADR-0045/0046), and REQ-CHAT-055\'s append comparison',
    neighbours: ['rows-proof', 'chat-controls-proof', 'attachments-proof', 'questions-proof', 'overview-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: ['stage 3c needs a window a window manager does not clamp; a host that clamps the window records the stage NOT ASKED in the verdict'],
    flags: ['--only=<stages>', '--skip-build'],
  },
  {
    id: 'rows-proof',
    area: 'Surfaces',
    summary: 'the one row renderer, in both of its surfaces at once',
    neighbours: ['transcript-proof', 'update-depth-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'update-depth-proof',
    area: 'Surfaces',
    summary: 'two children streaming long deliberations at once on the Workspace view, under the `pendingLanes` trap (live-run finding D8)',
    neighbours: ['rows-proof', 'mission-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'onboarding-proof',
    area: 'Configuration and startup',
    summary: 'the first-launch setup (PD-WORKSPACE-010): shown at a launch with no project, the chooser and the notice held back, the window replaced on a chosen folder, resumed after a relaunch, ended by Skip; the theme chosen in its project step, and no theme dialog after it or at any launch',
    neighbours: ['workspace-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'composer-proof',
    area: 'Surfaces',
    summary: 'the composer\'s chips, drafts, history recall and run header, and Stop run\'s own control',
    neighbours: ['slash-proof', 'chat-controls-proof', 'dictation-proof', 'mode-reset-proof', 'persona-chip-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'mode-reset-proof',
    area: 'Surfaces',
    summary: 'the permission-mode chip\'s arming survives the run start it precedes, with and without a Settings visit (REQ-TOOLS-077/071, REQ-CONFIG-262/288)',
    neighbours: ['composer-proof', 'settings-proof', 'chat-controls-proof', 'persona-chip-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'persona-chip-proof',
    area: 'Surfaces',
    summary: 'the composer\'s next-run chips name the configured default role at rest, so they do not jump to the running root\'s own persona (REQ-CHAT-006/009, REQ-CONFIG-063, REQ-MONITOR-057/058)',
    neighbours: ['composer-proof', 'mode-reset-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'slash-proof',
    area: 'Surfaces',
    summary: 'the composer\'s slash-command catalogue',
    neighbours: ['composer-proof', 'theme-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'chat-controls-proof',
    area: 'Surfaces',
    summary: 'manual compression, the transcript clear, the prompt-file commands',
    neighbours: ['transcript-proof', 'composer-proof', 'mode-reset-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'dictation-proof',
    area: 'Surfaces',
    summary: "the composer's microphone: refusals, the renderer's grants, a transcript at the caret, never a submission; and the endpoint's credential field (PD-CONFIG-010)",
    neighbours: ['composer-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'palette-proof',
    area: 'Surfaces',
    summary: 'one action vocabulary reaching the screen three ways',
    neighbours: ['settings-proof', 'notice-proof', 'mission-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: ['ADR-0048\'s host-input reading (`os-input.ps1`: a real Win32 click and keystrokes, and `IsWindowEnabled`) runs on win32 only; elsewhere its `results.json` states it not applicable and why, while the application\'s own `isEnabled` reading is still asserted'],
    flags: ['--only=<stages>[,…]', '--skip-build'],
  },
  {
    id: 'notice-proof',
    area: 'Surfaces',
    summary: 'the notice store and its chain (ADR-0049), the configuration faults it raises, and the actions it reaches',
    neighbours: ['part-j-proof', 'workspace-proof', 'palette-proof', 'config-proof', 'init-proof', 'resilience-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--only=<sections>', '--skip-build'],
  },
  {
    id: 'library-proof',
    area: 'Surfaces',
    summary: 'the Library shell and its Prompts tab',
    neighbours: ['artifacts-proof', 'retrospective-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'mission-proof',
    area: 'Surfaces',
    summary: 'the Overview\'s delegation graph and agent table (the Mission view\'s until PD-SHELL-015), the per-agent inspector, the persona windows, and the tags and clocks they draw',
    neighbours: ['part-h-proof', 'continuation-proof', 'resilience-proof', 'compression-proof', 'plan-gate-proof', 'todo-proof', 'delegation-proof', 'update-depth-proof', 'palette-proof', 'driver-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'git-proof',
    area: 'Surfaces',
    summary: 'the Git view, the worktrees, the PD-GIT-005 flow and its keyboard path, and the status strip\'s branch item; each launch is a scenario `--only` selects and `--list` names',
    neighbours: ['checkpoint-proof', 'requirements-runs-proof', 'layout-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--list', '--only=<scenario>[,…]', '--skip-build'],
    smoke: ['painted', 'isolated'],
  },
  {
    id: 'terminal-proof',
    area: 'Surfaces',
    summary: 'the terminal grid, the pop-out window, the transcript preview (ADR-0047)',
    neighbours: ['terminal-stream-proof', 'sandbox-proof', 'live-run'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: ['its live section spells the size probe, the motion command and the flood in the shell its harness reports (REQ-TOOLS-104)'],
    flags: ['--skip-tests'],
  },
  {
    id: 'improvements-proof',
    area: 'Surfaces',
    summary: 'the reviewed-improvement lifecycle end to end',
    neighbours: ['retrospective-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'retrospective-proof',
    area: 'Surfaces',
    summary: 'the retrospective pass, driven from its surfaces against the built app (PD-LIBRARY-002), and the post-run analysis beside it',
    neighbours: ['improvements-proof', 'library-proof', 'artifacts-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'theme-proof',
    area: 'Surfaces',
    summary: 'the themes and scales, rendered — plus counterfactuals that must stay red',
    neighbours: ['slash-proof', 'layout-proof', 'ui-audit'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--theme=<name>', '--scale=<n>', '--counterfactual=<name>', '--output=<dir>', '--skip-build'],
  },
  {
    id: 'layout-proof',
    area: 'Surfaces',
    summary: 'the Workspace view\'s grid, measured at the sizes the specification names',
    neighbours: ['theme-proof', 'git-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },

  // --- Requirements --------------------------------------------------------------------------------------------
  {
    id: 'requirements-proof',
    area: 'Requirements',
    summary: 'the delivery store and the board (ADR-0041)',
    neighbours: ['requirements-runs-proof', 'traceability-proof', 'directive-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'requirements-runs-proof',
    area: 'Requirements',
    summary: 'runs started from the board, against a real scratch repository',
    neighbours: ['requirements-proof', 'git-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: [],
  },
  {
    id: 'traceability-proof',
    area: 'Requirements',
    summary: 'the traceability engine, including spike 7\'s scale store (ADR-0040)',
    neighbours: ['requirements-proof', 'directive-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },

  // --- The record itself ---------------------------------------------------------------------------------------
  {
    id: 'directive-proof',
    area: 'The record itself',
    summary: 'that a directive\'s precedence over a requirement is machine-checked, not asserted in prose',
    neighbours: ['requirements-proof', 'traceability-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: [],
    exclusive: 'moves the directive register\'s entries aside for its fixtures and regenerates the symbols in the tree',
  },

  // --- Whole product -------------------------------------------------------------------------------------------
  {
    id: 'slice-proof',
    area: 'Whole product',
    summary: 'sign-in through the product and one run on a real model, on live-run\'s terms (R-068)',
    neighbours: ['live-run'],
    requires: ['a registered endpoint with a stored key'],
    platforms: ALL_HOSTS,
    platformNotes: [],
    manual: 'signs in and runs on a real model on live-run\'s terms (R-068)',
    flags: ['--endpoint=<name>', '--paste-key', '--from=<scenario>', '--resume', '--skip-build'],
  },
  {
    id: 'acp-proof',
    area: 'Whole product',
    summary: 'the ACP server mode (PD-MCP-006, ADR-0069) in the built app, driven by the official ACP client through `rotaris --acp` bridges: four worktree sessions and the fifth refused, isolation, a streamed turn whose approval the client answers, cancel, a gone client\'s approval answered in the desktop dialog, load and resume, stdout carrying only JSON-RPC',
    neighbours: ['driver-proof', 'approvals-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: ['A host whose kernel refuses Electron\'s namespace sandbox cannot run it (the defect note on preflight); CI\'s Linux runner can. The Windows bridge is unmeasured: the portable\'s launcher stub cannot carry a client\'s standard streams', 'macOS has no build to run it against (IC-3)'],
    flags: ['--skip-build'],
  },
  {
    id: 'driver-proof',
    area: 'Whole product',
    summary: 'the driver seam `pnpm app:drive` depends on, the web-contents guard refusing a page\'s navigation and window, and the command boundary answering a malformed, an oversized and a throwing command as values (R-091)',
    neighbours: ['part-j-proof', 'mission-proof', 'acp-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--skip-build'],
  },
  {
    id: 'ui-audit',
    area: 'Whole product',
    summary: 'what the browser built at every size',
    neighbours: ['ui-review', 'theme-proof'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--sizes=<w×h,…>', '--views=<n|id,…>', '--theme=<name>', '--output=<dir>', '--discard-critique', '--no-overlays', '--skip-build'],
  },
  {
    id: 'ui-review',
    area: 'Whole product',
    summary: 'the deterministic pack a report-only critic reads',
    neighbours: ['ui-audit'],
    requires: [],
    platforms: ALL_HOSTS,
    platformNotes: [],
    flags: ['--iteration=<n>', '--reshoot', '--validate=<path>'],
  },
  {
    id: 'live-run',
    area: 'Whole product',
    summary: 'the built product against a real endpoint and a real key — money; never automatic against a metered endpoint',
    neighbours: ['slice-proof', 'code-intel-proof', 'edits-proof', 'terminal-proof'],
    requires: ['code-intelligence bundle', 'a registered endpoint with a stored key'],
    platforms: ALL_HOSTS,
    platformNotes: [],
    manual: 'spends the owner\'s money against a metered endpoint; never automatic (AGENTS.md, "The live run")',
    flags: [
      // The run, as `USAGE` states it.
      '--confirm', '--help', '--endpoint=<name>', '--model=<id>', '--no-discover-model', '--base-url=<url>', '--only=<scenario>[,…]',
      '--budget=<usd>', '--max-tokens=<n>', '--max-iterations=<n>', '--duress-fixture=<path>', '--keep-runs=<n>',
      '--session-log-level=<lvl>', '--app-log-level=<lvl>', '--no-record-traffic', '--gui', '--keep', '--skip-build',
      // The endpoint registry's verbs.
      '--add-endpoint', '--endpoints', '--set-default=<name>', '--set-key', '--forget-key', '--remove-endpoint=<name>',
      // Registration's fields, passed with `--add-endpoint`.
      '--name=<name>', '--label=<text>', '--context=<tokens>', '--in-price=<usd>', '--out-price=<usd>', '--unmetered', '--default',
    ],
  },
];

/** The script a record names: uniform by construction, and checked by `registry.test.ts` against the tree. */
export const scriptPath = (/** @type {string} */ id) => `apps/desktop/scripts/${id}.mjs`;

/** The record document a proof's id names. */
export const recordPath = (/** @type {string} */ id) => `docs/proofs/${id}.md`;

/** The generated human index. */
export const INDEX_PATH = 'docs/proofs/README.md';

export const proofById = (/** @type {string} */ id) => PROOFS.find((proof) => proof.id === id);

/** The entries no plan schedules and no runner starts: `live-run` and `slice-proof` today, by their `manual` field. */
export const MANUAL_ONLY = Object.freeze(PROOFS.filter((proof) => proof.manual !== undefined).map((proof) => proof.id));

/** The readiness smoke: each entry with the scenarios of it `pnpm proofs:run --smoke` runs. */
export const SMOKE = Object.freeze(PROOFS.flatMap((proof) => (proof.smoke === undefined ? [] : [{ id: proof.id, only: proof.smoke }])));

/** The entries that rewrite the tree they run in, by their `exclusive` field: `pnpm proofs:run` runs each last, alone, once. */
export const EXCLUSIVE = Object.freeze(PROOFS.filter((proof) => proof.exclusive !== undefined).map((proof) => proof.id));

/**
 * The proof suites a path takes whole, by the planner's area id (`tools/verify-plan/map.mjs` names the paths, the titles
 * and the architecture views; this names the proofs). A proof may stand in several groups where it measures a mechanism
 * of each; none stands in a group for a path that does not reach its mechanism. `registry.test.ts` holds it to the
 * records: every `*-proof` entry that is not manual stands in at least one group, and no group names anything else.
 */
export const PLAN_GROUPS = Object.freeze({
  run: [
    'part-h-proof', 'part-j-proof', 'continuation-proof', 'plan-gate-proof',
    'resilience-proof', 'compression-proof', 'checkpoint-proof', 'sessions-proof',
    'restore-kill-proof', 'store-resolution-proof',
  ],
  tools: [
    'fetch-proof', 'edits-proof', 'questions-proof', 'approvals-proof', 'todo-proof',
    'attachments-proof', 'artifacts-proof', 'mcp-proof', 'code-intel-proof',
    'skills-proof', 'injection-proof', 'sandbox-proof', 'terminal-stream-proof',
    'tool-shapes-proof', 'delegation-proof',
  ],
  configStartup: [
    'config-proof', 'init-proof', 'workspace-proof', 'settings-proof', 'onboarding-proof',
    'updater-proof', 'exit-trace-proof', 'portable-proof', 'linux-acceptance-proof',
  ],
  transcript: ['transcript-proof', 'rows-proof', 'update-depth-proof'],
  composer: ['composer-proof', 'slash-proof', 'chat-controls-proof', 'dictation-proof', 'mode-reset-proof', 'persona-chip-proof'],
  palette: ['palette-proof'],
  notice: ['notice-proof'],
  library: ['library-proof', 'artifacts-proof', 'improvements-proof', 'retrospective-proof'],
  mission: ['mission-proof'],
  git: ['git-proof'],
  terminal: ['terminal-proof', 'terminal-stream-proof'],
  themeLayout: ['theme-proof', 'layout-proof'],
  overview: ['overview-proof'],
  requirements: ['requirements-proof', 'requirements-runs-proof', 'traceability-proof'],
  record: ['directive-proof'],
  driver: ['driver-proof'],
  // PD-MCP-006 / ADR-0069: the ACP surface — the bridge, the endpoint, the coordinator — measured through a real client.
  acp: ['acp-proof'],
  // The planner, this registry, the proof runner and CI's workflow: one real proof planned, built, launched and read by
  // the path that changed, whole (never a scenario selection). git-proof runs on every host with nothing beyond the
  // harness, so the pull request's Linux proof job can always run it.
  tooling: ['git-proof'],
  known: [],
});
