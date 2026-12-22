## The language servers note claims the bundled runtime is installed

Settings › Initialization's language-server group opens with "The bundled runtime is installed with Rotaris, its language
servers are not: at a language's first symbol access it downloads…". Whether the runtime is present is not something the
page reads, and the open note
[`the-code-intelligence-server-provisions-its-language-servers-at-discovery-before-any-symbol-tool-is-used.md`](../../defects/the-code-intelligence-server-provisions-its-language-servers-at-discovery-before-any-symbol-tool-is-used.md)
records that the servers are fetched at discovery, before any symbol tool is used. The sentence states one fact the page
does not hold and one the build contradicts. Found while planning
[RQ-20261222-M3K8TW](../../product/request-records/rq-20261222-m3k8tw.md).

## Specs

REQ-MCP-118 fixes the disclosure's content and leaves the wording to the implementation; it does not ask for a claim
about the runtime's installation. [`PD-WORKSPACE-013`](../../product/directives/pd-workspace-013.md#pd-workspace-013)
revision 2 keeps REQ-MCP-118's content in a closed disclosure without the claim.

## Relevant files

- `packages/ui/src/settings/InitGrid.tsx` — the sentence.

## Outcome — repaired 2026-12-23

Settings › Initialization draws the language servers in a closed disclosure whose summary names the languages only and
whose text states REQ-MCP-118's content without the installation claim (`InitGrid.test.ts`, "language servers closed and
with no runtime claim"). The first-use sentence is REQ-MCP-118's own content and stays; the open note above still governs
whether it is true. Settings › MCP servers' own disclosure (`McpSettings.tsx`) was not part of this repair.
