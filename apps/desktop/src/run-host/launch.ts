import type { ProcessReply, RunHostRequest } from '@rotaris/contracts';
import type { Sessions } from '@rotaris/engine';
import { prepareRun, type ConfigureDeps, type ConfiguredRun, type PreparedRun, type PrepareOptions } from './configuration.js';

export type LaunchRequest = Extract<RunHostRequest, { kind: 'session.start' }>;

export interface LaunchDeps {
  readonly instructionsFor?: (text: string | undefined) => string;
  readonly workspaceRoot: string;
  readonly attended: boolean;
  readonly configuration: ConfigureDeps;
  readonly leaseCredentials: (providers: readonly string[]) => Promise<Readonly<Record<string, string>>>;
  /**
   * ADR-0022 / REQ-SANDBOX-097: the availability decision is settled BEFORE the run does anything
   * else. Awaiting it here — off every interface thread, in the run host's own process — is what
   * lets `prepareRun` read a warm cache synchronously (REQ-SANDBOX-067).
   */
  readonly settleConfinement?: (() => Promise<unknown>) | undefined;
  /** Starts synchronously with the captured setup, after every pre-start refusal has been checked. */
  readonly start: (setup: ConfiguredRun, bearers: Readonly<Record<string, string>>) => ReturnType<Sessions['start']>;
}

/** What a continuation's lease refresh resolved to: the fresh bearers, or the refusal that stands in the run's place. */
export type ContinuationLease = { readonly kind: 'leased'; readonly bearers: Readonly<Record<string, string>> } | { readonly kind: 'refused'; readonly reply: ProcessReply };

/**
 * What the lease refresh needs: the capture inputs, the one bounded ask and the settling of the confinement verdict — no
 * `start`, it launches nothing itself. `leasedSetup` takes the same deps and never settles: a retrospective meets no
 * confinement gate (`PrepareOptions.retrospective`), so it waits on no probe.
 */
export type ContinuationLeaseDeps = Pick<LaunchDeps, 'workspaceRoot' | 'attended' | 'configuration' | 'leaseCredentials' | 'settleConfinement'>;

/**
 * ADR-0030 / REQ-PROVIDER-066 for the CONTINUATION paths (`session.continue`, `session.prompt`,
 * `session.planDecision`): a paused or resumed session launches its run through `setupFor` →
 * `configure`, which reads the bearers of the LAST launch's lease — empty after an application
 * restart, so the continuation's first model call went out with no `Authorization` header at all
 * (the 401 recorded in a defect note, removed once repaired). The repair
 * takes the same lease a launch takes, per continuation: main answers with the stored credential
 * for the providers the current configuration names, and the caller publishes the map so the run's
 * per-request resolvers read it. The user notices nothing. One refusal: an entry provider main
 * cannot resolve — including a lease main did not answer, the same outcome a launch gives
 * (REQ-WORKSPACE-137) — worded as that requirement's sentence.
 *
 * REQ-SANDBOX-097: a continuation launches a run, so the preparation below — which passes ADR-0022's start-time gate and
 * reads the cached verdict synchronously — comes after the verdict is settled, as in `launchSession`. Until 2026-10-20 it
 * read whatever a run start or a `confinement.status` request had settled, `null` before either, and a confinement mode
 * other than `off` was then refused as unavailable with no reason and no remediation, leasing nothing
 * (docs/archive/defects/a-continuation-before-the-confinement-verdict-settles-is-refused-as-confinement-unavailable.md).
 */
