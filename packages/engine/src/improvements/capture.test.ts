import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ImprovementArtifact, VerifierSectionSchema } from "@rotaris/contracts";
import { asSessionId, mintWorkspaceId } from "@rotaris/kernel";
import { forgetSpelling, openWorkspaceStore, storeDir, StoreDal } from "@rotaris/store";
import { EVENT_SCHEMA_VERSION, serializeEvent, type EventKind } from "../events.js";
import { encodeStoredTodo } from "../todo-view.js";
import { gateProposalKey, improvementPrompt, parseImprovementAnalysis } from "./analyst.js";
import { captureImprovementJob, IMPROVEMENT_EVIDENCE_BOUNDS as BOUNDS } from "./capture.js";

const AT = "2026-12-20T10:00:00.000Z";
const WORKSPACE_ROOT = "C:\\workspace";
const workspaceId = mintWorkspaceId("000000000000000000000000000000ab");
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "rotaris-post-run-capture-"));
  const { db } = openWorkspaceStore(root, workspaceId, WORKSPACE_ROOT);
  cleanups.push(() => {
    db.close();
    forgetSpelling(storeDir(root, workspaceId));
    forgetSpelling(root);
    rmSync(root, { recursive: true, force: true });
  });
  const dal = new StoreDal(db);
  const sessionId = asSessionId("current-run");
  function capture(priorArtifacts: readonly ImprovementArtifact[] = [], id = sessionId) {
    const job = captureImprovementJob(dal, {
      workspaceId, workspaceRoot: WORKSPACE_ROOT, sessionId: id,
      generatedAt: AT, timeoutSeconds: 60, collectorModel: "medium", priorArtifacts,
    });
    if (job === null) throw new Error("Expected a job for the completed task run");
    return job;
  }
  function seedRun(id = sessionId) {
    dal.upsertSession({
      session_id: id, workspace_root: WORKSPACE_ROOT, execution_status: "completed",
      run_type: "task_run", created_at: AT, updated_at: AT,
    });
    dal.updateSessionRun(id, { stop_reason: "completed" });
  }
  function wireLine(event: EventKind, iteration: number, fields: Record<string, unknown>, id = sessionId) {
    const wire = serializeEvent({ event, session_id: id, timestamp: AT, schema_version: EVENT_SCHEMA_VERSION, iteration, ...fields });
    if (!wire.ok) throw new Error(wire.error.reason);
    return wire.value;
  }
  function record(event: EventKind, iteration: number, fields: Record<string, unknown>, id = sessionId) {
    dal.insertEvent(id, dal.nextOrdinal(id), event, AT, EVENT_SCHEMA_VERSION, iteration, wireLine(event, iteration, fields, id));
  }
  seedRun();
  return { capture, dal, record, seedRun, sessionId, wireLine };
}

const gateProposal = {
  category: "verifier_gate_update",
  summary: "The fixture check did not run.",
  recommended_action: "Add the fixture check and run it from the workspace root.",
  evidence: [
    { kind: "transcript", text: "Missing fixture check." },
    { kind: "gate", text: "The verifier did not run the fixture check." },
  ],
  proposed_verifier_section: {
    gate_completion: true,
    checks: [{ name: "fixtures", command: "pnpm test", timeout: 600, severity: "blocking" }],
  },
};
const reply = (proposal: unknown) => JSON.stringify({ proposals: [proposal] });
const gateDecision = (decision: string, reason: string) => ({
  decision, reason, unsatisfied_checks: [], advisory_failures: [], llm_verdict: null,
});

