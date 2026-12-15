/* eslint-disable rotaris/requirement-citations-resolve -- the fixtures' identifiers are made up (REQ-DEMO-…), not citations */
/**
 * Next free `PD-<DOMAIN>-<NNN>` / `OQ-<N>`: the numbers read out of file names and anchors, and the answer over several
 * sources — the highest anywhere plus one, with the work in flight named. The git readers are not run here.
 */
import { describe, expect, it } from 'vitest';
import { directiveNumbers, nextIdentifier, questionNumbers } from './next-identifier.mjs';

describe('reading numbers', () => {
  it('takes one domain\'s directives from file names or ls-tree paths', () => {
    expect(directiveNumbers(['pd-orch-001.md', 'docs/product/directives/pd-orch-022.md', 'pd-chat-009.md', 'README.md'], 'ORCH')).toEqual([1, 22]);
  });

  it('takes open questions from their anchors only', () => {
    expect(questionNumbers('<a id="oq-7"></a>[OQ-7]… see OQ-999 <a id="oq-12">')).toEqual([7, 12]);
  });
});

describe('the next identifier', () => {
  const sources = [
    { label: 'this checkout', numbers: [1, 2, 3] },
    { label: 'origin/main', numbers: [1, 2, 3, 4] },
    { label: 'worktree a', numbers: [1, 2, 3, 4, 5] },
  ];

  it('is one past the highest seen anywhere, and names what is ahead of main', () => {
    const r = nextIdentifier({ kind: 'pd', domain: 'orch', sources, baseline: 'origin/main' });
    expect(r.next).toBe('PD-ORCH-006');
    expect(r.contiguousWithBaseline).toBe('PD-ORCH-005');
    expect(r.inFlight).toEqual([{ label: 'worktree a', highest: 5, highestId: 'PD-ORCH-005' }]);
  });

  it('formats an open question without padding, and starts a new domain at 001', () => {
    expect(nextIdentifier({ kind: 'oq', sources: [{ label: 'main', numbers: [560, 561] }], baseline: 'main' }).next).toBe('OQ-562');
    const fresh = nextIdentifier({ kind: 'pd', domain: 'new', sources: [{ label: 'main', numbers: [] }], baseline: 'main' });
    expect(fresh).toMatchObject({ next: 'PD-NEW-001', newDomain: true, inFlight: [] });
  });
});