export async function leaseForContinuation(workspaceRoot: string, deps: ContinuationLeaseDeps, held: Pick<PrepareOptions, 'runProfile' | 'overrides' | 'entryPersona' | 'moneyStop'> = {}): Promise<ContinuationLease> {
  // Guarded, as in `launchSession`: with no service wired the gate reads a null verdict as unavailable, the fail-closed side.
  if (deps.settleConfinement) await deps.settleConfinement();
  const prepared = prepareRun(workspaceRoot, deps.attended, deps.configuration, undefined, held);
  // A configuration that will not load is refused by `setupFor` with its real report; lease nothing here.
  if (!prepared.ok && held.runProfile && (prepared.error.cfg?.profile || prepared.error.code === 'unloaded')) return { kind: 'refused', reply: { kind: 'refused', code: 'session.configuration', headline: 'Cannot continue the session', detail: prepared.error.reason } };
  if (!prepared.ok) return { kind: 'leased', bearers: {} };
  return leaseOver(prepared.value, prepared.value.entryAuthProvider, deps, 'Authenticate at least one configured provider before continuing this run.');
}

/**
 * The lease a prepared configuration needs: the providers it names, asked of main; refused when `required` — the provider the
 * caller's first request goes to — is not resolved, under REQ-WORKSPACE-137's code and headline with the caller's detail. A
 * continuation requires the entry role's provider and says "before continuing this run"; a retrospective, which continues no run,
 * requires its own model's provider and names itself (`PD-LIBRARY-002` revision 5, OQ-300 ruled under R-072). Until 2026-10-14
 * both required the entry role's provider
 * (docs/archive/defects/a-retrospectives-lease-checks-the-entry-roles-provider-not-the-retrospective-models.md).
 */
async function leaseOver(prepared: PreparedRun, required: string | null, deps: Pick<ContinuationLeaseDeps, 'leaseCredentials'>, refusalDetail: string): Promise<ContinuationLease> {
  const bearers = prepared.authProviders.length > 0
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- without it the lease's type widens to `{}` and tsc refuses its indexing.
    ? await deps.leaseCredentials(prepared.authProviders).catch(() => ({} as Readonly<Record<string, string>>))
    : {};
  const missing = prepared.profileProviders?.find((id) => !bearers[id]);
  if (missing) return { kind: 'refused', reply: { kind: 'refused', code: 'session.provider-auth', headline: 'Provider authentication required', detail: 'Sign in to ' + missing + ' in Settings → Models.' } };
  if (required !== null && !bearers[required]) {
    return { kind: 'refused', reply: { kind: 'refused', code: 'session.provider-auth', headline: 'Provider authentication required', detail: refusalDetail } };
  }
  return { kind: 'leased', bearers };
}

/**
 * A run-free pass's setup: completed over the bearers it leased, the lease's refusal or a configuration that loaded refusing it
 * (`refused`), or a configuration that did not load (`unconfigured`).
 */
export type LeasedSetup =
  | { readonly kind: 'configured'; readonly setup: ConfiguredRun; readonly bearers: Readonly<Record<string, string>> }
  | { readonly kind: 'refused'; readonly reply: ProcessReply }
  /** The configuration did not load, or did not apply over the current settings (`ConfigureRefusal` code `unloaded`). */
  | { readonly kind: 'unconfigured'; readonly reason: string }
  /** Neither the entry role's model nor the retrospective's resolves: PD-LIBRARY-002's "no resolvable retrospective model". */
  | { readonly kind: 'no-model'; readonly reason: string };

/**
 * PD-LIBRARY-002 (ADR-0065 decision 5) with ADR-0030 and REQ-PROVIDER-066: a retrospective authenticates exactly as a run does —
 * its configuration prepared, the providers it names leased from main, and the setup completed over THOSE bearers, in
 * `launchSession`'s order. The live scenario run at `ce5f952` (finding F2) found the retrospective's request sent with no
 * credential: it took the workspace's cached setup (`configuredFor`), completed before any lease over an empty bearer map, and
 * the lease published a new map that setup never read
 * (`docs/archive/defects/a-retrospective-sends-its-model-request-with-no-credential-when-no-run-has-leased-one.md`).
 */
