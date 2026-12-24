import { t } from '@rotaris/i18n';
import { GOAL_CLEAR_KEYWORD, GOAL_MAX, normaliseGoal } from '@rotaris/contracts'; // PD-ORCH-023
import { COMMANDS, slashDescription, slashName, type Command } from '../commands/registry.js';
import { defaultUnavailableReason } from './parse.js';
import { cachedPromptRoots, registerPromptCommands } from './prompts.js'; // Part AO
import { cachedSkills, registerSkillCommands } from './skills.js'; // ADR-0063
import { createSlashRegistry } from './registry.js';
import type { Availability, NewSessionOptions, SlashCommand, SlashContext, SlashOutcome, SlashRegistry } from './types.js';

/**
 * Part AN — REQ-CHAT-028's membership: the built-in commands of REQ-CHAT-029..033 and REQ-CHAT-159, then every
 * command-palette entry mirrored from `commands/registry.ts` (REQ-SHELL-048's one vocabulary, its third surface,
 * REQ-SHELL-056). The catalogue is a value built from what the composer can reach; it is rebuilt whenever one of
 * its inputs changes (REQ-CHAT-028, REQ-LIBRARY-142), and the gating that depends on live state (the run state,
 * the transcript, the configured models) is read from the context at the moment it is asked, so no rebuild is needed
 * for those to be right.
 *
 * **The two generated families, and why they register in different orders.**
 * - Skill commands (REQ-CHAT-034, REQ-WORKSPACE-072 — one per user-invocable skill; ADR-0063) register after the
 *   palette mirrors. A name a built-in or a mirror holds stays with its holder and the skill takes REQ-SHELL-056's
 *   `-2`, `-3` suffix instead, because that requirement forbids a skill being silently unreachable. They carry the
 *   `skill` kind badge, which has existed since Part AN for exactly this.
 * - Prompt-file commands (REQ-CHAT-160/161) are Part AO's and register **last**, and a colliding stem IS skipped —
 *   REQ-CHAT-160 says "the command already holding it keeps it" and states no rescue. The two families differ here
 *   deliberately; neither rule was invented to match the other.
 */

/** What the composer cannot answer from its own props, and therefore states as reachable or not when it builds the catalogue. */
export interface CatalogueOptions {
  /** REQ-CHAT-028: the palette's table; the default is the registry's own `COMMANDS`. */
  readonly palette?: readonly Command[];
  /** How a mirrored palette entry runs and whether it is available: the caller owns the `CommandContext`, this module never reaches the shell state. */
  readonly runPalette: (command: Command) => void;
  readonly paletteAvailable?: (command: Command) => boolean;
  /** REQ-LIBRARY-142: `/pop` reflects the current stash. */
  readonly stashCount: number;
  /**
   * The dialogs and services the composer has been given an opener for. A command whose opener is absent stays listed
   * and is unavailable with REQ-CHAT-020's default reason, rather than failing after the composer was cleared.
   */
  readonly reachable: Readonly<Partial<Record<Reachable, boolean>>>;
}
export type Reachable = 'start-session' | 'sessions' | 'worktree' | 'search' | 'theme' | 'logout' | 'compress' | 'clear' | 'goal';

const ok: Availability = { ok: true };
const unavailable = (reason: string): Availability => ({ ok: false, reason });
const executed: SlashOutcome = { kind: 'executed' };
const failed = (message: string): SlashOutcome => ({ kind: 'failed', message });

