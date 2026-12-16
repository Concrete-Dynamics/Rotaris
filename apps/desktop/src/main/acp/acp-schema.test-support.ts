import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

/**
 * The ACP conformance check (PD-MCP-006; ADR-0069, "The SDK at runtime"): a message the bridge WRITES is held to the
 * official ACP v1 JSON schema the SDK ships (`@agentclientprotocol/sdk/schema/v1/schema.json`, a development dependency
 * pinned at 2.13.2). The schema uses a small part of JSON Schema — `$ref`, `type`, `const`, `enum`, `required`,
 * `properties`, `items`, `anyOf`/`oneOf`/`allOf`/`not` and integer formats — and this validator reads exactly that part.
 * A keyword it does not read is ignored, never treated as a pass for something it did read.
 */

type Schema = Record<string, unknown> | boolean;

const schemaPath = createRequire(import.meta.url).resolve('@agentclientprotocol/sdk/schema/v1/schema.json');
const root = JSON.parse(readFileSync(schemaPath, 'utf8')) as { $defs: Record<string, Schema> };

function typeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  return typeof v;
}

function check(schema: Schema, value: unknown, path: string, out: string[], depth = 0): void {
  if (depth > 64) { out.push(`${path}: schema too deep`); return; }
  if (schema === true) return;
  if (schema === false) { out.push(`${path}: no value allowed`); return; }
  const s = schema;
  if (typeof s['$ref'] === 'string') {
    const name = (s['$ref']).replace('#/$defs/', '');
    const def = root.$defs[name];
    if (def === undefined) { out.push(`${path}: unknown $ref ${name}`); return; }
    check(def, value, path, out, depth + 1);
  }
  if (s['type'] !== undefined) {
    const types = Array.isArray(s['type']) ? (s['type'] as string[]) : [s['type'] as string];
    const t = typeOf(value);
    const ok = types.some((x) => x === t || (x === 'number' && t === 'integer'));
    if (!ok) { out.push(`${path}: expected ${types.join('|')}, got ${t}`); return; }
  }
  if ('const' in s && value !== s['const']) out.push(`${path}: expected const ${JSON.stringify(s['const'])}, got ${JSON.stringify(value)}`);
  if (Array.isArray(s['enum']) && !(s['enum'] as unknown[]).includes(value)) out.push(`${path}: ${JSON.stringify(value)} not in enum`);
  if (typeOf(value) === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of (s['required'] as string[] | undefined) ?? []) if (!(key in obj)) out.push(`${path}: missing required ${key}`);
    const props = (s['properties'] as Record<string, Schema> | undefined) ?? {};
    for (const [key, sub] of Object.entries(props)) if (key in obj && obj[key] !== undefined) check(sub, obj[key], `${path}.${key}`, out, depth + 1);
    if (s['additionalProperties'] === false) for (const key of Object.keys(obj)) if (!(key in props)) out.push(`${path}: unexpected ${key}`);
  }
  if (typeOf(value) === 'array' && s['items'] !== undefined) (value as unknown[]).forEach((v, i) => check(s['items'] as Schema, v, `${path}[${i}]`, out, depth + 1));
  if (Array.isArray(s['allOf'])) for (const sub of s['allOf'] as Schema[]) check(sub, value, path, out, depth + 1);
  if (Array.isArray(s['anyOf'])) {
    const passes = (s['anyOf'] as Schema[]).filter((sub) => { const o: string[] = []; check(sub, value, path, o, depth + 1); return o.length === 0; });
    if (passes.length === 0) out.push(`${path}: matches no anyOf branch`);
  }
  if (Array.isArray(s['oneOf'])) {
    const passes = (s['oneOf'] as Schema[]).filter((sub) => { const o: string[] = []; check(sub, value, path, o, depth + 1); return o.length === 0; });
    if (passes.length !== 1) out.push(`${path}: matches ${passes.length} oneOf branches, not one`);
  }
  if (s['not'] !== undefined) {
    const o: string[] = [];
    check(s['not'] as Schema, value, path, o, depth + 1);
    if (o.length === 0) out.push(`${path}: matches a schema it must not`);
  }
}

/** The problems of `value` against the official definition `name`; empty when it conforms. */
export function acpSchemaProblems(name: string, value: unknown): string[] {
  const def = root.$defs[name];
  if (def === undefined) return [`no definition ${name} in the ACP schema`];
  const out: string[] = [];
  check(def, value, name, out);
  return out;
}

/** The constant the official schema states for a definition's single-const `oneOf`/`anyOf` members (an enum's values). */
export function acpEnumValues(name: string): string[] {
  const def = root.$defs[name] as Record<string, unknown> | undefined;
  const members = (def?.['oneOf'] ?? def?.['anyOf']) as Record<string, unknown>[] | undefined;
  return (members ?? []).map((m) => m['const']).filter((c): c is string => typeof c === 'string');
}
