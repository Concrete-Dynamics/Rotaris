[Product directives](../directives.md) › PD-WORKSPACE-012

<a id="pd-workspace-012"></a>

### PD-WORKSPACE-012 — the entry agent may ask for another folder as the workspace, and the user approves it

1. **The tool.** The public tool registry carries a twenty-third name, `switch_workspace`, declaring none of the three
   facets. It takes `path`, a folder that exists, absolute or relative to the agent's working root, and an optional
   `prompt`. It is joined to the declared set of the run's **entry agent** alone, whatever its persona's `tools:`
   names, and no delegated agent is offered it. REQ-TOOLS-006's narrowing controls bind it: `read_only` removes it, and
   a `tool_restrictions` list that binds the agent must name it. A run held at the plan gate is not offered it.
2. **What a call does.** The call changes nothing while the run goes on. Main checks that the folder exists and holds
   the change for the session. When that session's run ends `completed`, main carries it out as the title bar's own
   flow with the folder already named: REQ-SHELL-021's three gates for the window holding the session's workspace, the
   replacement of REQ-SHELL-017, the folder remembered as `workspace/lastOpened`. A window that already holds the
   folder is surfaced and none is replaced (REQ-STARTUP-163). Where no window holds the session's workspace any more, a
   window is added on PD-SHELL-001's route and none is replaced. A run that comes to rest any other way, a pause
   included, drops the change, and an `info` notice says the project stays as it is. A later call in the same run
   replaces an earlier one.
3. **The user always approves.** The permission decision for `switch_workspace` is `ask` in every mode, taken before
   the session approvals and the rules, so no preset, rule or session grant allows it. Where no one is there to ask it
   is `deny`. The approval is REQ-TOOLS-051's ordinary dialog, which shows the folder and the prompt; its "Approve for
   this session" approves this call and no later one.
4. **The work carries over by a prompt.** A session belongs to the store of the workspace it was started in, so the
   session and its conversation stay there. Where the call gave a `prompt`, main starts one ordinary session with it in
   the new workspace through the one start coordinator, and the window follows that session. Where it gave none, the
   folder is opened and no session starts.
5. **What is not changed.** No fence, confinement or permission rule is loosened. After the change the file tools are
   fenced to the new folder as they were to the old one, because the new workspace is an ordinary workspace: its own
   store, configuration, instruction files, skills and Git state. `allow_outside_workspace` keeps its meaning and its
   default. The inbound surface serves nothing new (`packages/contracts/src/inbound-ledger.ts`): a run an external
   caller started holds the tool like any other, and the person at the desktop is the one asked.

**As built.** `switchWorkspaceTool` (`packages/agent-tools/src/tools/switch-workspace.ts`), ruled in `policy.ts`
(`builtin:workspace-switch`) and joined in `createToolPort` (`apps/desktop/src/run-host/tools.ts`); the run host's ask
`workspace.agentSwitch`, answered `workspace.agentSwitchHeld` (`workspace-switch-port.ts`); main's coordinator
`apps/desktop/src/main/agent-workspace-switch.ts`, fed by the run host's `run.result`; `MainWindows.switchFrom`.

**Why, and what it costs.** The owner asked that "the main agent should have a tool to allow it to change the current
workspace", as Claude's own agents change the folder they work in. With PD-WORKSPACE-011 a window may stand on the
general workspace, and an agent asked there to work on a project had no way to reach it but terminal commands outside
every fence. The change waits for the run's end because a workspace's window, store, configuration and fence are one
unit that changes together, and REQ-SHELL-021's third gate already refuses a change of project under a live run; a
second root that moved under a running agent would be a second boundary to keep in step with the first. What it costs:
the conversation does not travel, so the agent must state the work in its prompt; the approval interrupts a run in
`autonomous` mode; and a run that keeps working after a successful call delays the change it asked for.

**Beside the directive that narrows the same requirement, in a disjoint case.** `PD-TOOLS-022` narrows REQ-TOOLS-002 for
`advisor`, which every agent may hold undeclared; this one for `switch_workspace`, which the entry agent alone holds.

> **Extends:** REQ-TOOLS-001, REQ-SHELL-021
>
> **Narrows:** REQ-TOOLS-002

*Asked by the owner on 2026-12-03 ([R-140](../requests.md#r-140)).*

> **First execution, 2026-12-03.** Built the day it was asked, on the unlanded branch of PD-WORKSPACE-011. **What was
> measured.** Unit tests in `agent-tools` (the executor, the ruling under all three presets, attended and not), in the run
> host (the entry agent holds the tool undeclared; a child, a read-only entry and a build with no port do not; the call is
> posted for approval in `autonomous` mode) and in main (the coordinator; `MainWindows.switchFrom`'s four routes). In the
> built application on Linux, driven with the scripted dialect on a private display: a session in `/tmp/drv/a` called the
> tool, the dialog named the rule `builtin:workspace-switch`, "Approve once" was pressed, main logged the hold, and at the
> run's end the window on `a` was replaced by one on `b`, where a session started from the prompt and the window followed
> it. **What it found.** The new window's focus of the session it had just been started raised "The session could not be
> loaded" although the session was on screen: `session.resume` raised the engine's `run-active` answer as an error
> (`docs/archive/defects/focusing-a-session-whose-run-is-live-raises-a-could-not-be-loaded-error-notice.md`, repaired here).
> **Not measured.** The proof suites `pnpm verify:plan` names; a call from a real model; Windows and macOS.

*Extended by [`PD-CONFIG-020`](pd-config-020.md#pd-config-020) clause 2, 2026-12-23: the session it starts runs on the asking session's run profile.*
