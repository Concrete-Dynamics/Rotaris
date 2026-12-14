## Roslyn extraction exceeds the Windows path limit during C# project setup

On 2026-12-14, with `LongPathsEnabled=0`, project configuration succeeded but symbol indexing failed with
`Error extracting archive.` Memory-layout seeding did not run. The staging directory is under
`%LOCALAPPDATA%\rotaris\data\code-intelligence\language_servers\static\CSharpLanguageServer\temp_downloads`,
not the project folder.

Comparing the partial tree with the NuGet archive for `roslyn-language-server.win-x64` version
`5.5.0-2.26078.4`, the first missing entry was `Microsoft.CodeAnalysis.Workspaces.MSBuild.BuildHost.exe`
at 263 characters. Of 477 files, 26 reached 260 characters or more (maximum 279). The bundled Python could
create a disposable file at 255 characters but failed at 263 and 279 with the parent directory present.
Observed in development; the packaged application was not tested.

**Repaired 2026-12-14 (R-160).** The pinned provider's longest-member estimate missed nested files. Windows
bundle recipe 6 stages in a short, locked sibling, clears partial downloads, retries once and publishes by rename.
A real NuGet install under a 106-character cache root produced 470 server files including the missing build host,
left no staging folder and reused its cache. The build also exercises interrupted and exhausted attempts offline.

## Specs

REQ-MCP-118: first-use language server provisioning fails for C# on this Windows configuration.

## Relevant files

- `apps/desktop/scripts/code-intelligence/bundle.mjs` installs and checks `roslyn-install.py` on Windows.
- `apps/desktop/src/main/sentinel.ts` sets the runtime home used for language server staging.
- `apps/desktop/src/main/initialization.ts` reports the indexing failure during project setup.
