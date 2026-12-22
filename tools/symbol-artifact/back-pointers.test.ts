/**
 * The back-pointer at a requirement says what the directive register says (docs/product/README.md, "The back-pointer,
 * in place": "Use `Superseded by`, `Narrowed by` or `Extended by` to match the disposition"). The register's disposition
 * blocks become SUPERSEDED_BY, NARROWED_BY and EXTENDED_BY in the generated artifact, which is what code reads; the
 * note in docs/spec/ is what a reader of the specification reads. Two sides of one fact, written by hand in two files,
 * so this reads both.
 *
 * Acceptance finding F15: PD-ORCH-014 listed REQ-CONFIG-135 under Extends and its note read "Extended by", where OQ-53's
 * ruling narrows the requirement's "session's event stream" to the timeline
 * (docs/archive/defects/pd-orch-014-records-req-config-135-as-extended-where-oq-53-narrows-it.md).
 *
 * Both directions are read (OQ-222, BP1, ruled under R-072): a labelled note whose requirement the register does not
 * record under that verb and directive, and a register entry with no such note at its requirement. Six notes once
 * named a directive whose disposition block left their requirement out, and REQ-TOOLS-069 and REQ-SHELL-119 sat in the
 * register with no note
 * (docs/archive/defects/six-back-pointers-name-a-directive-whose-disposition-does-not-name-their-requirement.md). A note
 * that names a directive with no disposition for that requirement is a cross-reference in its own words and takes none
 * of the three labels (docs/product/README.md, "The back-pointer, in place").
 *
 * Since OQ-237 (GV1, ruled under R-072) Narrows and Extends hold a list per requirement, so a note agrees when its
 * directive is in its verb's list; Supersedes stays one directive per requirement
 * (docs/archive/defects/a-requirement-two-directives-narrow-can-name-only-one-so-the-second-is-recorded-under-another-verb.md).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTENDED_BY, NARROWED_BY, SUPERSEDED_BY } from '@rotaris/kernel';
import { partsDeepOf } from '../record-parts.mjs';

const repo = join(import.meta.dirname, '..', '..');
const specDir = join(repo, 'docs', 'spec');

type Verb = 'Superseded' | 'Narrowed' | 'Extended';
/** Each verb's register as lists, Supersedes' single directive read as a list of one. */
const REGISTER: Record<Verb, Readonly<Record<string, readonly string[]>>> = {
  Superseded: Object.fromEntries(Object.entries(SUPERSEDED_BY as Readonly<Record<string, string>>).map(([req, pd]) => [req, [pd]])),
  Narrowed: NARROWED_BY,
  Extended: EXTENDED_BY,
};
const narrowed = (req: string): readonly string[] | undefined => (NARROWED_BY as Readonly<Record<string, readonly string[]>>)[req];
const extended = (req: string): readonly string[] | undefined => (EXTENDED_BY as Readonly<Record<string, readonly string[]>>)[req];