export async function leasedSetup(workspaceRoot: string, deps: ContinuationLeaseDeps): Promise<LeasedSetup> {
  // Prepared as a retrospective's: an entry role with no usable model, or a `default_persona` naming no role this build knows,
  // does not refuse it while its own model resolves, and a `no-model` refusal then means neither does; referential errors are its
  // warnings whatever `deps.attended` holds (`PrepareOptions.retrospective`, PD-LIBRARY-002 revision 6).
  // Nor does ADR-0022's start-time confinement gate meet it: that gate is a run start's, and a retrospective opens no shell.
  // Nor does it settle the confinement verdict (`deps.settleConfinement`), which nothing here reads as a gate.
  const prepared = prepareRun(workspaceRoot, deps.attended, deps.configuration, undefined, { retrospective: true });
  if (!prepared.ok) {
    if (prepared.error.code === 'no-model') return { kind: 'no-model', reason: prepared.error.reason };
    if (prepared.error.code === 'unloaded') return { kind: 'unconfigured', reason: prepared.error.reason };
    /*
     * REQ-NOTIFY-254: a configuration that loaded and refused the pass is said with the reason that layer gave, never as one that
     * could not be loaded. Until 2026-10-15 every refusal but `no-model` became `unconfigured`
     * (docs/archive/defects/a-retrospective-is-refused-as-an-unloadable-configuration-when-confinement-is-requested.md).
     *
     * Since PD-LIBRARY-002 revision 6 (OQ-363, 2026-10-20) no refusal of a loaded configuration reaches here: the two that did —
     * `default_persona` naming no role this build knows, and referential errors with no one present (REQ-CONFIG-246) — no longer
     * refuse a retrospective's setup. The branch stays as the truthful answer for one that ever does. The analysis passes this
     * reply on under its `retrospective.configuration` code too, beside its own `improvement.*` codes; with the branch unreached
     * that code is left as it stands.
     */
    return { kind: 'refused', reply: { kind: 'refused', code: 'retrospective.configuration', headline: 'The workspace configuration refused the retrospective', detail: prepared.error.reason } };
  }
  // The retrospective's own model's provider (`retrospectiveOf`: its slot, then medium_model), never the entry role's.
  const lease = await leaseOver(prepared.value, prepared.value.retrospectiveAuthProvider, deps, 'Authenticate at least one configured provider before running a retrospective.');
  if (lease.kind === 'refused') return lease;
  return { kind: 'configured', setup: prepared.value.complete(lease.bearers), bearers: lease.bearers };
}

/** What a lease answered about the providers a run names: REQ-PROVIDER-067's report, as the wire carries it. */
export interface LeaseReport {
  readonly authenticated: readonly string[];
  readonly unresolved: Readonly<Record<string, string>>;
}

/**
 * REQ-PROVIDER-068: an unresolved credential "is reported once in the opening report instead of producing a
 * warning at every check". The continuation re-lease above is this product's standing substitute for that
 * requirement's keep-fresh timer, and it runs on `session.continue`, `session.prompt` AND `session.planDecision`
 * — so one prompt wrote the whole report three times over state that had not moved, naming the same expired
 * credential each time (measured 2026-09-16, session `6696f6ed`).
 *
 * The opening report per workspace root is kept whole: it is the report REQ-PROVIDER-068 requires. After it,
 * only what CHANGED is said, and a report identical to the last one says nothing at all. A change that is
 * neither a provider gained nor a reason changed — the set itself moved, because the configuration did — falls
 * back to the full sentence rather than to silence.
 */
export class LeaseReportLog {
  private readonly seen = new Map<string, { fingerprint: string; authenticated: ReadonlySet<string>; unresolved: ReadonlyMap<string, string> }>();

