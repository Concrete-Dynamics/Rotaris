import { randomBytes } from "node:crypto";
import {
  ImprovementAnalysisJobSchema,
  ImprovementArtifactSchema,
  type ImprovementAnalysisJob,
  type ImprovementArtifact,
  type ImprovementCapturedSource,
} from "@rotaris/contracts";
import { asSessionId } from "@rotaris/kernel";
import type { EventRow, StoreDal } from "@rotaris/store";
import { isAgentTodoDocument, isPlannerTodoDocument } from "../todo-view.js";

export const IMPROVEMENT_SKIP_REASONS = [
  "user_cancelled",
  "agent_session_aborted",
  "application_shutdown",
] as const;

export const IMPROVEMENT_EVIDENCE_BOUNDS = Object.freeze({
  transcriptEntries: 200,
  transcriptEntryChars: 2_000,
  transcriptChars: 40_000,
  progressEntries: 100,
  todoItems: 200,
  childReports: 20,
  childReportChars: 4_000,
  childReportTotalChars: 60_000,
  gateChars: 8_000,
  priorArtifacts: 5,
  priorArtifactChars: 4_000,
});

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export function mintImprovementId(prefix: "imp_" | "impart_"): string {
  let value = randomBytes(6).readUIntBE(0, 6);
  let body = "";
  for (let index = 0; index < 8; index += 1) {
    body = BASE62[value % 62]! + body;
    value = Math.floor(value / 62);
  }
  return `${prefix}${body}`;
}

export function visiblyCut(text: string, cap: number): string {
  if (text.length <= cap) return text;
  return cap <= 1 ? "…".slice(0, cap) : `${text.slice(0, cap - 1)}…`;
}

/** The sibling pass uses the same packing, so it is shared rather than written twice (PD-LIBRARY-002). */
export function bounded(
  entries: readonly string[],
  itemCap: number,
  totalCap: number,
): string[] {
  const out: string[] = [];
  let used = 0;
  for (const entry of entries) {
    const item = visiblyCut(entry, itemCap);
    const separator = out.length === 0 ? 0 : 1;
    if (used + separator + item.length <= totalCap) {
      out.push(item);
      used += separator + item.length;
      continue;
    }
    const remaining = totalCap - used - separator;
    if (remaining > 0) out.push(visiblyCut(item, remaining));
    break;
  }
  return out;
}

/** Spend the shared text budget newest first, then render the retained suffix in order. */
function newestEntries(
  newestFirst: readonly string[],
  itemCap: number,
  totalCap: number,
  omitted = false,
): string[] {
  const kept = bounded(newestFirst, itemCap, totalCap).reverse();
  const first = kept[0];
  if ((omitted || kept.length < newestFirst.length) && first !== undefined && !first.endsWith("…")) {
    const spare = totalCap - kept.join("\n").length;
    kept[0] = visiblyCut(`${first}…`, Math.min(itemCap, first.length + spare));
  }
  return kept;
}

function readSource(read: () => string[]): ImprovementCapturedSource {
  try {
    return { available: true, entries: read() };
  } catch {
    return { available: false, entries: [] };
  }
}

function recentJson(values: readonly unknown[], cap: number): string[] {
  const entries = values.slice(-cap).map((value) => JSON.stringify(value));
  if (values.length > cap) entries[0] = `…${entries[0]}`;
  return entries;
}

function todoEntries(value: unknown): unknown[] {
  // The run stores a planner document, or a v2 envelope with both plans, not a flat array.
  const document = (source: string, value: unknown): unknown[] => {
    if (value === null) return [];
    if (!isPlannerTodoDocument(value) && !isAgentTodoDocument(value)) {
      throw new Error("unreadable todo document");
    }
    return value.phases.flatMap((phase) => phase.tasks.map((task) => ({
      ...task, source, phase: phase.name,
    })));
  };
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === "object" && "schema_version" in value && value.schema_version === 2) {
    return [
      ...document("planner", "planner" in value ? value.planner : null),
      ...document("agent", "agent" in value ? value.agent : null),
    ];
  }
  return document(isAgentTodoDocument(value) ? "agent" : "planner", value);
}

/** A stored event is the flattened wire line. Do not mistake a verifier result for a decision. */
export function gateDecisionRecord(raw: string): (Record<string, unknown> & { state: string }) | undefined {
  try {
    const value = JSON.parse(raw) as Record<string, unknown> | null;
    if (value === null || (value["event"] !== undefined && value["event"] !== "gate.decision")) return;
    const state = value["decision"] ?? value["state"];
    if (state === "passed" || state === "gated" || state === "exempt") return { ...value, state };
  } catch {
    // An unreadable or clipped entry is not a recorded decision.
  }
  return undefined;
}

