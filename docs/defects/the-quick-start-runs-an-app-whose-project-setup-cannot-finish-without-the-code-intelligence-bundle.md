## The quick start runs an app whose project setup cannot finish without the code-intelligence bundle

`README.md`'s "Build from source" reaches `pnpm dev` after `pnpm install --prefer-offline` and names
`pnpm code-intel:bundle` only among the prerequisites for `pnpm notices`, `pnpm package` "and some proofs"
(README.md:166, README.md:172-173). In a tree that never ran it, the one initialization task the product registers
fails on every open of a project: `code-intelligence-setup`'s `create` reaches the sentinel, which finds no runtime,
writes to its standard error and exits 127
(`apps/desktop/src/main/sentinel.ts:99`, "rotaris: the bundled code-intelligence runtime is not present in this
installation (build it with pnpm code-intel:bundle)"). The task then records nothing (REQ-WORKSPACE-084), so the
workspace's `initialization:` section stays absent and the banner "Project setup did not finish: <folder>"
re-offers "Try again" on every open.

Seen 2026-11-08 on the Linux host, a checkout of main `ae5dbc0e` installed (node_modules, Electron present) and never
bundled. `.drive/app.log` of a `pnpm app:drive start`, verbatim:

```
[main 2026-11-08T13:18:14.171Z] info    initialization: running code-intelligence-setup for .../apps/desktop (background)
[main 2026-11-08T13:18:14.432Z] info    run host: mcp setup: create failed — exited with code 127; its last output: rotaris: the bundled code-intelligence runtime is not present in this installation (build it with pnpm code-intel:bundle) (256 ms)
[main 2026-11-08T13:18:14.433Z] info    initialization: code-intelligence-setup → failure — Code intelligence could not create this project's configuration: rotaris: the bundled code-intelligence runtime is not present in this installation (build it with pnpm code-intel:bundle)
[main 2026-11-08T13:18:14.433Z] info    diagnostics: notice #2 error "Project setup did not finish: desktop"
```

The workspace's `.rotaris/agents.yaml` holds no `initialization:` section after that run, and the window itself painted
normally: the failure is a background task's, and the application's first run reports nothing else.

The bundle is a git-ignored build artifact (`.gitignore:52`), so every fresh clone and every fresh worktree of the
repository meets this until someone runs `pnpm code-intel:bundle` there (4.7 s on a warm uv cache, 171.1 MiB, marker
`bundle.json`; `pnpm code-intel:bundle` removes it). Which repair is wanted — the quick start naming this step for the
application's own setup, a pre-open check that says so before the task fails, or `pnpm worktree:new` building the bundle
— is a decision, not taken here.

## Specs

None contradicts: REQ-WORKSPACE-084 (a failed task records nothing) and REQ-WORKSPACE-083/088 (the offer) are met as
written. What is missing is a build-tree prerequisite the quick start does not state for the application.

## Relevant files

- `README.md:156-173`: "Build from source" — the prerequisites and the two commands.
- `apps/desktop/src/main/sentinel.ts:99`: the message and the exit 127.
- `apps/desktop/scripts/code-intelligence/bundle.mjs`: the build step that produces the runtime.
- `apps/desktop/scripts/lib/code-intelligence-bundle.mjs`: the same consequence stated for the proofs.
- `.gitignore:52`: the bundle is never committed.
