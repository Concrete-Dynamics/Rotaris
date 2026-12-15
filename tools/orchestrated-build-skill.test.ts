/**
 * The orchestrated-build skill's own self-test, run by the gate: the skill rewrites itself as it learns, and every
 * mechanism it relies on (resume from journals, lane order, each bundle's review and landing from its own tree, the repair
 * loop, the halt, acceptance replay, live-run authorization) is pinned there. A change that breaks one turns `pnpm check` red.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Loaded by URL rather than named in an import declaration, so that the tooling project's `checkJs` does not reach into
// the skill's own script, which changes only under the skill's improvement process (its SKILL.md; R-091, hardening.md
// §3.5 row 4). The one export used is typed here.
const TOOL = new URL('../.agents/skills/orchestrated-build/scripts/orchestration.mjs', import.meta.url).href;
const { selfTest } = (await import(TOOL)) as { selfTest: (options: { quiet: boolean }) => Promise<void> };

describe('the orchestrated-build skill', () => {
  it('passes its self-test', async () => {
    await selfTest({ quiet: true });
  }, 60_000);

  // Since 2026-12-15 `main` changes only by a person's squash merge of a pull request (`docs/development/workflow.md`).
  // While the template's reviewer still lands by a direct push, the skill must say it is inactive and launches nothing.
  // Its protected section ("Improving this skill") still states that landing and is pinned in tools/agent-config.test.ts;
  // the rest of the file may not.
  it('says it is inactive and launches nothing while its workflow still pushes main directly', () => {
    const template = readFileSync(new URL('../.agents/skills/orchestrated-build/scripts/workflow.template.js', import.meta.url), 'utf8');
    const skill = readFileSync(new URL('../.agents/skills/orchestrated-build/SKILL.md', import.meta.url), 'utf8');
    // The template assembles the command from the profile's push targets (`'git push origin HEAD:' + t`).
    if (/git push origin HEAD:/.test(template)) {
      expect(skill).toContain('**Inactive since 2026-12-15: incompatible with the repository\'s workflow.**');
      expect(skill.replace(/\s+/g, ' ')).toContain('No run is launched');
    }
    const active = skill.slice(0, skill.indexOf('## Improving this skill'));
    expect(active).not.toMatch(/fast-forward push|HEAD:main\b/);
  });
});
