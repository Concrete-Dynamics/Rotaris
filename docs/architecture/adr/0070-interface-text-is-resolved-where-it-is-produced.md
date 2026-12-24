# ADR-0070 — Interface text comes from ICU catalogues and is resolved in the process that produces it

- **Status:** accepted, 2026-12-24 (implementer's; open to the owner)
- **Date:** 2026-12-24
- **Origin:** issue #192; [RQ-20261224-8NEC37](../../product/request-records/rq-20261224-8nec37.md)
- **Requirements:** [`PD-SHELL-024`](../../product/directives/pd-shell-024.md#pd-shell-024)

## Context

Some four thousand interface texts stood as English literals in `ui`, `ui-core`, `contracts`, the renderer and main. The
issue proposes one `t(key, params)` for renderer and main, and message ids in a notice's headline and detail, resolved
by the renderer.

## Decision

1. **One foundation package, `@rotaris/i18n`.** It holds the catalogues and `t`, `rich`, `formatNumber` and `formatDate`, and imports
   nothing of ours. Messages are ICU MessageFormat, formatted by `intl-messageformat`.
2. **Text is resolved where it is produced, and travels as text.** Main reads the language as each window does and hands over finished
   notices. This departs from the issue's proposal: ids on the wire would change every contract that carries a headline and
   the stored notices, and native dialogs need text in main anyway. The cost is that a raised notice keeps its language.
3. **Nothing holds a result.** A module constant would keep the first language, so constants are getters or functions, and a memoised
   value that holds text is made with `useWorded`. A window redraws by re-creating the elements of its root, which keeps
   every component's state.
4. **The run host and the workspace service are not told the language.** They write English, because the same text goes to a model, a
   log or the store. Their fixed phrases, and the provider layer's (an age, a cost label, how a run ended, a card's alert, a sign-in's
   answer), are put into the language where a surface draws them, by `packages/contracts/src/host-text.ts`; a phrase it does not
   know, such as a technical reason, is shown as it came. `tools/host-text.test.ts` runs the producers against it, so a rewording is red.
5. **`tools/check-catalogue.mjs` in `pnpm lint`** refuses an unknown or unused id, wrong parameters, a result at module scope and a text
   written into a drawing file.

## Consequences

- Adding a language is one JSON file and one row in `languages.ts`. The gate compares its placeholders with English's.
- A value the code compares, stores or logs is never a translated text; where one is both, the value stays English and
  is drawn through a map of words.
- The English catalogue is bundled wherever `@rotaris/contracts` is.

## Revisit if

A right-to-left language is wanted (only `dir` is set), or notices must follow a later change of language.