describe("RQ-20261220-8VF7SE terminal capture (REQ-LIBRARY-017/019/033/034/165)", () => {
  it("keeps a terminal user correction in the frozen request under transcript pressure", () => {
    const { capture, dal, sessionId } = fixture();
    const correction = "Run the docs check from the repo root, not the package folder.";
    for (let i = 0; i < BOUNDS.transcriptEntries - 2; i++) {
      dal.appendRow(sessionId, i, "assistant", true, `filler ${i}: `.padEnd(2_001, "x"), AT);
    }
    dal.appendRow(sessionId, 198, "user", true, correction, AT);
    dal.appendRow(sessionId, 199, "assistant", true, "Repo-root rerun passed.", AT);
    const job = capture();
    dal.appendRow(sessionId, 200, "user", true, "A later message outside this capture", AT);
    expect(job.transcript.entries.slice(-2)).toEqual([correction, "Repo-root rerun passed."]);
    const packed = job.transcript.entries.join("\n");
    expect(packed.length).toBeLessThanOrEqual(40_000);
    expect(packed).toContain("…");
    const prompt = improvementPrompt(job);
    expect(prompt).toContain(correction);
    expect(prompt).not.toContain("filler 0: ");
    expect(prompt).not.toContain("outside this capture");
  });

  it.each([0, 1])("counts transcript separators at the exact limit plus %i character", (overflow) => {
    const { capture, dal, sessionId } = fixture();
    const oldest = "a".repeat(1_981 + overflow);
    const newer = "b".repeat(2_000);
    dal.appendRow(sessionId, 0, "assistant", true, oldest, AT);
    for (let i = 1; i < 20; i++) dal.appendRow(sessionId, i, "assistant", true, newer, AT);
    const entries = capture().transcript.entries;
    expect(entries.join("\n")).toHaveLength(40_000);
    expect(entries[0]).toBe(overflow === 0 ? oldest : `${oldest.slice(0, 1_980)}…`);
    expect(entries.slice(1).length).toBe(19);
    expect(entries.slice(1).every((entry) => entry === newer)).toBe(true);
  });

  it("keeps the newest child reports by completion, not spawn order, under the total budget", () => {
    const { capture, dal, sessionId } = fixture();
    for (let i = 0; i < 20; i++) {
      const taskId = `child-${i}`;
      dal.insertChild({
        session_id: sessionId, task_id: taskId, canonical_name: taskId, given_name: taskId,
        persona: "tester", state: "queued", parent_id: "root", depth: 1, iteration: 1,
        model_key: "m", category: "", background: 1, task: "Check fixtures", depends_on: "[]",
        inherited_context: "[]", granted_tools: "[]", granted_mcp: "{}", spawned_at: AT,
      });
    }
    for (let i = 19; i >= 0; i--) {
      const taskId = `child-${i}`;
      dal.setChildState(sessionId, taskId, "completed", `2026-12-20T10:01:${String(19 - i).padStart(2, "0")}.000Z`);
      dal.setChildReport(sessionId, taskId, `${taskId}: `.padEnd(4_001, "x"));
    }
    const entries = capture().child_reports.entries;
    expect(entries.slice(-2).map((text) => text.split(":")[0])).toEqual(["child-1", "child-0"]);
    expect(entries.at(-1)).toMatch(/^child-0: .*…$/);
    expect(entries.join("\n")).not.toContain("child-19: ");
    expect(entries.join("\n").length).toBeLessThanOrEqual(60_000);
    expect(entries.every((entry) => entry.length <= 4_000)).toBe(true);
  });

  it("stamps the last gate.decision from the wire even when later progress fills the budget", () => {
    const { capture, record } = fixture();
    record("gate.decision", 1, gateDecision("gated", "Earlier blocking result"));
    record("gate.decision", 2, gateDecision("exempt", "Latest decision: " + "x".repeat(8_000)));
    for (let i = 1; i <= 50; i++) {
      record("verifier.progress", 3, {
        phase: "check_finished", check: `fixture-${i}`, index: i, total: 50,
        elapsed_s: i, deadline_s: 60, status: "passed",
      });
    }
    const job = capture();
    expect(job.gate.entries.join("\n").length).toBeLessThanOrEqual(8_000);
    expect(job.gate.entries.join("\n")).toContain("…");
    expect(job.gate.entries.join("\n")).toContain("fixture-50");
    expect(improvementPrompt(job)).toContain("exempt");
    const result = parseImprovementAnalysis(reply(gateProposal), job);
    expect(result.proposals[0]?.evidence.at(-1)).toMatchObject({
      kind: "verifier_gate_state",
      text: expect.stringMatching(/\bexempt\b/),
      source_session_id: job.source_session_id,
      excerpt: gateProposalKey(VerifierSectionSchema.parse(gateProposal.proposed_verifier_section), {
        state: "exempt", config_fingerprint: null, unrunnable_checks: [], uncovered_roles: [],
      }),
    });
  });

  it.each([7_999, 8_000])("marks omitted gate evidence when the latest wire decision is %i characters", (length) => {
    const { capture, record, wireLine } = fixture();
    record("gate.decision", 1, gateDecision("gated", "Earlier blocking result"));
    const emptyReason = wireLine("gate.decision", 2, gateDecision("exempt", ""));
    const latest = gateDecision("exempt", "x".repeat(length - emptyReason.length));
    expect(wireLine("gate.decision", 2, latest)).toHaveLength(length);
    record("gate.decision", 2, latest);

    const job = capture();
    const packed = job.gate.entries.join("\n");
    expect(packed.length).toBeLessThanOrEqual(8_000);
    expect(packed).toContain("…");
    const result = parseImprovementAnalysis(reply(gateProposal), job);
    expect(result.proposals[0]?.evidence.at(-1)).toMatchObject({
      kind: "verifier_gate_state", text: expect.stringMatching(/\bexempt\b/),
    });
  });

  it("captures persisted run progress and the newest 200 tasks across both plans", () => {
    const { capture, dal, sessionId } = fixture();
    const progress = { schema_version: 1, iterations_completed: 5, completed: 3, abandoned: 1, last_failure: null };
    const todo = encodeStoredTodo({
      planner: { schema_version: 1, phases: [{ name: "Planning", tasks: Array.from({ length: 102 }, (_, i) => ({
        id: `planner-${i}`, text: `Planner task ${i}`, state: "pending", consecutiveRetries: 0,
      })) }] },
      agent: { schema_version: 1, phases: [{ id: "abcdef00", name: "Delivery", tasks: Array.from({ length: 100 }, (_, i) => ({
        id: i.toString(16).padStart(8, "0"), name: `Agent task ${i}`, description: "", state: "PENDING",
      })) }] },
    });
    dal.updateSessionRun(sessionId, { progress: JSON.stringify(progress), todo });

    const job = capture();
    expect(job.progress.available).toBe(true);
    expect(job.progress.entries.map((entry) => JSON.parse(entry) as unknown)).toEqual([progress]);
    expect(job.todo.available).toBe(true);
    expect(job.todo.entries).toHaveLength(200);
    const packed = job.todo.entries.join("\n");
    expect(packed).toContain("…");
    expect(packed).not.toContain('"Planner task 0"');
    expect(packed).not.toContain('"Planner task 1"');
    expect(packed).toContain('"Planner task 2"');
    expect(packed).toContain('"Planner task 101"');
    expect(packed).toContain('"Agent task 0"');
    expect(packed).toContain('"Agent task 99"');
  });

  it.each([["rowsBefore", "transcript", "transcript"], ["childrenOf", "child_reports", "child reports"]] as const)(
    "isolates a failed %s read and distinguishes it from available empty sources",
    (read, source, label) => {
      const { capture, dal, sessionId } = fixture();
      dal.updateSessionRun(sessionId, { progress: '[{"state":"done"}]' });
      vi.spyOn(dal, read).mockImplementation(() => { throw new Error("source unreadable"); });
      const job = capture();
      expect(job[source]).toEqual({ available: false, entries: [] });
      expect(job.gate).toEqual({ available: true, entries: [] });
      expect(job.todo).toEqual({ available: true, entries: [] });
      expect(job.progress).toEqual({ available: true, entries: ['{"state":"done"}'] });
      expect(parseImprovementAnalysis('{"proposals":[]}', job).notes).toBe(`${label} unavailable at capture`);
    },
  );

  it("carries a genuine verifier section and late stored key through bounded history and suppresses only pending matches", () => {
    const { capture, record, seedRun } = fixture();
    const previous = asSessionId("previous-run");
    seedRun(previous);
    const prior = parseImprovementAnalysis(JSON.stringify({
      proposals: [gateProposal], notes: '"\\\n'.repeat(4_000),
    }), capture([], previous));
    const original = prior.proposals[0]!;
    expect(original.evidence[2]?.kind).toBe("verifier_gate_state");
    expect(JSON.stringify(prior).length).toBeGreaterThan(4_000);

    const job = capture([prior]);
    const historical = job.prior_artifacts[0]!; // Already validated by capture's job schema.
    expect(JSON.stringify(historical).length).toBeLessThanOrEqual(4_000);
    expect(JSON.stringify(historical)).toContain("…");
    expect(historical.proposals[0]?.proposed_verifier_section).toEqual(original.proposed_verifier_section);
    expect(historical.proposals[0]?.evidence.some((entry) =>
      original.evidence.slice(0, -1).some(({ kind, text }) => entry.kind === kind && entry.text === text),
    )).toBe(true);
    expect(historical.proposals[0]?.evidence.at(-1)).toEqual(original.evidence[2]);
    const suppressed = parseImprovementAnalysis(reply(gateProposal), job);
    expect(suppressed.proposals).toEqual([]);
    expect(suppressed.considered_session_ids).toEqual([previous]);
    for (const status of ["approved", "rejected"] as const) {
      const reviewed = capture([{ ...prior, proposals: [{ ...original, status }] }]);
      expect(parseImprovementAnalysis(reply(gateProposal), reviewed).proposals).toHaveLength(1);
    }
    record("gate.decision", 1, gateDecision("exempt", "No suite ran in this iteration."));
    expect(parseImprovementAnalysis(reply(gateProposal), capture([prior])).proposals).toHaveLength(1);
  });

  it("visibly omits a valid gate proposal whose unmodified config alone cannot fit the serialized history budget", () => {
    const { capture, seedRun } = fixture();
    const previous = asSessionId("previous-run");
    seedRun(previous);
    const raw = reply({
      ...gateProposal,
      proposed_verifier_section: { checks: [{ name: "fixtures", command: `printf \"${"\\".repeat(2_100)}\"` }] },
    });
    const prior = parseImprovementAnalysis(raw, capture([], previous));
    expect(JSON.stringify(prior.proposals[0]?.proposed_verifier_section).length).toBeGreaterThan(4_000);
    const job = capture([prior]);
    expect(job.prior_artifacts).toHaveLength(1);
    expect(job.prior_artifacts[0]?.proposals).toEqual([]);
    expect(job.prior_artifacts[0]?.notes).toContain("…");
    expect(JSON.stringify(job.prior_artifacts[0]).length).toBeLessThanOrEqual(4_000);
    expect(job.considered_session_ids).toEqual([previous]);
    expect(parseImprovementAnalysis(raw, job).proposals).toHaveLength(1);
  });
});
