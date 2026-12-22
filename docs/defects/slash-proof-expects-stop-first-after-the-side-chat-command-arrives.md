## Slash proof expects stop first after the side chat command arrives

On #224 at 6384d4c3c, the [Linux job](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/50674220757/job/156365061053) read btw at highlighted index zero. The proof expected stop there and did not reach its remaining checks.

## Specs

PD-CHAT-020 adds the side chat command. Check the command order against the catalogue and its governing requirements before changing the assertion.

## Relevant files

- [Slash proof](../../apps/desktop/scripts/slash-proof.mjs#L294) checks the first selected command.
- [Catalogue](../../packages/ui/src/slash/catalogue.ts) declares commands.