function gateEntries(events: readonly EventRow[]): string[] {
  const { gateChars: cap } = IMPROVEMENT_EVIDENCE_BOUNDS;
  const rows = events.filter(({ kind }) =>
    kind === "gate.decision" || kind === "verifier.result" || kind === "verifier.progress"
  ).reverse();
  for (const [index, row] of rows.entries()) {
    if (row.kind !== "gate.decision") continue;
    const record = gateDecisionRecord(row.payload);
    if (record === undefined) continue;
    let decision = record["event"] === "gate.decision" ? row.payload : JSON.stringify({ ...record, event: "gate.decision" });
    // Keep the decision parseable and leave room for at least a cut marker when other rows exist.
    const newestOther = index > 0 ? rows[0]!.payload : "";
    if (
      decision.length > cap ||
      (rows.length > 1 && decision.length >= cap - 1) ||
      (newestOther !== "" && decision.length + newestOther.length + 1 > cap)
    ) {
      const { state, config_fingerprint, unrunnable_checks, uncovered_roles } = record;
      const essential = { event: "gate.decision", state, cut: "…" };
      const compact = { ...essential, config_fingerprint, unrunnable_checks, uncovered_roles };
      decision = JSON.stringify(compact);
      if (decision.length >= cap - 1) {
        decision = JSON.stringify({ ...essential, config_fingerprint });
        if (decision.length >= cap - 1) decision = JSON.stringify(essential);
      }
    }
    rows.splice(index, 1);
    const remaining = cap - decision.length - 1;
    const others = remaining > 0 ? newestEntries(rows.map((event) => event.payload), cap, remaining) : [];
    others.splice(Math.max(0, others.length - index), 0, decision);
    return others;
  }
  return newestEntries(rows.map((event) => event.payload), cap, cap);
}

function boundedPriorArtifact(artifact: ImprovementArtifact): ImprovementArtifact | null {
  const { priorArtifactChars: cap } = IMPROVEMENT_EVIDENCE_BOUNDS;
  const fits = (value: ImprovementArtifact): boolean => JSON.stringify(value).length <= cap;
  const parsed = ImprovementArtifactSchema.safeParse(artifact);
  if (!parsed.success) return null;
  artifact = parsed.data;
  if (fits(artifact)) return artifact;

  const reduced: ImprovementArtifact = {
    ...artifact,
    proposals: [],
    considered_session_ids: [],
    checkpoints: [],
    notes: "Prior artifact reduced…",
  };
  if (!fits(reduced)) reduced.collector_model = null;
  if (!fits(reduced)) return null; // An oversized source identity cannot be shortened truthfully.

  // Admit pending stamped gates first, then restore the artifact's original proposal order.
  const candidates = artifact.proposals.map((proposal, index) => {
    const stamp = proposal.category === "verifier_gate_update"
      ? proposal.evidence.findLast((entry) => entry.kind === "verifier_gate_state")
      : undefined;
    const analyst = proposal.evidence.find((entry) => entry.kind !== "verifier_gate_state")!;
    return { proposal, index, stamp, analyst, priority: Number(stamp?.excerpt !== undefined && proposal.status === "pending_review") };
  }).sort((left, right) => right.priority - left.priority);
  const kept = new Map<number, ImprovementArtifact["proposals"][number]>();
  for (const { proposal, index, stamp, analyst } of candidates) {
    const compact = (cap: number) => ({
      ...proposal,
      summary: visiblyCut(proposal.summary, cap),
      recommended_action: visiblyCut(proposal.recommended_action, cap),
      evidence: [{
        ...analyst,
        text: visiblyCut(analyst.text, cap),
        ...(analyst.excerpt === undefined ? {} : { excerpt: visiblyCut(analyst.excerpt, cap) }),
      }, ...(stamp === undefined ? [] : [stamp])],
    });
    for (const candidate of [proposal, compact(300), ...(stamp === undefined ? [] : [compact(1)])]) {
      reduced.proposals.push(candidate);
      if (fits(reduced)) {
        kept.set(index, candidate);
        break;
      }
      reduced.proposals.pop();
    }
  }
  reduced.proposals = artifact.proposals.flatMap((_, index) => {
    const proposal = kept.get(index);
    return proposal === undefined ? [] : [proposal];
  });
  return reduced;
}

