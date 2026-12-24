import { describe, expect, it } from 'vitest';
import { CommandRequestSchema, type CommandKind } from './commands.js';
import { INBOUND_FORBIDDEN_FIELDS, INBOUND_TOOL_NAMES, InboundStartRunInputSchema } from './inbound.js';
import {
  INBOUND_FAMILY_LEDGER, INBOUND_SESSION_LEDGER, INBOUND_START_FIELD_LEDGER, INBOUND_START_OWN_FIELDS, INBOUND_STATUS_LEDGER, inboundDispositionOf, openInboundQuestions, withheldStartFields,
  type InboundDisposition,
} from './inbound-ledger.js';

/**
 * R-135: the inbound ledger against the two things it stands between — the desktop's command contract and the inbound
 * surface's own schemas. `pnpm typecheck` already refuses a family, a session command or a start field with no row
 * (`satisfies Record<…>`); these cases hold what a type cannot: that a row agrees with what the surface really does.
 */

type Shaped = { readonly shape: Record<string, { readonly def: { readonly values: readonly string[] } }> };
const options = (CommandRequestSchema as unknown as { readonly options: readonly Shaped[] }).options;
const kinds = options.map((o) => o.shape['kind']?.def.values[0]).filter((k): k is CommandKind => typeof k === 'string');
const allRows: readonly InboundDisposition[] = [INBOUND_FAMILY_LEDGER, INBOUND_SESSION_LEDGER, INBOUND_START_FIELD_LEDGER, INBOUND_STATUS_LEDGER].flatMap((m) => Object.values(m));

describe('R-135: every command the desktop can send has a disposition', () => {
  it('reads every kind out of the schema itself', () => {
    expect(kinds.length).toBe(options.length);
    expect(kinds.length).toBeGreaterThan(100);
  });

  it('answers each kind, a session command by its own row and every other by its family’s', () => {
    for (const kind of kinds) expect(inboundDispositionOf(kind), kind).toBeDefined();
    expect(inboundDispositionOf('session.start')).toEqual({ disposition: 'served', via: 'rotaris_start_run' });
    expect(inboundDispositionOf('mcp.setSecret').disposition).toBe('withheld');
    expect(inboundDispositionOf('requirements').disposition).toBe('withheld');
  });

  it('withholds the Permissions page’s comparison of the modes (PD-CONFIG-015 revision 2 §6)', () => {
    expect(inboundDispositionOf('permissions.modes')).toMatchObject({ disposition: 'withheld', cite: 'REQ-MCP-124' });
  });

  it('holds no row for a family or a session command the schema no longer has', () => {
    const families = new Set(kinds.map((k) => (k.includes('.') ? k.slice(0, k.indexOf('.')) : k)));
    for (const family of Object.keys(INBOUND_FAMILY_LEDGER)) expect(families.has(family), family).toBe(true);
    for (const kind of Object.keys(INBOUND_SESSION_LEDGER)) expect(kinds, kind).toContain(kind);
  });
});

describe('R-135: the ledger agrees with the surface (REQ-MCP-123/124)', () => {
  it('names only tools the surface serves, and every tool the surface serves is named', () => {
    const via = new Set(allRows.flatMap((row) => (row.disposition === 'served' ? [row.via] : [])));
    for (const tool of via) expect(INBOUND_TOOL_NAMES, tool).toContain(tool);
    // Since PD-MCP-005 every run tool is named: the start and the follow-up, the stop, and the status by the answer it
    // carries. `rotaris_project_chat_read` is the `projectChat` family's second tool (PD-ORCH-024 clause 7); the
    // family's one row names the post.
    expect([...INBOUND_TOOL_NAMES].filter((tool) => !via.has(tool))).toEqual(['rotaris_project_chat_read']);
  });

  it('a start field is served exactly when `rotaris_start_run` accepts it', () => {
    const start = options.find((o) => o.shape['kind']?.def.values[0] === 'session.start');
    const desktopFields = Object.keys(start?.shape ?? {}).filter((f) => f !== 'kind').sort();
    expect(Object.keys(INBOUND_START_FIELD_LEDGER).sort()).toEqual(desktopFields);
    const accepted = Object.keys(InboundStartRunInputSchema.shape).sort();
    const served = Object.entries(INBOUND_START_FIELD_LEDGER).flatMap(([field, row]) => (row.disposition === 'served' ? [field] : [])).sort();
    // A field the tool accepts is a served desktop start field, or one of the tool's own that stands for a served command.
    expect([...served, ...Object.keys(INBOUND_START_OWN_FIELDS)].sort()).toEqual(accepted);
    for (const command of Object.values(INBOUND_START_OWN_FIELDS)) expect(INBOUND_SESSION_LEDGER[command]).toEqual({ disposition: 'served', via: 'rotaris_start_run' });
  });

  it('a withheld start field is one the surface refuses by name', () => {
    for (const field of withheldStartFields()) expect(INBOUND_FORBIDDEN_FIELDS as readonly string[], field).toContain(field);
  });

  it('a withheld row cites a requirement or a directive, and says why', () => {
    for (const row of allRows) {
      if (row.disposition !== 'withheld') continue;
      expect(row.cite).toMatch(/^(REQ|PD)-[A-Z]+-\d{3}$/);
      expect(row.reason.length).toBeGreaterThan(10);
    }
  });
});

describe('R-135: the open questions are the ones the record lists', () => {
  it('counts them, so one added or ruled is a change someone made on purpose', () => {
    expect(openInboundQuestions().map((q) => q.subject).sort()).toEqual([
      'run status usage', 'session.start field attachments', 'session.start field contextSize', 'session.start field moneyStop',
    ]);
  });
});