/** REQ-CHAT-029: offered only while the frontend reports a run in the RUNNING state; every other state is listed but unavailable with this reason. */
export const NO_RUN_ACTIVE = () => t('slash.catalogue.noRunIsActive');
/** REQ-CHAT-030: `/clear` and `/search` against an empty transcript. */
export const TRANSCRIPT_EMPTY = () => t('slash.catalogue.theTranscriptIsEmpty');
/** REQ-CHAT-031: `/worktree` when no git service exists. */
export const NO_GIT_SERVICE = () => t('slash.catalogue.noGitServiceIsAvailableFor');
/** REQ-CHAT-032: `/model` while no models are configured. */
export const NO_MODELS = () => t('slash.catalogue.noModelsAreConfiguredChooseOne');
/** REQ-CHAT-033 mirrors REQ-CHAT-032; the requirement fixes no sentence for the persona case, so the model sentence's shape is reused. */
export const NO_PERSONAS = () => t('slash.catalogue.noPersonasAreConfiguredChooseOne');
/** REQ-CHAT-043's own sentence, reused as `/pop`'s reason while the stash is empty (REQ-LIBRARY-142: "always reflect the current stash"). */
export const STASH_EMPTY = () => t('slash.catalogue.noStashedPromptsUseStashBeside');
/** REQ-CHAT-159 for `/logout` while the provider list is empty. */
export const NO_PROVIDERS = () => t('slash.catalogue.noProvidersAreConfiguredChooseOne');

/** PD-SHELL-019 clause 2: `/new` with an argument that is not `worktree [branch]`. */
export const NEW_SESSION_USAGE = () => t('slash.catalogue.usageNewOrNewWorktreeBranch');

/** PD-SHELL-019 clause 2: `/new`'s argument read — none, `worktree`, or `worktree <branch>`; null for anything else. */
export function newSessionOptionsOf(args: string): NewSessionOptions | null {
  const words = args.trim().split(/\s+/).filter((w) => w !== '');
  if (words.length === 0) return {};
  if (words[0]?.toLowerCase() !== 'worktree' || words.length > 2) return null;
  return { worktree: words[1] === undefined ? {} : { branch: words[1] } };
}

/** PD-ORCH-023 clause 2: `/goal` with no argument, or `/goal clear`, while the session holds no goal. */
export const NO_GOAL = () => t('slash.catalogue.noGoalIsSetUsageGoal');
/** PD-ORCH-023 clause 1: a goal over the bound is refused where it is typed, never cut. */
export const GOAL_TOO_LONG = () => t('slash.catalogue.aGoalHoldsAtMostCharacters', { goalMax: GOAL_MAX });

/**
 * PD-ORCH-023 clause 2 — `/goal`, three forms on one name, told apart by the argument alone:
 * - `/goal <objective>` sets the session goal, replacing the one held;
 * - `/goal` shows the goal held;
 * - `/goal clear` clears it (the whole argument, any case).
 * It is offered in every run state: a goal set during a live run governs that run's next root and next goal check
 * (clause 3), and one set with no session yet is held for the session the next prompt starts. A slash command is one
 * line (REQ-CHAT-018), so a goal is one line.
 */
export function goalCommand(reachable: Availability): SlashCommand {
  return {
    name: 'goal', description: t('slash.catalogue.setShowOrClearTheSession'), argumentHint: t('slash.catalogue.objective', { goalClearKeyword: GOAL_CLEAR_KEYWORD }), kind: 'action',
    availability: () => reachable,
    run: async (argument, ctx) => {
      if (argument === '') {
        if (ctx.goal === null) return failed(NO_GOAL());
        ctx.notify(t('slash.catalogue.goal', { goal: ctx.goal }));
        return executed;
      }
      if (argument.toLowerCase() === GOAL_CLEAR_KEYWORD) {
        if (ctx.goal === null) return failed(NO_GOAL());
        const outcome = await attempt(() => ctx.setGoal(null));
        if (outcome.kind === 'executed') ctx.notify(t('slash.catalogue.goalCleared'));
        return outcome;
      }
      const goal = normaliseGoal(argument);
      if (goal === null) return failed(GOAL_TOO_LONG());
      const outcome = await attempt(() => ctx.setGoal(goal));
      if (outcome.kind === 'executed') ctx.notify(t('slash.catalogue.goalSet', { goal }));
      return outcome;
    },
  };
}

