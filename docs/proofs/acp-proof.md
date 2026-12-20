# `acp-proof`

What this proof measures and re-verifies. The [proof registry](README.md) carries its area, prerequisites,
platforms, flags and neighbours; the script is [`apps/desktop/scripts/acp-proof.mjs`](../../apps/desktop/scripts/acp-proof.mjs).

The ACP server mode ([`PD-MCP-006`](../product/directives/pd-mcp-006.md#pd-mcp-006),
[ADR-0069](../architecture/adr/0069-the-acp-stdio-bridge-to-the-running-instance.md)) in the **built** application, driven
by the **official** ACP client (`@agentclientprotocol/sdk`, the version `apps/desktop/package.json` pins) through
`rotaris --acp` and display-free Node bridges spawned as an agent host spawns them, against the scripted dialect — no provider, no key, no
network. One launch, one repository opened in the desktop and five worktrees of it: issue #193's host that opens one session
per worktree. Each check lands in `.proof/acp-proof/results.json`:

- ACP is off until switched on (`acp.status`), and a bridge then says how to switch it on; switching it on binds the
  endpoint and writes the owner-only endpoint record (`0600`);
- in raw JSON-RPC: a request before `initialize` is `-32600`, protocol version `0` is answered with version `1` (v1's negotiation; the client decides), an
  unknown method is `-32601`;
- `initialize` answers version 1 and the capabilities; a directory no open workspace holds is refused; a session offers the
  workspace's models and only the modes no more permissive than its configured one, and takes a model chosen among them;
- the Node bridge reads host rules and a later client sees those instructions in the replayed user message;
- four sessions in four worktrees, and a fifth — from the same connection or a second — refused at once, never queued;
- a second connection reaches none of the first's sessions: a prompt and a load answer `-32002`, its list is empty;
- a turn streams agent text and a `write_file` call, asks the client with the desktop's three answers, writes the file in
  that worktree once the client allows it, and ends `end_turn`;
- a cancel ends the open turn `cancelled`, and the next prompt in the same session ends `end_turn`;
- a bridge that goes while its approval waits leaves the approval at the desktop, whose own dialog's Approve once completes
  the write — the existing policy, unchanged;
- a later connection lists the surface's sessions, loads one with its history replayed before the answer, and resumes
  another without a replay and prompts it;
- the token is in no log and the endpoint is a private socket or pipe, never a port; every bridge wrote nothing but
  JSON-RPC to its standard output; switching ACP off removes the record.

Every launch keeps Chromium's sandbox. A host whose kernel refuses Electron's unprivileged namespace sandbox (Ubuntu
24.04's AppArmor default) cannot run the proof ([the defect note](../defects/a-proof-host-that-refuses-electrons-namespace-sandbox-passes-preflight.md));
CI's Linux runner can, and is where it is measured.

**First execution, 2026-12-16** (`feat/acp-server-193`, Linux, Xvfb): 23 of 23 checks passed; after the review's
repairs, 24 of 24 (the token check added). **Diagnostic only:** the development host refuses the namespace sandbox, so
every one of those runs launched the application and the bridges with Chromium's sandbox DISABLED (a
`--no-chromium-sandbox` flag, since removed, and `ELECTRON_DISABLE_SANDBOX=1`). They say nothing about the sandboxed
application; the measurement of record is CI's sandboxed Linux runner.
Not measured: Windows (the bridge's standard streams on a GUI-subsystem executable, and Electron's leading CRLF there), a
packaged binary, a real model, a run's question (kept at the desktop pending OQ-562; the scripted dialect asks none).
