## PC crash reported during PR verification

The owner reports a PC crash associated with the last verifier session for PR #220 on 2026-12-20 (head `9c3e0319063d`). The verifier reported running `gh` queries and `pnpm worktree:land --pr 220` with Node 24.18.0. The landing command reported “not ready” because fetching the test merge failed; separately, the GitHub API returned PR metadata.

The exact trigger, the order of those operations relative to the crash, and the cause are unknown. No command is implicated, and there is no evidence linking the crash to the earlier PTY failures. Investigation is deferred at the owner's request. Do not retry on the owner's PC.

## Specs

No specification violation has been established.

## Relevant files

No source file has been implicated. The verifier's account is in the session artifact `pr-220-und-status-best-tigen` (`art_MnSsFfz9`).
