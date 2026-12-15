# Request records

One file per owner request made **after** the legacy log was frozen (2026-12-15). The log,
[`../requests.md`](../requests.md), holds R-001 to R-160 and keeps every anchor; nothing is appended to it.

- **Identifier:** `RQ-<YYYYMMDD>-<six base32 characters>`, e.g. `RQ-20261215-7K3M9X` — the date the request was
  made and a random suffix, so no worktree needs to know what another took. The file is the lower-cased identifier
  plus `.md`; the anchor above the heading is the same.
- **Never renumbered, never reused.** A request that changes gets a new record citing the old one.
- **Bounded:** at most 60 lines and 6 KiB. The record keeps the owner's words, the date, the classification and the
  disposition; the reasoning belongs in the directive, the question or the requirement the request led to.
- **Classification** is one of the five in [`../README.md`](../README.md)'s table (`covered`, `question`, `escalation`,
  `defect`, `directive`), or `declined` / `deferred` with the reason in the disposition.
- **Cite a record** by its path, `request-records/rq-….md`, from any document under `docs/`;
  `tools/check-request-log.mjs` fails a link reaching no record.

There is **no index here**: the listing is generated.

```
pnpm spec request new --title "…" --class covered --disposition "REQ-…" --request "…"
pnpm spec request list [--source=new|legacy|all] [--class=…] [--since=YYYY-MM-DD] [words…]
pnpm spec request show <RQ-… | R-NNN>
```