/**
 * REQ-CHAT-032 / REQ-CHAT-159 — the outcome pattern every argument-taking command follows: no argument → the usage
 * message naming the command and its argument; an unrecognised value → a message naming the rejected value and listing
 * what is available, in the source's own order and uncapped (the literal `none` when nothing is configured); success →
 * apply and report what was set. The separator is `, ` — read by a person, never parsed.
 */
export function usageMessage(name: string, argument: string): string {
  return t('slash.catalogue.usage', { name, argument });
}
export function unknownValueMessage(noun: string, value: string, available: readonly string[]): string {
  return t('slash.catalogue.unknownAvailable', { noun, value, value2: available.length === 0 ? t('common.none') : available.join(', ') });
}

/** REQ-CHAT-159: `/theme` matches registered theme names case-insensitively; the other value commands match exactly, as their sources list them. */
function pick(available: readonly string[], value: string, caseInsensitive: boolean): string | undefined {
  if (!caseInsensitive) return available.includes(value) ? value : undefined;
  const wanted = value.toLowerCase();
  return available.find((v) => v.toLowerCase() === wanted);
}

/** The outcome of a `SlashContext` call that may throw: REQ-CHAT-020's `failed` carries the raised error's message. */
async function attempt(action: () => Promise<void>): Promise<SlashOutcome> {
  try {
    await action();
    return executed;
  } catch (cause) {
    return failed(cause instanceof Error ? cause.message : String(cause));
  }
}

/**
 * A value command in REQ-CHAT-159's pattern. `apply` performs the change (throwing to fail), `report` is the notice
 * shown on success ("Model set to <name>."), `unavailableWhenEmpty` the reason listed while the source holds nothing.
 */
function valueCommand(input: {
  readonly name: string; readonly description: string; readonly noun: string; readonly hint: string; readonly caseInsensitive?: boolean;
  readonly values: (ctx: SlashContext) => readonly string[]; readonly reachable: (ctx: SlashContext) => Availability;
  readonly apply: (value: string, ctx: SlashContext) => Promise<void>; readonly report: (value: string) => string;
}): SlashCommand {
  return {
    name: input.name, description: input.description, argumentHint: `<${input.hint}>`, kind: 'action',
    availability: (ctx) => input.reachable(ctx),
    run: async (argument, ctx) => {
      if (argument === '') return failed(usageMessage(input.name, input.hint));
      const available = input.values(ctx);
      const chosen = pick(available, argument, input.caseInsensitive === true);
      if (chosen === undefined) return failed(unknownValueMessage(input.noun, argument, available));
      const outcome = await attempt(() => input.apply(chosen, ctx));
      if (outcome.kind === 'executed') ctx.notify(input.report(chosen));
      return outcome;
    },
  };
}

/** REQ-CHAT-029's gate: the frontend's run state is `running`, and nothing else (`starting`, `pausing`, `paused`, `recovery` are all "no run is active" here). */
const whileRunning = (ctx: SlashContext): Availability => (ctx.runState === 'running' ? ok : unavailable(NO_RUN_ACTIVE()));
/** REQ-CHAT-030's gate. */
const whileRows = (ctx: SlashContext): Availability => (ctx.rowCount > 0 ? ok : unavailable(TRANSCRIPT_EMPTY()));

/** A control operation's `Result<unknown, string>` turned into an outcome: the refusal's own text is the failure message. */
async function controlOutcome(ctx: SlashContext, op: Parameters<SlashContext['control']>[0]): Promise<SlashOutcome> {
  try {
    const r = await ctx.control(op);
    return r.ok ? executed : failed(r.error);
  } catch (cause) {
    return failed(cause instanceof Error ? cause.message : String(cause));
  }
}

/**
 * REQ-CHAT-029..033, REQ-CHAT-159 and REQ-LIBRARY-142: the built-in commands, in the order the catalogue lists them
 * when nothing is typed after the slash. Each availability reads the context at the moment it is asked.
 */
