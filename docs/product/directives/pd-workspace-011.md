[Product directives](../directives.md) › PD-WORKSPACE-011

<a id="pd-workspace-011"></a>

### PD-WORKSPACE-011 — a launch with no folder opens on the product's own general workspace

1. **The general workspace.** The product SHALL keep one folder of its own for work that belongs to no project:
   `general-workspace` under the machine-local per-user data directory of REQ-STARTUP-145. It is made when the application
   starts, and again before a window is built for it. It is an ordinary workspace in every other respect: its store, its
   `.rotaris` state, its sessions and its configuration are a workspace's.
2. **When a launch opens on it.** REQ-SHELL-010 (c), REQ-STARTUP-041 (c) and REQ-WORKSPACE-007's fallback SHALL be the general
   workspace, where they named the directory the application process started in. Clauses (a) and (b) stand, the stale
   remembered value is still left alone, and the first-launch chooser or the setup is owed as before.
3. **Asked for by name.** The window's action vocabulary carries a shortcut-less entry, "Work without a project". It runs
   REQ-SHELL-021's flow with the general workspace as the chosen folder and no chooser: the three gates, the window that
   already holds it surfaced, the replacement of REQ-SHELL-017. Taken this way, or by the setup's "Continue without a
   project", it is remembered as `workspace/lastOpened`, so the next launch reopens it under clause (b) with no chooser.
   A window already on it only remembers it and asks no gate.
4. **What the chrome says.** While a window stands on the general workspace, the title-bar chip and the status strip's
   path link read "No project" where they drew the path, and the chip's tooltip and accessible description say that
   Rotaris is working in its own folder for work on this computer. The absolute path stays in the accessible description
   and in everything handed to the platform (REQ-WORKSPACE-149 rule 1's terms); the link still opens the folder. A chooser
   opened from such a window starts at the user's home directory.
5. **The setup.** PD-WORKSPACE-010's project step offers a third answer, "Continue without a project", beside the chooser.
   The folder the application started in is still offered first where it holds a Git repository; it is read from the
   launch, since the window no longer stands on it. With no project the setup proposes `ask`, where clause 5 of that
   directive proposes `autonomous`; the three modes may still be chosen.
6. **Setup work in a folder without a Git repository.** Where a workspace's folder holds no Git repository, the open SHALL
   start no background initialization task (REQ-WORKSPACE-083). The task stays pending, the Project section offers
   "Initialize Project…" (REQ-WORKSPACE-113), and the window is fully usable without it. This binds every such folder, the
   general workspace among them.
7. **What is not changed.** No permission, fence or confinement rule is loosened for the general workspace.
   `allow_outside_workspace` keeps its default, so the file tools read and write inside the folder only, and a terminal
   command reaches what PD-WORKSPACE-009 says it reaches, under the permission mode's own decision. The inbound surface
   serves nothing new (`packages/contracts/src/inbound-ledger.ts`).

**As built.** `dataLayout(...).generalWorkspace` (`packages/platform/src/dirs.ts`); `MainWindows.resolveStartup`, `isGeneral`,
`startedIn`, and the `general` option of `choose` and `chooseForSetup` (`apps/desktop/src/main/main-windows.ts`); the
`general` flag of `workspace.choose`, `onboarding.chooseProject` and `shell.hello`'s reply; `holdsRepository` in
`apps/desktop/src/main/initialization.ts`; `NO_PROJECT_LABEL` in `packages/ui/src/workspace-label.ts`, drawn by
`WorkspaceChip.tsx`, the strip and `FirstRunSetup.tsx`; the palette entry `workspace.openGeneral`.

**Why, and what it costs.** The owner asked that Rotaris "may launch without a workspace folder explicitly", with "a custom
folder from rotaris" as the base, for "work on the computer like cleanup or installing apps". The directory a desktop
application is started in is an accident of the launcher: the installation directory, the home directory, or a checkout,
which a launch then wrote its `.rotaris` state into and indexed (two archived defects record proofs doing exactly that to
this repository). Clause 6 answers the owner's report of the same day: in a folder without a Git repository the Project
section read "Initializing…" without end, because the indexing has no ignore rules there and runs to its 1800 s budget.
What it costs: a terminal launch inside a repository no longer opens that repository by itself (the setup still offers
it, and a launch that names the folder opens it); code intelligence is absent in a folder without a repository until the
user asks for it; and the general workspace is a real folder agents can fill, which nothing clears. Machine work is done
by terminal commands, which no fence bounds, so the mode is the control: the setup proposes `ask`, and a user who picks
`autonomous` there has agents running commands on the computer unasked.

**Beside the directives that narrow the same requirements, in disjoint cases.** `PD-WORKSPACE-010` narrows
REQ-WORKSPACE-007 in whether a chooser is scheduled while the setup is owed; this one in which folder the launch opens on.
`PD-WORKSPACE-007` narrows REQ-WORKSPACE-019 in what a failed opening of the folder reports; this one in the label the link
draws.

> **Narrows:** REQ-SHELL-010, REQ-STARTUP-041, REQ-WORKSPACE-007, REQ-WORKSPACE-083, REQ-WORKSPACE-017, REQ-WORKSPACE-019
>
> **Extends:** REQ-SHELL-048

*Asked by the owner on 2026-12-02 ([R-139](../requests.md#r-139)).*

> **First execution, 2026-12-02.** Built the day it was asked. **What was measured.** In the built application on Linux,
> through the driver: a launch with no folder and nothing remembered opened `<data>/general-workspace` and never its
> working directory, with the chooser deferred as before (`workspace-proof`, 63 of 64 checks); the setup's "Continue
> without a project" went on to the model step with no chooser, the folder was remembered, the chip read "No project"
> with the path in its description, and the open logged that the setup waits for Initialize Project (`onboarding-proof`,
> 27 of 27). The Project section then read "Initialize Project… Not run yet: Code intelligence project setup."
> **What it found.** Three proofs asserted the working directory as what a launch opens, and two followed a background
> setup from the open of a folder with no repository; they assert the directive now. `workspace-proof`'s one red is its
> chip-click check, which waits 900 ms for a chooser that opened 910 ms after the press on this host: the harness's
> timing. `updater-proof`'s no-folder launch opened the general workspace (21 of 24; its three reds are its scripted
> terminal run, which the first-launch theme dialog stood over on this host's fresh profile). **Not run to an end:**
> `init-proof` (it needs the code-intelligence bundle, absent on this host), `palette-proof` (the same theme dialog over
> its capture) and `settings-proof` (its build identifier could not be read by the host's unprivileged user).
