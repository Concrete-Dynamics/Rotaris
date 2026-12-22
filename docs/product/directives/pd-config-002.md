[Product directives](../directives.md) › PD-CONFIG-002

<a id="pd-config-002"></a>

### PD-CONFIG-002 — the Settings provider list shows every provider REQ-PROVIDER-140 lists

*Revision 2 (2026-12-22, [RQ-20261222-M3K8TW](../request-records/rq-20261222-m3k8tw.md)) — the order, and the providers
no model uses, in the first paragraph. Revision 1 is quoted where it is replaced.*

**The list — revision 2.** The provider list of Settings › Models SHALL hold a row for each provider REQ-PROVIDER-140
lists — the union of the ids holding a stored credential, the built-in catalogue ids and the snapshot ids, each once —
whether or not it is authenticated. A provider that a configured model names as its sign-in provider is *used*.

- Used rows stand first: the provider the default persona's model needs, then by the number of slots and personas that
  use it, then by id. Each names, in words, the role it is required for, the slots and the personas with a model of their
  own that use it.
- The others stand behind one control in the card's head that names their count and opens them in place with every
  control they carry. With no used provider every row stands open, ordered by id.
- The order is taken from the configuration as read, never from a pending edit.

REQ-CONFIG-389's first sentence, "The provider list shows **no** built-in or merely-referenced provider by default; a row
appears only once a provider is authenticated", no longer governs. Its other sentences still do: the managed-cloud
provider's row carries its quick-start action in addition to the normal actions, and a provider that a model slot
references and REQ-PROVIDER-140's union does not hold, a deleted custom endpoint included, causes no row.

> *Revision 1 said, and no longer governs:* the list shows "a row for each provider REQ-PROVIDER-140 lists — the union of
> the ids holding a stored credential, the built-in catalogue ids and the snapshot ids, each once, **ordered by id**".

**Why, and what it costs.** ESC-36: REQ-PROVIDER-140 and REQ-CONFIG-389 state disjoint populations for one list. The build
follows REQ-PROVIDER-140 (`packages/providers/src/signin.ts` `list()`, the renderer's providers card), the mockup's row
for an unauthenticated GitHub Copilot shows the same, and Settings is the one place a user starts authentication for any
provider. The owner kept the built behaviour. What it costs: the list is longer, and an unauthenticated built-in reads
"Not authenticated" rather than being absent.

**Why revision 2, and what it costs.** The owner asked for the Models page to be rethought and chose this ordering with
the named slots of [`PD-CONFIG-020`](pd-config-020.md#pd-config-020) ("ja 1 und 2 zusammen."). At 1000×680 the page
opened on six alike provider rows reading "Not checked" and two of the eight slots; no row said that six slots hung on it.
Ordered by id, the first row was an accident of spelling. What it costs: a provider no model uses takes one press to
reach, and the rows can stand in a different order after a Save, though never while a pick is being edited. Inbound
MCP surface, under [R-135](../requests.md#r-135): no command family, `session.*` command or `session.start` field is
added, and `config` stays `withheld` in `packages/contracts/src/inbound-ledger.ts` (REQ-MCP-124).

> **Narrows:** REQ-CONFIG-389, REQ-PROVIDER-140

The cases narrowed, stated exhaustively. REQ-CONFIG-389: its first sentence, as above. REQ-PROVIDER-140: on Settings ›
Models the rows are ordered by use rather than by id, and the rows no model uses stand behind one control until it is
pressed; the set listed, each row's content, and reachability and labelling at the minimum window size govern as written.

*Raised by the owner, 2026-10-06; logged as [R-071](../requests.md#r-071), the ruling of ESC-36. Revised at the owner's
request, 2026-12-22; logged as [RQ-20261222-M3K8TW](../request-records/rq-20261222-m3k8tw.md).*