export function builtInCommands(options: CatalogueOptions): readonly SlashCommand[] {
  const reach = (key: Reachable, name: string, otherwise: Availability = ok): Availability => (options.reachable[key] === true ? otherwise : unavailable(defaultUnavailableReason(name)));
  return [
    // PD-CHAT-020
    { name: 'btw', description: t('slash.catalogue.openSideChat'), kind: 'action', argumentHint: t('slash.catalogue.question'),
      availability: (ctx) => ctx.sideChat ? ok : unavailable(defaultUnavailableReason('btw')),
      run: async (argument, ctx) => {
        if (!ctx.sideChat) return { kind: 'failed', message: defaultUnavailableReason('btw') };
        ctx.sideChat(argument.trim());
        return executed;
      } },
    // PD-ORCH-005 clause 15 (REQ-CHAT-029 as narrowed): `/stop` is the stop, offered as "Stop the active run". Accepted
    // during a live run it sends the stop control's graceful first activation (the `cancel` op, REQ-SESSION-186), which
    // brings the run to rest with its agents `paused` (clause 3), and sends no text to any agent. It is never the
    // confirmed explicit cancel (the reserved run id), so it asks nothing.
    { name: 'stop', description: t('slash.catalogue.stopTheActiveRun'), kind: 'action', availability: whileRunning, run: (_a, ctx) => controlOutcome(ctx, 'cancel') },
    // REQ-CHAT-029 fixes `/pause`'s gating and no description; this wording is the composer's, matching REQ-MONITOR-123's control.
    { name: 'pause', description: t('slash.catalogue.pauseTheActiveRun'), kind: 'action', availability: whileRunning, run: (_a, ctx) => controlOutcome(ctx, 'pause') },
    // REQ-CHAT-029: `forceCompression` is the run host's control op (Part AO, `Sessions.forceCompression`); a refusal it
    // answers is reported as the command's `failed`, stated, not hidden. (Until 2026-10-13 this said the op had no arm.)
    { name: 'compress', description: t('slash.catalogue.compressAgentContext'), kind: 'action', availability: (ctx) => reach('compress', 'compress', whileRunning(ctx)), run: (_a, ctx) => controlOutcome(ctx, 'forceCompression') },
    // REQ-CHAT-030: `clearTranscript` is armed likewise (Part AO, `Sessions.clearTranscript`), as are the toolbar Clear and its
    // confirmation (REQ-CHAT-073/082/083, `controls.tsx`). (Until 2026-10-13 this said none of the three was armed.)
    { name: 'clear', description: t('slash.catalogue.clearTheTranscript'), kind: 'action', availability: (ctx) => reach('clear', 'clear', whileRows(ctx)), run: (_a, ctx) => controlOutcome(ctx, 'clearTranscript') },
    // REQ-CHAT-030 fixes `/search`'s gating and no description; it opens REQ-CHAT-074's panel, the same surface Ctrl+F opens.
    { name: 'search', description: t('slash.catalogue.searchTheTranscript'), kind: 'action', availability: (ctx) => reach('search', 'search', whileRows(ctx)), run: (_a, ctx) => attempt(async () => ctx.open('search')) },
    // REQ-CHAT-031.
    // PD-SHELL-019: no dialog. `/new` clears the composer for the next session; `/new worktree [branch]` holds an isolated worktree for it.
    { name: 'new', description: t('slash.catalogue.startANewSession'), argumentHint: t('slash.catalogue.worktreeBranch'), kind: 'action', availability: () => reach('start-session', 'new'), run: (args, ctx) => {
      const options = newSessionOptionsOf(args);
      return options === null ? Promise.resolve(failed(NEW_SESSION_USAGE())) : attempt(async () => ctx.open('start-session', options));
    } },
    { name: 'resume', description: t('slash.catalogue.browseAndResumeSessions'), kind: 'action', availability: () => reach('sessions', 'resume'), run: (_a, ctx) => attempt(async () => ctx.open('sessions')) },
    { name: 'sessions', description: t('slash.catalogue.browseAndResumeSessions'), kind: 'action', availability: () => reach('sessions', 'sessions'), run: (_a, ctx) => attempt(async () => ctx.open('sessions')) },
    { name: 'worktree', description: t('slash.catalogue.createAGitWorktree'), kind: 'action', availability: (ctx) => (options.reachable.worktree === true && ctx.hasGit ? ok : unavailable(NO_GIT_SERVICE())), run: (_a, ctx) => attempt(async () => ctx.open('worktree')) },
    /*
     * REQ-CHAT-031 / REQ-LIBRARY-142: `/stash` "stashes the composer's current text exactly as the composer's Stash
     * button does". REQ-CHAT-019 has already cleared the composer when a command runs, and a slash command is one line,
     * so the composer's text at that moment is the command line itself: the prompt to stash is what follows the name.
     * `/stash <prompt>` therefore takes an argument and, by REQ-CHAT-159, fails with a usage message without one — the
     * button's own no-text behaviour (focus, nothing pushed) would be a silent no-op here. The seam's `stash(text)`
     * takes that argument (the change was ruled into the plan on 2026-09-09).
     */
    { name: 'stash', description: t('slash.catalogue.stashTheComposerPrompt'), argumentHint: t('slash.catalogue.prompt'), kind: 'action', availability: () => ok, run: async (argument, ctx) => (argument === '' ? failed(usageMessage('stash', 'prompt')) : attempt(async () => ctx.stash(argument))) },
    // REQ-CHAT-031 / REQ-LIBRARY-142: `/pop` opens the dialog and removes nothing itself; the user's Apply or Pop decides.
    { name: 'pop', description: t('slash.catalogue.applyAStashedPrompt'), kind: 'action', availability: () => (options.stashCount > 0 ? ok : unavailable(STASH_EMPTY())), run: (_a, ctx) => attempt(async () => ctx.open('stash')) },
    /*
     * REQ-CHAT-032. The "withheld by the provider" limb ("<name> is unavailable. <reason>") is NOT built: the composer
     * receives the configured model names and nothing about a provider's verdict on each (`SessionRecord`/`ConfigSnapshot`
     * carry no such field), so there is no reason to quote. It is recorded here and in the handoff rather than faked.
     */
    valueCommand({
      name: 'model', description: t('slash.catalogue.switchTheModel'), noun: t('slash.catalogue.noun.model'), hint: t('slash.catalogue.name'),
      values: (ctx) => ctx.models, reachable: (ctx) => (ctx.models.length === 0 ? unavailable(NO_MODELS()) : ok),
      apply: (value, ctx) => ctx.setModel(value), report: (value) => t('slash.catalogue.modelSetTo', { value }),
    }),
    // REQ-CHAT-033 mirrors REQ-CHAT-032.
    valueCommand({
      name: 'persona', description: t('slash.catalogue.switchThePersona'), noun: t('slash.catalogue.noun.persona'), hint: t('slash.catalogue.name'),
      values: (ctx) => ctx.personas, reachable: (ctx) => (ctx.personas.length === 0 ? unavailable(NO_PERSONAS()) : ok),
      apply: (value, ctx) => ctx.setPersona(value), report: (value) => t('slash.catalogue.personaSetTo', { value }),
    }),
    // REQ-CHAT-159: `/theme <name>`, case-insensitive against the registered theme names; the value vocabulary is the settings domain's.
    valueCommand({
      name: 'theme', description: t('slash.catalogue.switchTheTheme'), noun: t('slash.catalogue.noun.theme'), hint: t('slash.catalogue.name'), caseInsensitive: true,
      values: (ctx) => ctx.themes, reachable: () => reach('theme', 'theme'),
      apply: (value, ctx) => ctx.setTheme(value), report: (value) => t('slash.catalogue.themeSetTo', { value }),
    }),
    // REQ-CHAT-159: `/logout <provider>`; the value vocabulary is the model-provider domain's.
    valueCommand({
      name: 'logout', description: t('slash.catalogue.signOutOfAProvider'), noun: t('slash.catalogue.noun.provider'), hint: t('slash.catalogue.provider'),
      values: (ctx) => ctx.providers, reachable: (ctx) => reach('logout', 'logout', ctx.providers.length === 0 ? unavailable(NO_PROVIDERS()) : ok),
      apply: (value, ctx) => ctx.logout(value), report: (value) => t('slash.catalogue.signedOutOf', { value }),
    }),
    // PD-ORCH-023 clause 2: the session goal. Last of the built-ins, so every position REQ-CHAT-029..033 and REQ-CHAT-159 fix stays.
    goalCommand(reach('goal', 'goal')),
  ];
}

