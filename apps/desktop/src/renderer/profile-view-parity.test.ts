import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { loadProfileConfiguration, PROFILE_FILE, readSnapshot, snapshotOf } from '@rotaris/config';
import { effectiveSlot, pendingFrom, underProfile } from '@rotaris/ui';

/**
 * PD-CONFIG-021 clauses 2 and 3: Settings draws a profile over the configuration itself, as the person edits it (`underProfile`),
 * and a run takes it from the loader (`snapshotOf` of a profiled load, what `config.preview` answers). They must name the same
 * model, the same source and the same tier for every slot and persona, or the page would promise a run it does not get.
 */
const WORKSPACE = `models:
  big: { provider: openai, model_id: big }
  mid: { provider: openai, model_id: mid }
  tiny: { provider: openai, model_id: tiny }
large_model: big
retrospective_model: mid
retrospective_model_thinking: high
personas:
  architect: { model: tiny, thinking: low }
  planner: { model: medium_model }
`;
const GLOBAL = 'small_model: mid\npersonas:\n  tester: { model: small_model }\n';
const PROFILES: Readonly<Record<string, Record<string, unknown>>> = {
  'nothing stated': {},
  'slots others follow': { small_model: 'tiny', medium_model: 'big', large_model: 'mid', large_model_thinking: 'high' },
  'followers stated': { fallback_model: 'big', advisor_model: 'tiny', retrospective_model: 'big', retrospective_model_thinking: null },
  'a slot naming another': { fallback_model: 'large_model', large_model: 'tiny' },
  'personas moved': { default_persona: 'planner', personas: { architect: { model: 'large_model' }, tester: { thinking: 'high', tools: ['read_file', 'grep'] }, planner: { model: 'tiny', thinking: 'default' }, librarian: { model: 'big' } } },
};

for (const [name, agents] of Object.entries(PROFILES)) {
  it(`PD-CONFIG-021 the editor shows what a run takes: ${name}`, () => {
    const root = mkdtempSync(join(tmpdir(), 'parity-'));
    try {
      const [globalDir, workspaceRoot] = [join(root, 'config'), join(root, 'ws')];
      mkdirSync(globalDir, { recursive: true });
      mkdirSync(join(workspaceRoot, '.rotaris'), { recursive: true });
      writeFileSync(join(workspaceRoot, '.rotaris', 'agents.yaml'), WORKSPACE);
      writeFileSync(join(globalDir, 'agents.yaml'), GLOBAL);
      writeFileSync(join(globalDir, PROFILE_FILE), JSON.stringify({ version: 1, workspaces: {}, profiles: [{ id: 'p', revision: 1, name: 'Night', agents }] }));
      const env = { home: join(root, 'home'), machineDir: join(root, 'machine'), platform: 'linux' as const };
      const standard = readSnapshot(globalDir, workspaceRoot, undefined, env);
      const loaded = loadProfileConfiguration({ globalDir, workspaceRoot, keepIgnored: false, env: {} }, 'Night');
      if (!loaded.ok) throw new Error(loaded.error.message);
      const run = snapshotOf(loaded.value, env);
      const shown = underProfile(standard, pendingFrom(standard), agents);
      const slotsOf = (snapshot: typeof run) => snapshot.slots.filter((s) => s.slot !== 'gatekeeper_model')
        .map((s) => { const e = effectiveSlot(s.slot as 'large_model', snapshot, pendingFrom(snapshot)); return [s.slot, e.model, e.follows, e.origin, s.thinking]; });
      expect(slotsOf(shown.snapshot)).toEqual(slotsOf(run));
      const rolesOf = (snapshot: typeof run) => snapshot.roles.filter((r) => r.role !== 'intent-classifier').map((r) => [r.role, r.rawModel ?? r.builtInDefault, r.modelOrigin, r.rawThinking, r.thinkingOrigin, r.tools]);
      // The classifier's own model is never read (REQ-ORCH-009). Standard reads a persona no file states as null, the merged document as its built-in tier: one and the same statement.
      expect(rolesOf(shown.snapshot)).toEqual(rolesOf(run));
      expect(shown.snapshot.defaultPersona).toBe(run.defaultPersona);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
}
