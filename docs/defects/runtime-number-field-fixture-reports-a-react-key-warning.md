## The Runtime number-field test reports a React key warning

Each of the three static renders in `number-field-retype.test.ts` reports a missing list key on children of
`ForwardRef(Select)` from `RuntimeSettings`. The assertions pass. Whether a complete application snapshot also
causes this warning is unverified.

## Specs

No observed requirement violation. The warning obscures the tests of REQ-CONFIG-322 and REQ-CONFIG-325.

## Relevant files

- `packages/ui/src/settings/number-field-retype.test.ts` constructs a partial configuration snapshot.
- `packages/ui/src/settings/ConfigSettings.tsx` maps the Runtime select options.
