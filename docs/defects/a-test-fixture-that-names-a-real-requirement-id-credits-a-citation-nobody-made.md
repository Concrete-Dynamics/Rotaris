## A test fixture that names a real requirement id credits a citation nobody made

Two gates in `pnpm lint` read a source file's **text**, not what it does, and for a fixture they pull in opposite
directions. Neither reading is wrong; together they make a fixture that spells a requirement identifier impossible.

`tools/requirement-coverage/coverage.mjs` decides what cites a requirement by reading **every identifier written in a
tracked file** under `packages/`, `apps/` or `tools/`. It has no notion of a string literal, a comment, a fixture or an
example: an identifier in a heredoc is as much a citation as one in a comment above the function that implements it. Its
own directory is the single exemption (`SKIPPED`: `tools/requirement-coverage/`), which is why this has not been seen
from inside it.

`rotaris/requirement-citations-resolve` (`tools/eslint-rules/index.js`) fails the same text from the other side: an
identifier `pnpm symbols` does not define — a made-up one, or one typed with a fourth digit — is an error, "Correct it
to the identifier meant, or remove it".

So a test that pins a document rule with a fixture built from real requirement ids marks those requirements cited, at
the same time as a fixture built from invented ones fails the lint. The coverage ratchet's failure reads as the
opposite of what happened:

- a requirement that had a genuine citation somewhere and lost it looks fine, because the fixture now carries one;
- a requirement the fixture names that was cited nowhere rises above the baseline's floor, and the gate reports a
  domain whose uncited count went **down** as a failure — `ORCH: 31 cited nowhere, baseline 32; cited now:
  REQ-ORCH-003` — with the only advice being `--write-baseline`, which would enshrine the false citation as the truth.

Met on 2026-11-30, writing `tools/check-note-blocks.test.ts` and its gate. Fixtures built from `REQ-ORCH-070`,
`REQ-ORCH-071`, `REQ-ORCH-003`, `REQ-ORCH-150`, `REQ-MONITOR-038` and `REQ-MONITOR-039` — chosen because they are real
requirements about the note-and-blank-line shape, which is exactly what made them wrong — failed the ratchet. Replacing
them with `REQ-ZZZ-nnn`, a domain no specification holds, fixed the ratchet and failed the lint instead: *17 problems,
every one `cites REQ-ZZZ-nnn, which docs/spec/ does not define`*. The file's own **commentary** explaining the problem
credits citations the same way, and had to lose the identifiers too.

**Repaired** in the same change, by a rule rather than a rewrite: **the two tool files spell no requirement identifier,
and the identifiers are assembled where a fixture needs one** (`ids(domain, n)` — a template literal, which neither gate
reads). The domain is `ZZZ`, so a reader who meets one in a failure message is not misled; the real identifiers are named
once, here, in a file neither gate reads.

## The general shape

**A gate that reads prose for identifiers cannot tell a citation from a mention, and a fixture is a mention.** The same
sharp edge stands under any fixture that borrows a real identifier to look plausible — a store test, a proof script, a
requirement-shaped example in a tool — and the two gates between them leave no literal available. What avoids it:

- a fixture assembles its identifier at run time, or names a domain no specification holds, and says why in one line;
- prose describing which requirement a change touched names the **file and section**, and spells an identifier only
  where the code genuinely implements it — the traceability `AGENTS.md` asks for, which a comment merely about one is
  not;
- when the ratchet reports a domain whose uncited count *fell* while the diff added no implementation, the first
  question is whether the diff **mentions** an identifier rather than cites it.

Neither tool is defective: each states its rule and applies it. What is defective is a change that puts an identifier
where a gate reads it and does not mean it — which is why this note is filed rather than either rule changed.

## Specs

- None. No requirement governs how the repository's own gates read a fixture; the failure is `AGENTS.md`'s
  traceability rule (implementation work cites the requirement ids it satisfies) being made to say more than it means.
- `R-092` / ReqToCode §3.7 — the coverage ratchet, the mechanism that surfaced it.

## Relevant files

- `tools/requirement-coverage/coverage.mjs` — `citationsIn`, and `SKIPPED` (the exemption its own directory has and no
  other does).
- `tools/eslint-rules/index.js` — `citationFindings`, the `undefined` branch, and the rule's message.
- `tools/check-note-blocks.mjs`, `tools/check-note-blocks.test.ts` — the change it was met in: no identifier spelled,
  fixtures assembled by `ids()`.
- `tools/requirement-coverage/baseline.json` — the floor that must not be lowered to hide a false citation.
