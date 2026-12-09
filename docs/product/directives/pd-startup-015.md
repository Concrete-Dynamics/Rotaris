[Product directives](../directives.md) › PD-STARTUP-015

<a id="pd-startup-015"></a>

### PD-STARTUP-015 — a release is dispatched on `main` and runs to publication without a hand on it

**The directive.** A release SHALL be started by dispatching the release workflow on `main` with the tag as its input, of
REQ-STARTUP-027's grammar exactly; pushing a tag SHALL start nothing. Before any build the guard SHALL refuse, besides
what REQ-STARTUP-028 refuses, a dispatch on any ref other than `main` and a tag that already exists, each with the tag
named. The tag SHALL be created by the pipeline itself, at the commit every platform built, and only after the manifest is
signed and verified (REQ-STARTUP-032, REQ-STARTUP-167): a release that fails before that point creates no tag and costs
no version, and a tag once created is never moved. The signing key SHALL be reachable only from runs on `main`: the
`release` environment admits deployments from `main` alone and needs no person's approval.

The owner's ask for a release is the publication act. When the dispatch carries it (`publish`), the run SHALL publish
its draft after the draft's read-back, and a publication asked for and not made SHALL turn the overall status of
REQ-STARTUP-030 red. A draft left unpublished is published by dispatching the publication workflow on `main` alone.
Published, a release of the `prerelease` channel SHALL carry GitHub's prerelease flag only once a release of the
`stable` channel is published; until then it SHALL be published unflagged and marked latest. A `stable` release is never
flagged. The draft keeps its channel's flag as REQ-STARTUP-034 states.

The release gate's launch check on the gate machine (REQ-STARTUP-156's last member, O-6) is no precondition of such a
publication: it is run when the owner asks for it, and a release published without it says so in its report and in the
README's status section, as R-103 began. This case is disjoint from the narrowings of REQ-STARTUP-156 by
[`PD-STARTUP-001`](pd-startup-001.md#pd-startup-001) and [`PD-STARTUP-013`](pd-startup-013.md#pd-startup-013), which
name the platform keys the gate exercises: they decide what the launch check covers, this one when publication waits on it.

**What is unchanged.** The grammar and the refusal message of REQ-STARTUP-027, which still decide which tags may be
named (REQ-STARTUP-027 is narrowed in its one case, what starts a release), the guards of REQ-STARTUP-028, the
platforms, the manifest, the signature and its key record, the body, and every other member of REQ-STARTUP-156's set,
each decided inside the pipeline before anything is published. Who may start a release: an account with write access to
the repository, on the owner's ask (first-release-plan §6.1); an agent starts, publishes or retries none unasked.

**Why, and what it costs.** The owner, 2026-12-09: "i want it so that i can simply tell you to make a new release and
youll do it E2E without my intervention." ([R-145](../requests.md#r-145)). The agent's cloud host may neither push a
tag, nor approve an environment, nor edit a release (measured 2026-12-03 and 2026-12-09: each answers 403), and it may
dispatch a workflow; so every act moves onto GitHub's runners and the dispatch is the one the agent takes. Creating the
tag after signing answers v0.1.0rc11, whose tag was pushed and then built nothing. The publication flag follows the
owner's choice for every candidate since v0.1.0rc2 (R-103): the updater's feed and the download link read
`releases/latest`, which skips a flagged release. What it costs: the required reviewer on the `release` environment is
gone, so the key is guarded by `main`'s protection (a pull request for every change) and by who may dispatch, no longer
by a person's approval of each run; a release can be published without the gate machine's launch check, as rc2 to rc12
were; and a tag pushed by hand no longer releases anything.

> **Narrows:** REQ-STARTUP-027, REQ-STARTUP-034, REQ-STARTUP-156

*Raised by the owner, 2026-12-09; logged as [R-145](../requests.md#r-145).*