export interface CaptureImprovementInput {
  readonly workspaceId: string;
  readonly workspaceRoot: string;
  readonly sessionId: string;
  readonly generatedAt: string;
  readonly timeoutSeconds: number;
  readonly collectorModel: string;
  readonly priorArtifactsAvailable?: boolean;
  readonly priorArtifacts: readonly ImprovementArtifact[];
}

/** REQ-LIBRARY-032..034/165: one terminal-state, detached, immutable job snapshot. */
export function captureImprovementJob(
  dal: StoreDal,
  input: CaptureImprovementInput,
): ImprovementAnalysisJob | null {
  const sessionId = asSessionId(input.sessionId);
  const row = dal.getSession(sessionId);
  if (
    row === undefined ||
    row.run_type !== "task_run" ||
    (row.stop_reason !== null &&
      IMPROVEMENT_SKIP_REASONS.includes(
        row.stop_reason as (typeof IMPROVEMENT_SKIP_REASONS)[number],
      ))
  ) {
    return null;
  }

  const bounds = IMPROVEMENT_EVIDENCE_BOUNDS;
  const transcript = readSource(() => {
    // rowsBefore is already newest first; one lookahead tells us if the count bound cut anything.
    const rows = dal.rowsBefore(sessionId, Number.MAX_SAFE_INTEGER, bounds.transcriptEntries + 1);
    return newestEntries(rows.slice(0, bounds.transcriptEntries).map(({ body }) => body),
      bounds.transcriptEntryChars, bounds.transcriptChars, rows.length > bounds.transcriptEntries);
  });
  const childReports = readSource(() => {
    // childrenOf is in spawn order, not finish order. Stable ties keep the DAL's order.
    const children = dal.childrenOf(sessionId).filter(({ report }) => report !== null)
      .sort((left, right) => (left.completed_at ?? left.spawned_at).localeCompare(right.completed_at ?? right.spawned_at));
    return newestEntries(children.slice(-bounds.childReports).reverse().map(({ report }) => report!),
      bounds.childReportChars, bounds.childReportTotalChars, children.length > bounds.childReports);
  });
  const gate = readSource(() => gateEntries(dal.eventsOf(sessionId)));
  // REQ-LIBRARY-034 narrowed by PD-LIBRARY-002 revision 3 (h) (OQ-271, ruled under R-072): the per-run history holds
  // post-run artifacts only. A retrospective's artifact is dropped before the five-artifact bound, so every artifact
  // supplied has the source session REQ-LIBRARY-025 records. A legacy artifact with no `source_kind` parses as post_run.
  // The workspace reader supplies these newest first.
  const priorArtifacts = input.priorArtifactsAvailable === false ? [] : input.priorArtifacts
    .filter(
      (artifact) =>
        artifact.source_kind === "post_run" &&
        artifact.source_run_type === "task_run" &&
        artifact.source_session_id !== input.sessionId,
    )
    .slice(0, IMPROVEMENT_EVIDENCE_BOUNDS.priorArtifacts)
    .map(boundedPriorArtifact)
    .filter((artifact) => artifact !== null);

  return ImprovementAnalysisJobSchema.parse({
    artifact_id: mintImprovementId("impart_"),
    workspace_id: input.workspaceId,
    workspace_root: input.workspaceRoot,
    source_session_id: input.sessionId,
    generated_at: input.generatedAt,
    timeout_seconds: input.timeoutSeconds,
    collector_model: input.collectorModel,
    // REQ-LIBRARY-025: the source session of each prior artifact supplied as history. Since PD-LIBRARY-002 revision 3 (h)
    // every one is post-run and has one; the null guard stays as a defensive no-op (until fin42 a retrospective's null
    // reached the job and the parse threw, and no later run's analysis was captured).
    considered_session_ids: [
      ...new Set(priorArtifacts.flatMap((artifact) => (artifact.source_session_id === null ? [] : [artifact.source_session_id]))),
    ],
    progress: readSource(() => {
      const value: unknown = row.progress === null ? [] : JSON.parse(row.progress);
      return recentJson(Array.isArray(value) ? value : [value], bounds.progressEntries);
    }),
    todo: readSource(() => recentJson(todoEntries(row.todo === null ? null : JSON.parse(row.todo)), bounds.todoItems)),
    child_reports: childReports,
    transcript,
    gate,
    prior_artifacts_available: input.priorArtifactsAvailable ?? true,
    prior_artifacts: priorArtifacts,
  });
}
