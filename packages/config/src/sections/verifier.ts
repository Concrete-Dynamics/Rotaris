import { VERIFIER_CONFIG_DEFAULT, VerifierCheckSchema, type VerifierCheckView, type VerifierView } from '@rotaris/contracts';
import { isPlainMap } from '../merge.js';
import { FieldReader, sectionMap, typeName, type ProblemSink } from './field.js';

/**
 * `verifier:` — the verification suite and the completion gate (REQ-CONFIG-139..147), read into the one shape
 * Settings › Review takes from the snapshot it draws (`ConfigSnapshot.verifier`; PD-CONFIG-018, R-155).
 *
 * **The one schema.** The entries are validated with `VerifierCheckSchema` itself — the schema REQ-LIBRARY-009 (c)
 * requires a gate proposal to validate against and REQ-LIBRARY-063 re-validates at application time. No second,
 * improvement-specific gate schema exists and none is separately versioned (the resolution that fixes those two
 * requirements), so this reader holds no copy of the check-entry rules; it says where a problem was found
 * (REQ-CONFIG-146/147) and, for an unknown key inside an entry, warns instead of refusing the file
 * (REQ-CONFIG-233, which governs a merged section).
 *
 * **Until PD-CONFIG-018 no load path read this section at all.** `writeVerifierSection` (REQ-LIBRARY-063's gate
 * application) wrote it and nothing read it back: a proposal could be applied, the file would change, and no reader,
 * screen or run host would ever see it. The section is read here now. This reader writes nothing, and it does not seal
 * the section to one writer: `writeVerifierSection` is its dedicated writer, and the generic configuration writes reach
 * it too — `configure set`'s scoped per-field write (the write path admits every key whose class is not `never` or
 * `unknown`; a `verifier:` key is an authority key, so where a user is present its set asks them and where none is it is
 * refused; PD-CONFIG-014) and the desktop's `config.setField` patch write.
 */
export const VERIFIER_SECTION_KEYS = ['checks', 'gate_completion', 'suite_timeout', 'author_gate', 'probe_timeout', 'max_repair_attempts'] as const;
/** REQ-CONFIG-145: exactly the fields one check entry requires or accepts. */
export const VERIFIER_CHECK_KEYS = ['name', 'command', 'timeout', 'severity', 'role', 'cwd', 'failure_pattern'] as const;
/** REQ-CONFIG-146: the guidance a blank `cwd` carries — omit the key for the workspace root, the entry's default. */
const BLANK_CWD = 'cwd must not be blank; omit the key to use the workspace root';

export function readVerifierSection(value: unknown, sink: ProblemSink): VerifierView {
  const map = sectionMap(value, 'verifier', sink);
  const reader = new FieldReader(map, 'verifier', sink);
  reader.warnUnknown(VERIFIER_SECTION_KEYS);
  const d = VERIFIER_CONFIG_DEFAULT;
  return {
    checks: readChecks(map['checks'], sink),
    // REQ-CONFIG-139: three-valued. A file that states an empty list says the suite is empty; one that states no
    // `checks` at all says nothing, and the completion gate's `exempt` decision distinguishes the two.
    suiteDeclared: Object.prototype.hasOwnProperty.call(map, 'checks'),
    gateCompletion: strictBool(reader, 'gate_completion', d.gateCompletion),
    // REQ-CONFIG-141: 900 s is the default and `null` the value a file states to mean NO budget, so the two are told
    // apart by whether the key is there at all — reading absence as `null` would turn every default into "no budget".
    suiteTimeout: Object.prototype.hasOwnProperty.call(map, 'suite_timeout') ? reader.intOrNull('suite_timeout', { min: 1 }) : d.suiteTimeout,
    authorGate: strictBool(reader, 'author_gate', d.authorGate),
    probeTimeout: strictInt(reader, 'probe_timeout', d.probeTimeout, { min: 1 }),
    maxRepairAttempts: strictInt(reader, 'max_repair_attempts', d.maxRepairAttempts, { min: 0 }),
  };
}

/**
 * The section's four judgments whose value spaces exclude `null` (REQ-CONFIG-140/142/143/144) are read strictly: this
 * section is no named entry, so a stated `null` is not REQ-CONFIG-053's clear — it is the typing fault the one gate
 * schema (`VerifierSectionSchema`) refuses for the same four fields, and the load path must not accept what the write
 * path refuses (the fourth review round). Absence still takes the requirement's default, and `suite_timeout` keeps its
 * stated `null` (REQ-CONFIG-141). The shared reader's own rule stands everywhere else, REQ-CONFIG-053's clearing
 * among the named entries included (pinned by test).
 */
function strictBool(reader: FieldReader, key: string, dflt: boolean): boolean {
  if (reader.has(key) && reader.raw(key) === null) { reader.error(key, 'must be a boolean, got null'); return dflt; }
  return reader.bool(key, dflt);
}
function strictInt(reader: FieldReader, key: string, dflt: number, bounds: { min?: number; max?: number }): number {
  if (reader.has(key) && reader.raw(key) === null) { reader.error(key, 'must be an integer, got null'); return dflt; }
  return reader.int(key, dflt, bounds);
}

/** REQ-CONFIG-145/146/147: every entry, in the file's order, each error naming the entry it came from. */
function readChecks(raw: unknown, sink: ProblemSink): VerifierCheckView[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    sink.errors.push({ path: 'verifier.checks', message: 'must be a list of check entries, got ' + typeName(raw) });
    return [];
  }
  const checks: VerifierCheckView[] = [];
  const names = new Set<string>();
  raw.forEach((entry, index) => {
    const at = 'verifier.checks[' + String(index) + ']';
    if (!isPlainMap(entry)) {
      sink.errors.push({ path: at, message: 'must be a mapping, got ' + typeName(entry) });
      return;
    }
    new FieldReader(entry, at, sink).warnUnknown(VERIFIER_CHECK_KEYS);
    // The entry is held to REQ-CONFIG-145's own schema, with the keys this build does not know taken out first: an
    // unknown key inside a merged section WARNS (REQ-CONFIG-233) and contributes nothing, while every other fault is
    // REQ-CONFIG-146's load-time error naming this entry.
    const known: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(entry)) if ((VERIFIER_CHECK_KEYS as readonly string[]).includes(key)) known[key] = value;
    const parsed = VerifierCheckSchema.safeParse(known);
    if (!parsed.success) {
      // REQ-CONFIG-146: a blank `cwd` carries the requirement's guidance where the entry schema's own message
      // ("too small") would not say what to do instead.
      const blankCwd = typeof known['cwd'] === 'string' && known['cwd'].trim() === '';
      for (const issue of parsed.error.issues) {
        const message = blankCwd && issue.path.length === 1 && issue.path[0] === 'cwd' ? BLANK_CWD : issue.message;
        sink.errors.push({ path: issue.path.length === 0 ? at : at + '.' + issue.path.join('.'), message });
      }
      return;
    }
    const check = parsed.data;
    if (names.has(check.name)) {
      sink.errors.push({ path: at + '.name', message: 'duplicate check name: ' + check.name });
      return;
    }
    names.add(check.name);
    checks.push({
      name: check.name,
      command: check.command,
      role: check.role ?? null,
      severity: check.severity,
      timeout: check.timeout,
      cwd: check.cwd ?? null,
      failurePattern: check.failure_pattern ?? null,
    });
  });
  return checks;
}