/** A requirement's definition, in the generator's three shapes (tools/symbol-artifact/generate.mjs). */
const DEFINITION = [/^-\s+\*\*(REQ-[A-Z]+-\d+)\*\*/, /^\*\*(REQ-[A-Z]+-\d+)\*\*\s*[—:]/, /^#{2,5}\s+(REQ-[A-Z]+-\d+)/];
const BACK_POINTER = /\*\*(Superseded|Narrowed|Extended) by \[`(PD-[A-Z]+-\d+)`\]/g;

interface BackPointer {
  readonly where: string;
  /** The requirement whose definition the note follows, or null above the file's first one. */
  readonly requirement: string | null;
  readonly verb: Verb;
  readonly directive: string;
}

function backPointers(): BackPointer[] {
  const found: BackPointer[] = [];
  for (const domain of readdirSync(specDir).filter((f) => /^\d\d-.*\.md$/.test(f)).sort()) {
    let requirement: string | null = null;
    // A split domain's index, then its parts at every depth (docs/README.md, "The document budget"): a note
    // follows its requirement across them as it did in the single file.
    for (const path of [join(specDir, domain), ...partsDeepOf(join(specDir, domain))]) {
      const file = relative(specDir, path).split(sep).join('/');
      readFileSync(path, 'utf8')
        .split(/\r?\n/)
        .forEach((line, i) => {
          for (const shape of DEFINITION) {
            const m = shape.exec(line);
            if (m) {
              requirement = m[1] ?? null;
              break;
            }
          }
          for (const m of line.matchAll(BACK_POINTER)) {
            found.push({ where: `${file}:${i + 1}`, requirement, verb: m[1] as Verb, directive: m[2] ?? '' });
          }
        });
    }
  }
  return found;
}

const agrees = (p: BackPointer): boolean => p.requirement !== null && (REGISTER[p.verb][p.requirement] ?? []).includes(p.directive);

const key = (p: BackPointer): string => `${p.requirement} ${p.verb} ${p.directive}`;

/** Every register entry, as "<requirement> <verb> <directive>", the converse side of the notes. */
function registerEntries(): string[] {
  return (Object.entries(REGISTER) as [Verb, Readonly<Record<string, readonly string[]>>][]).flatMap(([verb, map]) =>
    Object.entries(map).flatMap(([req, pds]) => pds.map((pd) => `${req} ${verb} ${pd}`)),
  );
}

describe('the back-pointers in docs/spec agree with the directive register', () => {
  it('reads the notes at all: hundreds of them, under every verb', () => {
    const all = backPointers();
    expect(all.length).toBeGreaterThan(200);
    for (const verb of ['Superseded', 'Narrowed', 'Extended'] as const) expect(all.some((p) => p.verb === verb)).toBe(true);
  });

  it("every note's verb is the register's disposition for its requirement", () => {
    expect(backPointers().filter((p) => !agrees(p)).map(key)).toEqual([]);
  });

  it('every register entry has its note at its requirement, with the same verb and directive', () => {
    const notes = new Set(backPointers().map(key));
    expect(registerEntries().filter((e) => !notes.has(e))).toEqual([]);
  });

  it('OQ-222 (BP1, R-072): the five reaches the six notes marked are in the register, and the introduction is no back-pointer', () => {
    expect(narrowed('REQ-SANDBOX-104')).toEqual(['PD-TOOLS-002']);
    expect(narrowed('REQ-TOOLS-071')).toEqual(['PD-TOOLS-002']);
    expect(narrowed('REQ-TOOLS-072')).toEqual(['PD-TOOLS-002']);
    for (const req of ['REQ-MONITOR-173', 'REQ-WORKSPACE-041', 'REQ-LIBRARY-017', 'REQ-NOTIFY-251']) {
      expect(extended(req)).toContain('PD-LIBRARY-002');
    }
    // REQ-WORKSPACE-041 keeps its narrowing beside the extension.
    expect(narrowed('REQ-WORKSPACE-041')).toEqual(['PD-WORKSPACE-002']);
    expect(backPointers().filter((p) => p.requirement === null)).toEqual([]);
  });

  it('F15 (PD-ORCH-014, OQ-53): REQ-CONFIG-135 is narrowed by PD-ORCH-014, not extended, and its note says so', () => {
    expect(narrowed('REQ-CONFIG-135')).toEqual(['PD-ORCH-014']);
    expect(extended('REQ-CONFIG-135')).toBeUndefined();
    const notes = backPointers().filter((p) => p.requirement === 'REQ-CONFIG-135');
    expect(notes.map((p) => `${p.verb} ${p.directive}`)).toEqual(['Narrowed PD-ORCH-014']);
    // The directive keeps extending the two whose text it leaves whole.
    expect(extended('REQ-ORCH-139')).toContain('PD-ORCH-014');
    expect(extended('REQ-NOTIFY-268')).toContain('PD-ORCH-014');
  });

  it('PD-ORCH-006 revision 3 (OQ-205 as ruled, R-072): REQ-ORCH-025 is narrowed by PD-ORCH-006 beside REQ-ORCH-029, and each note says so', () => {
    expect(narrowed('REQ-ORCH-025')).toContain('PD-ORCH-006');
    expect(narrowed('REQ-ORCH-029')).toContain('PD-ORCH-006');
    expect(backPointers().filter((p) => p.requirement === 'REQ-ORCH-025').map((p) => `${p.verb} ${p.directive}`)).toEqual(['Narrowed PD-ORCH-006', 'Narrowed PD-ORCH-019', 'Narrowed PD-ORCH-020', 'Extended PD-ORCH-021', 'Extended PD-ORCH-025']); // PD-ORCH-025 (R-143) extends it with `start_session` outside the orchestrator strategy. PD-ORCH-021 (R-132) extends it: a money-slider stop chooses among the overrides that exist. PD-ORCH-019 (R-130) and PD-ORCH-020 (R-131) narrow it too, on disjoint cases: a run taken under `lead`, and one whose strategy is chosen as it starts
  });

  it('OQ-237 (GV1, R-072), outside the bounded re-read: PD-LIBRARY-001 narrows the closed inventory and section order it widens', () => {
    // REQ-LIBRARY-088's field inventory is closed and gains `commands[]`; REQ-LIBRARY-090 fixes its sections "in this order"
    // and gains Commands. A change to an exact enumeration is a narrowing (acceptance finding F15).
    for (const req of ['REQ-LIBRARY-088', 'REQ-LIBRARY-090']) {
      // PD-LIBRARY-007 (R-108) narrows both too, on a disjoint case: the `answer` key and the Answer section after Created Files.
      expect(narrowed(req)).toEqual(['PD-LIBRARY-001', 'PD-LIBRARY-007']);
      expect(extended(req)).toBeUndefined();
      expect(
        backPointers()
          .filter((p) => p.requirement === req)
          .map((p) => `${p.verb} ${p.directive}`),
      ).toEqual(['Narrowed PD-LIBRARY-001', 'Narrowed PD-LIBRARY-007']);
    }
  });

  it('OQ-237 (GV1, R-072): a requirement two directives narrow lists both, and the dispositions the one-per-verb rule bent are corrected', () => {
    expect(narrowed('REQ-TOOLS-112')).toEqual(['PD-TOOLS-009', 'PD-TOOLS-013']);
    expect(narrowed('REQ-SESSION-136')).toEqual(['PD-SESSION-003', 'PD-TOOLS-013']);
    // PD-SHELL-010 (OQ-297, HR1, R-072, 2026-10-14) narrows gate (1) as a third directive beside these two.
    expect(narrowed('REQ-SHELL-021')).toEqual(['PD-SHELL-001', 'PD-SHELL-009', 'PD-SHELL-010']);
    // PD-CONFIG-013 (R-119, 2026-11-21) narrows the tool-server half: one field of the web_search entry, disjoint from both.
    // PD-CONFIG-015 (R-148, 2026-12-12) narrows per-role permission_mode, read_only and can_publish_artifacts under destination 1.
    // PD-CONFIG-016 (R-151, 2026-12-12) narrows a FOURTH, disjoint case: a persona's two capability lists - `tools`
    // and `delegates_to` - become screen-edited through the same role-edit path, and the directive names that
    // exception itself ("REQ-CONFIG-464's line has one more named exception").
    // PD-CONFIG-017 (R-154, 2026-12-12) narrows a FIFTH, disjoint case: a persona's three prompt fields - REQ-CONFIG-100's
    // `system_prompt`, `system_prompt_file` and `model_family_variants` - become screen-edited from Settings > Instructions.
    // It extends REQ-CONFIG-256 and REQ-CONFIG-417, so neither moves here.
    // PD-CONFIG-019 (R-157, 2026-12-13) narrows a SIXTH, disjoint case: a persona's plain `tools` list becomes
    // screen-edited from Settings > Tools' board - every public name but `delegate` - through the same role-edit path.
    expect(narrowed('REQ-CONFIG-464')).toEqual(['PD-CONFIG-001', 'PD-CONFIG-013', 'PD-CONFIG-015', 'PD-CONFIG-016', 'PD-CONFIG-017', 'PD-CONFIG-019', 'PD-WORKSPACE-002']);
    // PD-SESSION-006 (R-149, 2026-12-12) narrows a THIRD, disjoint case: the six session-store keys, through
    // `DesktopSave.store`, per scope — the runtime keys of PD-CONFIG-003 and the instruction-file switches of
    // PD-WORKSPACE-002 are neither touched nor overlapped.
    // PD-CONFIG-020 (RQ-20261222-M3K8TW, 2026-12-22) narrows a FIFTH, disjoint case: a slot the user removed on Settings >
    // Models has its workspace key deleted, while an empty selection still leaves the key alone.
    expect(narrowed('REQ-CONFIG-256')).toEqual(['PD-CONFIG-003', 'PD-CONFIG-015', 'PD-CONFIG-020', 'PD-SESSION-006', 'PD-WORKSPACE-002']);
    // PD-CONFIG-006 (R-095, 2026-11-08) narrows a THIRD, disjoint case beside these two: an ON press on an available,
    // configured-off tool server writes `mcp_servers.<name>.enabled` — the Runtime timeouts (PD-CONFIG-003) and the
    // instruction-file switches (PD-WORKSPACE-002) are neither touched nor overlapped.
    expect(narrowed('REQ-CONFIG-417')).toEqual(['PD-CONFIG-003', 'PD-CONFIG-006', 'PD-CONFIG-015', 'PD-WORKSPACE-002']);
    // The bounded re-read's own finds: a closed set widened is a narrowing (F15).
    expect(narrowed('REQ-TOOLS-152')).toEqual(['PD-ORCH-004', 'PD-TOOLS-006']);
    expect(narrowed('REQ-LIBRARY-099')).toEqual(['PD-LIBRARY-001', 'PD-LIBRARY-004']);
    expect(narrowed('REQ-TOOLS-148')).toEqual(['PD-LIBRARY-001', 'PD-LIBRARY-004']);
    for (const [req, pd] of [
      ['REQ-TOOLS-112', 'PD-TOOLS-013'],
      ['REQ-SESSION-136', 'PD-TOOLS-013'],
      ['REQ-SHELL-021', 'PD-SHELL-009'],
      ['REQ-CONFIG-464', 'PD-WORKSPACE-002'],
      ['REQ-CONFIG-256', 'PD-WORKSPACE-002'],
      ['REQ-CONFIG-417', 'PD-WORKSPACE-002'],
      ['REQ-CONFIG-417', 'PD-CONFIG-006'],
      ['REQ-TOOLS-152', 'PD-ORCH-004'],
      ['REQ-LIBRARY-099', 'PD-LIBRARY-001'],
      ['REQ-TOOLS-148', 'PD-LIBRARY-001'],
    ] as const) {
      expect(extended(req) ?? []).not.toContain(pd);
      expect(
        backPointers()
          .filter((p) => p.requirement === req && p.directive === pd)
          .map((p) => p.verb),
      ).toEqual(['Narrowed']);
    }
  });

  it('PD-SHELL-010 (OQ-297, the consortium\'s HR1, R-072): it narrows REQ-SHELL-119, REQ-SHELL-124 and REQ-SHELL-021, and each requirement\'s note says so', () => {
    for (const req of ['REQ-SHELL-119', 'REQ-SHELL-124', 'REQ-SHELL-021']) {
      expect(narrowed(req), req).toContain('PD-SHELL-010');
      expect(extended(req) ?? [], req).not.toContain('PD-SHELL-010');
      expect(
        backPointers()
          .filter((p) => p.requirement === req && p.directive === 'PD-SHELL-010')
          .map((p) => p.verb),
        req,
      ).toEqual(['Narrowed']);
    }
  });
});
