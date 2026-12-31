import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { languagesOffered, setLanguage } from '../packages/i18n/src/index.js';
import { costLabelText, planSourceText, providerText, relativeTimeText, requirementAlertText, runSummaryText } from '../packages/contracts/src/host-text.js';
import { costLabelOf } from '../packages/engine/src/run/cost-label.js';
import { summarise } from '../packages/engine/src/run/stop-conditions.js';
import { relativeTime } from '../packages/engine/src/sessions.js';
import { CATALOGUE, destinationHint } from '../packages/providers/src/catalogue.js';
import * as claude from '../packages/providers/src/flows/claude-code.js';
import { ageLabel } from '../packages/workspace/src/git/view.js';

/**
 * PD-SHELL-024: the run host and the workspace service write English, and a surface puts their fixed phrases into the
 * interface language. The phrases here come from the producers themselves, so a rewording there is red here. The alerts and
 * plan names have no producer to call by itself; their source is read instead.
 */
const [english, pseudo] = languagesOffered(true);
beforeEach(() => { setLanguage(english!); });
afterEach(() => { setLanguage(english!); });

const now = Date.parse('2026-12-24T12:00:00.000Z');
const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
const SPANS = [5, 60, 150, 3_600, 9_000, 86_400, 200_000, 2_600_000, 9_000_000, 32_000_000, 90_000_000];
const run = (over: Partial<Parameters<typeof summarise>[0]>) => summarise({ stopReason: null, completed: 0, abandoned: 0, lastFailure: null, ...over }).message;

const cases: readonly (readonly [string, (text: string) => string, readonly string[]])[] = [
  ['relative times', relativeTimeText, SPANS.flatMap((s) => [relativeTime(ago(s), now), ageLabel(new Date(now).toISOString(), ago(s))])],
  ['run summaries', runSummaryText, [
    run({ stopReason: 'user_cancelled' }), run({}), run({ stopReason: 'iteration_limit' }), run({ completed: 2 }), run({ completed: 2, abandoned: 1 }),
    run({ abandoned: 1 }), run({ abandoned: 3 }), run({ abandoned: 1, lastFailure: 'the provider said no' }),
  ]],
  ['requirement alerts', requirementAlertText, [
    'Missing evidence: implementation-trace.', 'Missing evidence: covering-test.', 'Verification failing: verification.', 'Blocked: a key is missing', 'Blocked (decision): which one?',
    'Specification changed since it was accepted (accepted 0123abcd, now 4567ef01).', 'Awaiting review: the specification moved while the run was in flight.',
    'Delivery record unsupported (schema version 9); its delivery history is unavailable for that reason.',
    'Delivery record unreadable (its schema version is below 1, absent or not an integer); its delivery history is unavailable for that reason.',
  ]],
  ['plan names', planSourceText, ['Planner plan', 'Agent plan', 'Child plan — helper']],
];

/** Every sentence `signin.ts` answers with, its values filled in. A technical reason is left out: it is shown as it came. */
const signInSentences = (source: string): string[] => [...source.matchAll(/(?:message|detail): (?:`([^`]+)`|'([^']+)')|const m = `([^`]+)`|\? `([^`]+)` : `([^`]+)`/g)]
  .flatMap((m) => m.slice(1).filter((x): x is string => x !== undefined))
  .map((x) => x.replace(/\$\{countNoun\([^}]*\}/g, '2 models').replace(/\$\{METHOD_LABELS[^}]*\}/g, 'Paste an API key').replace(/\$\{MANAGED_BY_CONFIGURATION\}/g, 'Authentication is managed by model configuration.')
    .replace(/\$\{[^}]*(?:error|headline|detail)[^}]*\}/g, 'HTTP 500').replace(/\$\{[^}]*\}/g, 'Acme'));

describe('the background processes\' phrases on a surface (PD-SHELL-024)', () => {
  it.each(cases)('%s: English is unchanged, and another language reaches every phrase', (_name, text, phrases) => {
    expect(phrases.map(text)).toEqual(phrases);
    setLanguage(pseudo!);
    expect(phrases.filter((p) => !/^\[.*\]$/s.test(text(p)))).toEqual([]);
  });
  it('a cost keeps its figure and takes its qualifier\'s words', () => {
    const labels = [costLabelOf('0.5', 'unknown'), costLabelOf('1.234', 'reported'), costLabelOf('0.00001', 'configured'), costLabelOf('1250', 'incomplete')];
    expect(labels.map(costLabelText)).toEqual(labels.map((l) => l.text));
    setLanguage(pseudo!);
    expect(labels.map(costLabelText).filter((l) => !l.startsWith('['))).toEqual([]);
    expect(costLabelText(labels[1]!)).toContain('1.23');
  });
  it('shows a phrase it does not know as it came', () => {
    setLanguage(pseudo!);
    for (const text of [relativeTimeText, runSummaryText, requirementAlertText, planSourceText]) expect(text('A later build\'s phrase')).toBe('A later build\'s phrase');
  });
  it('puts every sentence of the sign-in flow into the interface language', async () => {
    const { readFileSync } = await import('node:fs');
    // Refusals only the command line's caller or a catalogue author can meet, and texts made wholly of a technical reason.
    const technical = /declares no catalog endpoint|^Unknown provider|discovered models could not be recorded|^HTTP 500|^Acme: |^HTTP 500\. /;
    const written = signInSentences(readFileSync(new URL('../packages/providers/src/signin.ts', import.meta.url), 'utf8')).filter((x) => !technical.test(x));
    const constants = [claude.CLAUDE_CODE_INSTRUCTION, claude.CLAUDE_CODE_NOT_INSTALLED, claude.CLAUDE_CODE_NOT_SIGNED_IN, claude.CLAUDE_CODE_NOT_A_SUBSCRIPTION, claude.CLAUDE_CODE_NO_KEY, ...CATALOGUE.map(destinationHint)];
    expect(written.length).toBeGreaterThan(25);
    const all = [...written, ...constants];
    expect(all.map(providerText)).toEqual(all);
    setLanguage(pseudo!);
    expect(all.filter((x) => !providerText(x).startsWith('['))).toEqual([]);
  });
  it('covers every alert and plan name the producers write', async () => {
    const { readFileSync } = await import('node:fs');
    const read = (path: string) => readFileSync(new URL(`../packages/${path}`, import.meta.url), 'utf8');
    expect(read('workspace/src/delivery/projection.ts').match(/alerts\.push\(/g)).toHaveLength(7);
    expect(read('engine/src/todo-view.ts').match(/(?:Planner|Agent|Child) plan/g)).toHaveLength(3);
  });
});