/**
 * REQ-CHAT-028: every palette entry as a slash command — the name is the label lowercased with each run of characters
 * outside `[a-z0-9:_.-]` collapsed to one `-` (`slashName`, the registry's own normal form), the description the label
 * with ` (<shortcut>)` appended where a shortcut exists (`slashDescription`). A mirror whose name REQ-CHAT-029..031 or
 * REQ-CHAT-159 already defines does NOT displace the built-in (the built-in's description, behaviour and gating are what
 * the user gets); two palette rows with one label ("Open Settings" under Ctrl+6, Ctrl+7 until PD-SHELL-015, and under Ctrl+,) yield one name, and
 * REQ-CHAT-022's replacement rule keeps the later one — its description says which chord it carries.
 */
export function mirrorPalette(registry: SlashRegistry, options: CatalogueOptions): void {
  for (const command of options.palette ?? COMMANDS) {
    const name = slashName(command.label);
    if (BUILT_IN_NAMES.has(name)) continue;
    registry.register({
      name,
      description: slashDescription(command),
      kind: 'action',
      availability: () => ((options.paletteAvailable?.(command) ?? true) ? ok : unavailable(defaultUnavailableReason(name))),
      run: async () => attempt(async () => options.runPalette(command)),
    });
  }
}

/** The names REQ-CHAT-029..031, REQ-CHAT-159 and PD-ORCH-023 define — the ones a mirror may never displace (REQ-CHAT-028). */
export const BUILT_IN_NAMES: ReadonlySet<string> = new Set(['btw', 'stop', 'pause', 'compress', 'clear', 'search', 'new', 'resume', 'sessions', 'worktree', 'stash', 'pop', 'model', 'persona', 'theme', 'logout', 'goal']);

