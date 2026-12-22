## Isolated Linux proof runs give different results at the same head

Observed on 2026-12-20 UTC while integrating PRs. A retry alone establishes no cause.

- [#225 onboarding](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/50688921518/job/156411666671) saw a key field after switching sign-in methods. The same head passed on retry.
- [#227 questions](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/50692144137/job/156424025167) measured 2153 ms for the trailer. The same head passed on retry.
- [#226 Git](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/50692142244/job/156422171672) lost the render frame while measuring a bound row. Git passed on retry, but [resilience](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/50692142244/job/156429276547) then timed out waiting 15 seconds for the alpha option in override. The same timeout occurred on [#227](https://github.com/Concrete-Dynamics/Rotaris/actions/runs/50679267153/job/156380911813) at d60a9fde4. Its focused override run passed locally at that head.

## Specs

Proof reliability. The observations do not establish which failures reflect product behaviour.

## Relevant files

- apps/desktop/scripts/onboarding-proof.mjs and questions-proof.mjs check the sign-in flow and trailer.
- apps/desktop/scripts/git-proof.mjs and resilience-proof.mjs measure the row and select the override.
