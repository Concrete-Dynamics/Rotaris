import { describe, expect, it } from 'vitest';
import type { McpSetupStatus, McpSetupStep } from '@rotaris/contracts';
import { MCP_SETUP_AGAIN_ACTION, MCP_SETUP_FIRST_ACTION, setUpActionLabel, setupHasRun, stepElapsed } from './mcp-setup.js';

/**
 * REQ-MCP-099 / PD-WORKSPACE-013 (R-152) — the words the code-intelligence setup's one press carries, and the one
 * decision between them, held here because two surfaces read it: Settings › MCP servers' own card and the Settings ›
 * Initialization readiness raster press the same `mcp.setup`. A label may describe what the press will do; it may not
 * report a run that has not happened, so the restart's words wait until the status records one.
 */
const status = (state: McpSetupStatus['state'], startedAt: string | null): McpSetupStatus => ({
  provisioning: { store: 'C:/store', servers: [] }, state, steps: [], outcome: null, message: '', containsCode: null, invocation: '', startedAt, applicable: true,
});

describe("the code-intelligence setup press's two names (mcp-setup.ts)", () => {
  it('calls the press a first run until the status records a run, and a restart once it does', () => {
    expect(setUpActionLabel(null)).toBe(MCP_SETUP_FIRST_ACTION());
    expect(setUpActionLabel(status('idle', null))).toBe(MCP_SETUP_FIRST_ACTION());
    expect(setUpActionLabel(status('running', '2026-12-12T10:00:00.000Z'))).toBe(MCP_SETUP_AGAIN_ACTION());
    expect(setUpActionLabel(status('finished', null))).toBe(MCP_SETUP_AGAIN_ACTION());
  });

  it('reads a status that has not been read as no run, and never as one', () => {
    expect(setupHasRun(null)).toBe(false);
    expect(setupHasRun(status('idle', null))).toBe(false);
    expect(setupHasRun(status('idle', '2026-12-12T10:00:00.000Z'))).toBe(true);
    expect(setupHasRun(status('finished', null))).toBe(true);
  });

  it('says the two words the Tools page has always drawn, character for character', () => {
    expect(MCP_SETUP_AGAIN_ACTION()).toBe('Set up again');
    expect(MCP_SETUP_FIRST_ACTION()).toBe('Set up code intelligence for this workspace');
  });
});

const step = (over: Partial<McpSetupStep> = {}): McpSetupStep => ({ id: 'create', label: 'Create the project', status: 'succeeded', detail: '', elapsedMs: 0, ...over });

describe('the duration of a step that ran to its end (stepElapsed)', () => {
  it('states the time of every step that ran to its end — the failed one included — and none of a step that never started or is still in flight', () => {
    expect(stepElapsed(step({ elapsedMs: 1_200 }))).toBe('1.2 s');
    expect(stepElapsed(step({ id: 'index', status: 'failed', elapsedMs: 252_000, stopped: 'budget' }))).toBe('252.0 s');
    // PD-WORKSPACE-013: a step still in flight has no time — `packages/mcp/src/setup.ts` records a step's time only
    // with its outcome, so a duration drawn for a running step would be a claim the status never carries.
    expect(stepElapsed(step({ status: 'running', elapsedMs: 3_400 }))).toBe('');
    expect(stepElapsed(step({ status: 'pending', elapsedMs: null }))).toBe('');
    expect(stepElapsed(step({ status: 'skipped-no-code', skipped: 'no-code', elapsedMs: 4_000 }))).toBe('');
    expect(stepElapsed(step({ status: 'not-attempted', elapsedMs: 4_000 }))).toBe('');
    // REQ-MCP-099: a zero or an absent time says nothing a reader needs; nothing is estimated before a step runs.
    expect(stepElapsed(step({ elapsedMs: 0 }))).toBe('');
    expect(stepElapsed(step({ elapsedMs: null }))).toBe('');
  });
});
