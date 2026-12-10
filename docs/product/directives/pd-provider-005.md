[Product directives](../directives.md) › PD-PROVIDER-005

<a id="pd-provider-005"></a>

### PD-PROVIDER-005 — the codex catalogue is asked as a current published Codex CLI release, and says which

1. **The version asked as.** Codex subscription discovery (REQ-PROVIDER-076) MUST send `client_version=0.175.0`, the
   Codex CLI release published on 2026-12-09, in place of the `0.144.6` the requirement names. The request is otherwise
   REQ-PROVIDER-076's in every respect: the URL, the five headers, the skipping, the captured capabilities and limits, and
   the error semantics are unchanged. The value MUST be a version a published Codex CLI release carries, never a number
   chosen only to be high, because the backend may expect of a client what that client's release can do. It is kept in
   one place in the product and raised by a revision of this directive.

2. **What discovery says of it.** Every codex discovery MUST write one line to the application log naming the
   `client_version` it was asked with beside its outcome: the number of models listed, or the error. The line MUST NOT
   carry the credential, the account id or any header value.

**As built.** `packages/providers/src/discovery-strategies.ts`: `CODEX_CLIENT_VERSION`, the one place the value is
kept, and `discoverCodex`, which logs the outcome through the log `ProviderService` hands it (`signin.ts`).
`discovery-strategies.test.ts` asks a stand-in for the backend, which lists by `minimal_client_version` and reproduces
the counts issue #169 measured, as 0.144.6 and as the current value; `signin.test.ts` holds that `ProviderService` hands
discovery its application log.

**Why, and what it costs.** The codex backend lists only the models whose `minimal_client_version` is at or below the
`client_version` a client asks with. Asked as 0.144.6 it listed one model for a subscription that is given eight at a
current one, with no error and no warning, so the model picker read as a limit of the account
([issue #169](https://github.com/Concrete-Dynamics/Rotaris/issues/169); measured 2026-12-10 against the live catalogue
with a read-only request: 0.144.6 and 0.152.0 one listed model, 0.172.0, 0.174.0 and 0.175.0 eight). The
requirement states the behavioural target faithfully — that was the version it was observed sending — so the change is
a directive and not an amendment. What it costs: the value goes stale again as new models raise their gate, and nothing
in the product can notice, because the backend withholds a model it gates rather than naming it; the log line of
clause 2 is what lets a narrow catalogue be read for what it is. A setting to override the value was considered and not
built: it would let a user claim a client version the product does not behave as.

> **Narrows:** REQ-PROVIDER-076

*Raised by [issue #169](https://github.com/Concrete-Dynamics/Rotaris/issues/169), 2026-12-10, and asked to be fixed the same day; logged as [R-146](../requests.md#r-146).*
