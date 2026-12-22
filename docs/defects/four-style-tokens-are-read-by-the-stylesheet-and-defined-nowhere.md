## Four style tokens are read by the stylesheet and defined nowhere

`packages/ui/src/shell.css` reads `--rt-surface-3` (three rules), `--rt-text-lg` (two), `--rt-text-primary` (one) and
`--rt-warning-300` (one) with no fallback, and no theme defines them. A declaration that reads an undefined custom
property is invalid at computed-value time, so each falls back to the inherited or initial value: the three backgrounds are
transparent, the two sizes and the two colours are their parent's. Nothing fails, so the rules look written and do nothing.

Found on 2026-12-22 while building the notification bell: a new token had landed in a comment instead of the token table,
the panel drew at 667 px in place of 440 px, and typecheck, lint and tests were green. The scan written for that repair
found these four, which are on `main` as well. Not repaired here: which defined token each one meant is a design question.

## Specs

`docs/design/README.md` and `AGENTS.md` ("Use named tokens"): a surface is drawn from the theme's named tokens.

## Relevant files

- `packages/ui/src/shell.css` — the seven declarations (`.proposal-dialog__warning`, `.req-survey__lead`, `.btw__head > .ph`,
  `.git-flow__tile-value`, and three `background: var(--rt-surface-3)`).
- `packages/contracts/src/theme/themes.ts` — the token table that defines none of the four.
- `packages/ui/src/layout-regression.test.ts` — pins the four as the whole known list; the repair empties it.