  report(workspaceRoot: string, report: LeaseReport | null, log: (message: string) => void): void {
    if (report === null) return;
    const authenticated = [...report.authenticated].sort();
    const unresolved = Object.entries(report.unresolved).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const fingerprint = `${authenticated.join(',')}|${unresolved.map(([id, why]) => `${id}=${why}`).join(',')}`;
    const previous = this.seen.get(workspaceRoot);
    this.seen.set(workspaceRoot, { fingerprint, authenticated: new Set(authenticated), unresolved: new Map(unresolved) });
    const whole = `credential lease: leased for ${authenticated.join(', ') || 'no provider'} (workspace ${workspaceRoot})${unresolved.length > 0 ? `; unresolved: ${unresolved.map(([id, why]) => `${id} (${why})`).join(', ')}` : ''}`;
    if (previous === undefined) { log(whole); return; }
    if (previous.fingerprint === fingerprint) return;
    const gained = authenticated.filter((id) => !previous.authenticated.has(id) && previous.unresolved.has(id));
    const changed = unresolved.filter(([id, why]) => previous.unresolved.get(id) !== why);
    const delta = [...gained.map((id) => `${id} is authenticated`), ...changed.map(([id, why]) => `${id} is unresolved — ${why}`)];
    log(delta.length > 0 ? `credentials (workspace ${workspaceRoot}): ${delta.join('; ')}` : whole);
  }
}

/** REQ-TRACE-470/471, REQ-PROVIDER-066: one request owns capture, lease and start. */
export async function launchSession(req: LaunchRequest, deps: LaunchDeps): Promise<ProcessReply> {
  /*
   * REQ-SANDBOX-097: settled first, so a request for confinement the host cannot deliver fails with
   * that mechanism's reason rather than at the first shell command — and certainly never by
   * executing that command unconfined. The probe is bounded at 5.0 s and never retried.
   *
   * Guarded rather than `await deps.settleConfinement?.()`: awaiting an ABSENT optional dependency
   * still costs a microtask, which moved the credential lease across a turn and broke the overlapping
   * -launch test's synchronous expectation. With no service wired there is nothing to settle, and the
   * gate below reads a null verdict as unavailable — the fail-closed side.
   */
  if (deps.settleConfinement) await deps.settleConfinement();
  const prepared = prepareRun(deps.workspaceRoot, deps.attended, deps.configuration, req.boardPermissions, { launch: true, profileName: req.profileName, overrides: req.runOverrides, instructionsFor: deps.instructionsFor, sandboxMode: req.sandboxMode, ...(req.moneyStop === undefined ? {} : { moneyStop: req.moneyStop }), ...(req.entryModel === undefined ? {} : { entryModel: req.entryModel }) });
  if (!prepared.ok) {
    if (prepared.error.code === 'no-model') return { kind: 'refused', code: 'session.no-model', headline: 'No model configured', detail: 'Choose a model in Settings before starting a run.' };
    // REQ-SANDBOX-120: the notice's title conveys that the run did not get underway; its body
    // carries the reason and the remediation. Neither a session nor a session lock remains, because
    // the gate refused before either existed (REQ-SANDBOX-095). REQ-NOTIFY-060/061: the refused confinement mode is a
    // class of its own, so its code says so and main raises REQ-NOTIFY-061's notice for it.
    return { kind: 'refused', code: prepared.error.code === 'confinement' ? 'session.confinement' : 'session.configuration', headline: 'The run was refused before it started', detail: prepared.error.reason };
  }
  const bearers = prepared.value.authProviders.length > 0
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- without it the lease's type widens to `{}` and tsc refuses its indexing.
    ? await deps.leaseCredentials(prepared.value.authProviders).catch(() => ({} as Readonly<Record<string, string>>))
    : {};
  const missing = prepared.value.profileProviders?.find((id) => !bearers[id]);
  if (missing) return { kind: 'refused', code: 'session.provider-auth', headline: 'Provider authentication required', detail: 'Sign in to ' + missing + ' in Settings → Models.' };
  if (prepared.value.entryAuthProvider !== null && !bearers[prepared.value.entryAuthProvider]) {
    return { kind: 'refused', code: 'session.provider-auth', headline: 'Provider authentication required', detail: 'Authenticate at least one configured provider before starting a run.' };
  }
  const r = deps.start(prepared.value.complete(bearers), bearers);
  if (!r.ok) return { kind: 'refused', code: `session.${r.error.code}`, headline: 'failedBeforeStart' in r.error ? 'The run was refused before it started' : 'The session could not be started', detail: r.error.reason };
  return { kind: 'session.started', sessionId: r.value };
}