/** The catalogue: the built-ins in their order, the palette mirrors, then the two generated families. */
export function buildCatalogue(options: CatalogueOptions): SlashRegistry {
  const registry = createSlashRegistry();
  for (const command of builtInCommands(options)) registry.register(command);
  mirrorPalette(registry, options);
  // ADR-0063 — the skill commands join HERE, from the answer kept beside the reader in `slash/skills.ts`, for the
  // same reason the prompt files do (defect AO-2): the popup's list is a memo of the text and THIS registry, and
  // this registry is rebuilt whenever the stash count, the reachable set or the command context changes — a command
  // registered only by an effect is invisible until the next keystroke. Registered BEFORE the prompt files, so a
  // skill's name outranks a prompt file's stem; both stay behind the built-ins and the mirrors.
  const skills = cachedSkills();
  if (skills !== null) registerSkillCommands(registry, skills);
  // Part AO — defect AO-2: the prompt-file commands (REQ-CHAT-160) join the catalogue HERE, from the answer kept beside
  // the reader in `slash/prompts.ts`, and not only from the registrar's effect. The composer's popup list is a memo of the
  // text and THIS registry, and this registry is rebuilt whenever the stash count, the reachable set or the command
  // context changes: a command registered after that memo ran is invisible until the next keystroke, which is what made
  // `chat-controls-proof` red with the roots already read and both names registered. Registered LAST, so a name a built-in
  // or a mirror holds stays with its holder (REQ-CHAT-160); `slash/controls.tsx` still reads the roots, re-registers when
  // they change, and is what fills the cache this line reads.
  const prompts = cachedPromptRoots();
  if (prompts !== null) registerPromptCommands(registry, prompts);
  return registry;
}
