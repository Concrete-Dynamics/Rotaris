## Windows gate assumes symbolic link permission and OpenSSL raw-input signing support

On 2026-12-15, eight fixture tests failed with `EPERM` creating symbolic links, and the OpenSSL
comparison exited 1 with Git for Windows' OpenSSL 1.1.1. Running these four suites against the
unchanged `6d1c086de` sources on the same host reproduced all nine failures. The desktop proofs
do not check these prerequisites. This observation is separate from concurrent Git and PTY timeouts.

## Specs

None. These are local test prerequisites, not a change to product behavior or signing policy.

## Relevant files

- `apps/desktop/src/run-host/skills.test.ts` — linked skill fixture.
- `packages/workspace/src/adoption/shape.test.ts` and `survey.test.ts` — linked workspace fixtures.
- `tools/release-pipeline/signing.test.ts` — comparison with `openssl pkeyutl -sign -rawin`.
