/**
 * PD-CONFIG-017 revision 2 §1 / PD-WORKSPACE-002: what the settings make of each instruction file, as one rule the loader's
 * injection set (`config`'s `enabledInstructionFiles`) and Settings › Instructions both read.
 *
 * The master switch stands above every per-file policy (REQ-WORKSPACE-048). An override suppresses its own base and nothing
 * else, and only while the override is itself enabled: OQ-64, ruled 2026-09-27, computes suppression over the ENABLED set,
 * so switching an override off gives its base back.
 */
export type InstructionFileState =
  | { readonly kind: 'used' }
  | { readonly kind: 'off' }
  | { readonly kind: 'replaced'; readonly by: string }
  | { readonly kind: 'not-used' };

const OVERRIDE_SUFFIX = '.override.md';

/** The id of the base an override file replaces: the same scope prefix, the name without `.override`. */
function baseIdOf(file: { readonly id: string; readonly name: string }): string {
  return `${file.id.slice(0, file.id.indexOf(':'))}:${file.name.replace(OVERRIDE_SUFFIX, '.md')}`;
}

export function instructionFileStates(
  files: readonly { readonly id: string; readonly name: string }[],
  overrides: Readonly<Record<string, string>>,
  injectAgentsMd: boolean,
): Readonly<Record<string, InstructionFileState>> {
  const states: Record<string, InstructionFileState> = {};
  if (!injectAgentsMd) {
    for (const file of files) states[file.id] = { kind: 'not-used' };
    return states;
  }
  const on = files.filter((f) => (overrides[f.id] ?? 'on') === 'on');
  const replacedBy = new Map(on.filter((f) => f.name.endsWith(OVERRIDE_SUFFIX)).map((f) => [baseIdOf(f), f.name]));
  for (const file of files) {
    const by = replacedBy.get(file.id);
    states[file.id] = !on.includes(file) ? { kind: 'off' } : by !== undefined ? { kind: 'replaced', by } : { kind: 'used' };
  }
  return states;
}
