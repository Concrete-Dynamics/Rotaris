[Product directives](../directives.md) › PD-SHELL-019

<a id="pd-shell-019"></a>

### PD-SHELL-019 — "New session" opens no dialog; the next message starts the session

**2026-12-22.** [PD-GIT-007](pd-git-007.md#pd-git-007) starts every new session of a Git project in a worktree; `/new worktree [branch]` of clause 2 still names its branch.
The forced worktree of clause 2 and its informational notice are gone with it.

1. **No dialog.** "New session" — the sidebar's control, the Overview's, `/new` and the transient offer of PD-WORKSPACE-001 —
   opens nothing. It releases the session the window follows, empties the composer, shows Workspace and focuses the
   composer; the next message starts a new session in the window's workspace. The run before it carries on in the
   background (REQ-MONITOR-249/252). Nothing the dialog offered is asked anywhere else at that moment.
2. **What each choice became.** The run-start mode is the composer's control and the settings' (REQ-ORCH-152, its two places
   now these two). The sandbox mode is the configured `runtime.sandbox_mode`; the facts REQ-SANDBOX-119 and REQ-SANDBOX-130
   put on the dialog stay on the settings surface. A worktree is forced at the start while another run shares the workspace's
   tree, as PD-GIT-001 already forces it, with its informational notice naming the branch; the person asks for one with
   `/new worktree [branch]`, which holds an isolated worktree on that branch, or on `rotaris/session/<id>` where none is named,
   for the next message's start. An existing worktree is entered by the entry agent (`enter_worktree`, PD-GIT-004); the
   desktop offers no folder chooser for it any more.
3. **No advisory is owed.** Every desktop start is made from a main window, which holds a presenter, so the run is attended
   at launch (REQ-TOOLS-053, REQ-SANDBOX-101) and the unattended advisory of REQ-TOOLS-192 and REQ-SANDBOX-107 is empty, as
   OQ-239 ruled for the dialog: with no launch surface, nothing is shown.

Where PD-GIT-001's second bullet and PD-SHELL-016 clause 2 speak of the start-session dialog, they read as this directive's
new session: the first has no dialog to lock, and the second's control starts the new session.

**As built.** `startNewSession` (`apps/desktop/src/renderer/main.tsx`) replaces the dialog's open and accept; `/new`'s argument
is read by `newSessionOptionsOf` (`packages/ui/src/slash/catalogue.ts`); the held choice is `LaunchChoices` in shell state,
now the isolation alone. `StartSessionDialog.tsx` and its three tests are deleted, with its rules in `shell.css`.

**Why, and what it costs.** The owner: "currently when the user presses a new session, he gets an akward popup propting him.
we need to remove this popup entirely." The four choices were each already made elsewhere or by default, and the dialog stood
between the press and the composer every time. What it costs: a person who wanted a worktree, an attach or a sandbox mode for
one session no longer finds them at the press — the worktree is `/new worktree` or the agent's, the attach is the agent's,
and the sandbox mode is the workspace's setting.

**Beside the directives that narrow the same requirements, in disjoint cases.** `PD-SHELL-002` narrows REQ-SHELL-125 to a
multi-session host; this one takes the dialog from the press it describes. `PD-GIT-001` narrows REQ-GIT-119 to the runs that
share the launch's tree; this one moves where that count is met from the dialog to the start alone. `PD-TOOLS-002` narrows
REQ-SANDBOX-107's advisory to its modes; this one removes the surface that showed it. `PD-ORCH-003` narrows REQ-ORCH-152's
`plan` gate; this one changes only where the mode is offered.

> **Supersedes:** REQ-GIT-118, REQ-GIT-158, REQ-SANDBOX-119
>
> **Narrows:** REQ-SHELL-125, REQ-SESSION-184, REQ-GIT-119, REQ-SANDBOX-107, REQ-SANDBOX-130, REQ-TOOLS-192, REQ-ORCH-152
>
> **Extends:** REQ-CHAT-031

*Asked by the owner on 2026-12-08 ([R-143](../requests.md#r-143)).*

> **First execution, 2026-12-08.** Built the day it was asked. **What was measured.** Typecheck; the slash catalogue's tests
> (`/new`'s three argument forms and its usage message); the UI, renderer and main suites with the dialog and its tests
> removed. **Not measured.** The built application (no proof was run here; the proofs that pressed the dialog's controls
> were rewritten to the new flow and owe a run), Windows and macOS.
