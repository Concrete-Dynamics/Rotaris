import { describe, expect, it } from 'vitest';
import type { ConfigSnapshot, ProcessReply } from '@rotaris/contracts';
import { acpChoices, type AcpChoicesDeps } from './acp-choices.js';

const snapshot = (model: string, mode = 'ask') => ({ models: ['a', 'b'], defaultPersona: 'planner', roles: [{ role: 'planner', effectiveModel: model }], runtime: { permission_mode: mode } }) as unknown as ConfigSnapshot;

describe('PD-CONFIG-021 clause 5 — what an ACP session may choose from', () => {
  const asked: unknown[] = [];
  const deps = (reply: ProcessReply, chosen: ReturnType<AcpChoicesDeps['choose']>): AcpChoicesDeps => {
    asked.length = 0;
    return { preview: async (_root, at) => { asked.push(at); return reply; }, choose: () => chosen };
  };
  const held: ProcessReply = { kind: 'config.snapshot', snapshot: snapshot('b', 'restricted') };
  const available = ['Local'];

  it('on Standard too, the run host\'s reading, so the mode reported is the mode a run gets (PD-CONFIG-022)', async () => {
    expect(await acpChoices(deps(held, { ok: true, name: null, available }), '/w', { profileName: null })).toEqual({ models: ['a', 'b'], model: 'b', permissionMode: 'restricted', profileName: null, profiles: available });
    expect(asked).toEqual([{ profileName: null }]);
  });

  it('under a profile, the run host\'s reading: by name before the session starts, by the session from then on', async () => {
    expect(await acpChoices(deps(held, { ok: true, name: 'Local', available }), '/w', {})).toEqual({ models: ['a', 'b'], model: 'b', permissionMode: 'restricted', profileName: 'Local', profiles: available });
    expect(asked).toEqual([{ profileName: 'Local' }]);
    expect(await acpChoices(deps(held, { ok: false, reason: 'the catalog is gone' }), '/w', { sessionId: 'S1' })).toEqual({ models: ['a', 'b'], model: 'b', permissionMode: 'restricted' });
    expect(asked).toEqual([{ sessionId: 'S1' }]);
  });

  it('PD-CONFIG-022 clause 4 — the mode reported is the one the entry role actually gets, its own pin included', async () => {
    const pinned = (rolePin: string | null, runtimeMode: string) => ({ models: ['a'], defaultPersona: 'planner', roles: [{ role: 'planner', effectiveModel: 'a', permissionMode: rolePin }], runtime: { permission_mode: runtimeMode } }) as unknown as ConfigSnapshot;
    const reply = (s: ConfigSnapshot): ProcessReply => ({ kind: 'config.snapshot', snapshot: s });
    const chosen = { ok: true as const, name: null, available };
    expect(await acpChoices(deps(reply(pinned('restricted', 'ask')), chosen), '/w', { profileName: null })).toMatchObject({ permissionMode: 'restricted' });
    expect(await acpChoices(deps(reply(pinned('autonomous', 'restricted')), chosen), '/w', { profileName: null })).toMatchObject({ permissionMode: 'autonomous' });
    expect(await acpChoices(deps(reply(pinned(null, 'ask')), chosen), '/w', { profileName: null })).toMatchObject({ permissionMode: 'ask' });
  });

  it('a name the catalog does not hold, or a profile that cannot be used, is said in its own words', async () => {
    expect(await acpChoices(deps(held, { ok: false, reason: 'Unknown run profile “X”. Available: Local.' }), '/w', { profileName: 'X' })).toEqual({ refused: 'Unknown run profile “X”. Available: Local.' });
    const refusal: ProcessReply = { kind: 'refused', code: 'config.profile', headline: 'h', detail: 'Sign in to one in Settings → Models' };
    expect(await acpChoices(deps(refusal, { ok: true, name: 'Local', available }), '/w', {})).toEqual({ refused: 'Sign in to one in Settings → Models' });
  });
});
